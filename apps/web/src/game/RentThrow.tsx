import { useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { formatRupees, type NoteValue } from '@dnd/shared';
import { MoneyNote } from './MoneyNote';

/**
 * Paying rent, shown in the play space: the payer's notes are thrown onto the
 * board, lie there a moment, then fly across to the owner. Both players' cash
 * figures tick as the money leaves and arrives.
 *
 * Everything moves on one requestAnimationFrame timeline that only changes
 * transform and opacity, so it stays smooth.
 */

const VALUES: NoteValue[] = [500, 100, 50, 20, 10, 5, 1];
const SPLIT: Partial<Record<NoteValue, NoteValue[]>> = {
  500: [100, 100, 100, 100, 100],
  100: [50, 50],
  50: [20, 20, 10],
  20: [10, 10],
  10: [5, 5],
  5: [1, 1, 1, 1, 1],
};
const MIN_NOTES = 5;
const MAX_NOTES = 12;

/** Notes to throw for an amount: biggest first, at least 5 so a throw looks like a throw, at most 12 shown. */
export function throwNotes(amount: number): NoteValue[] {
  const notes: NoteValue[] = [];
  let rest = Math.max(0, Math.floor(amount));
  for (const v of VALUES) {
    while (rest >= v) {
      notes.push(v);
      rest -= v;
    }
  }
  while (notes.length < MIN_NOTES && notes.length > 0) {
    const biggest = notes[0] as NoteValue;
    const parts = SPLIT[biggest];
    if (!parts || notes.length - 1 + parts.length > MAX_NOTES) break;
    notes.splice(0, 1, ...parts);
    notes.sort((a, b) => b - a);
  }
  return notes.slice(0, MAX_NOTES);
}

// Timeline, in ms.
const T = { throwAt: 120, gap: 85, flight: 1050, settle: 420, rest: 750, flyGap: 70, fly: 1500, linger: 250 };
const NOTE_W = 124;
const NOTE_H = NOTE_W / 2;
/** How far a note lying on the board is tipped back, to match the board's angle. */
const LIE = 52;

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
const easeInOutSine = (t: number) => -(Math.cos(Math.PI * t) - 1) / 2;

function seeded(seed: number) {
  let s = seed >>> 0;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
}

interface Point {
  x: number;
  y: number;
}
interface Plan {
  value: NoteValue;
  land: Point & { rz: number };
  slide: Point;
  spin: number;
  tumble: number;
  throwAt: number;
  flyAt: number;
}
interface Pose {
  x: number;
  /** Ground position on screen; the note is drawn `z` above it. */
  y: number;
  z: number;
  tilt: number;
  rz: number;
  scale: number;
  o: number;
}

function centre(el: Element | null): Point | null {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

/** The visible cash figure for a player in the Players list; it holds React's value in data-cash. */
function cashNode(id: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-cash-for="${CSS.escape(id)}"]`);
}
function writeCash(el: HTMLElement | null, value: number) {
  const text = el?.firstChild;
  if (text && text.nodeType === Node.TEXT_NODE) text.nodeValue = formatRupees(Math.round(value));
}
const realCash = (el: HTMLElement | null) => Number(el?.dataset.cash ?? NaN);

interface Props {
  amount: number;
  from: string;
  to: string;
  /** Unique per payment; also seeds the scatter. */
  id: number;
  /** The board area the notes land on. */
  board: HTMLElement | null;
  onDone: () => void;
}

export function RentThrow({ amount, from, to, id, board, onDone }: Props) {
  const values = useMemo(() => throwNotes(amount), [amount]);
  const noteRefs = useRef<(HTMLDivElement | null)[]>([]);
  const shadowRefs = useRef<(HTMLDivElement | null)[]>([]);
  const labelRef = useRef<HTMLDivElement | null>(null);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  useEffect(() => {
    const payerCard = document.querySelector(`[data-player-card="${CSS.escape(from)}"]`);
    const ownerCard = document.querySelector(`[data-player-card="${CSS.escape(to)}"]`);
    const launch = centre(payerCard);
    const owner = centre(ownerCard);
    const area = board?.getBoundingClientRect();
    if (!launch || !owner || !area) {
      doneRef.current();
      return;
    }
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const pile: Point = { x: area.left + area.width * 0.5, y: area.top + area.height * 0.56 };
    const spread = Math.min(area.width, area.height) * 0.16;
    const rand = seeded(id * 9301 + amount);
    const n = values.length;
    const plans: Plan[] = values.map((value, i) => {
      const a = (i / n) * Math.PI * 2 + rand() * 0.8;
      const d = spread * (0.25 + rand() * 0.75);
      return {
        value,
        land: { x: pile.x + Math.cos(a) * d * 1.3, y: pile.y + Math.sin(a) * d * 0.55, rz: (rand() - 0.5) * 70 },
        slide: { x: (rand() - 0.3) * 22, y: (rand() - 0.6) * 10 },
        spin: (rand() < 0.5 ? -1 : 1) * (150 + rand() * 120),
        tumble: (rand() < 0.5 ? -1 : 1) * 180,
        throwAt: T.throwAt + i * T.gap,
        flyAt: 0,
      };
    });
    const landed = T.throwAt + (n - 1) * T.gap + T.flight + T.settle;
    const flyStart = landed + T.rest;
    plans.forEach((p, i) => (p.flyAt = flyStart + i * T.flyGap));
    const end = flyStart + (n - 1) * T.flyGap + T.fly + T.linger;

    const payerCash = cashNode(from);
    const ownerCash = cashNode(to);

    function pose(p: Plan, t: number): Pose | null {
      if (t < p.throwAt) return null;
      const L = p.land;
      if (reduceMotion) {
        const base = { x: L.x, y: L.y, z: 0, tilt: LIE, rz: L.rz, scale: 1 };
        if (t < p.flyAt) return { ...base, o: clamp01((t - p.throwAt) / 200) };
        return { ...base, o: 1 - clamp01((t - p.flyAt) / 400) };
      }
      const ft = t - p.throwAt;
      if (ft < T.flight) {
        const u = ft / T.flight;
        const flat = easeOutCubic(u);
        return {
          x: lerp(launch!.x, L.x, flat),
          y: lerp(launch!.y, L.y, flat),
          z: 170 * Math.sin(Math.PI * u) * (1 - u * 0.3),
          tilt: lerp(8, LIE, flat) + p.tumble * (1 - flat),
          rz: L.rz + p.spin * (1 - flat),
          scale: lerp(0.7, 1, flat),
          o: Math.min(1, u * 6),
        };
      }
      const st = ft - T.flight;
      if (st < T.settle) {
        // A small hop and slide as it comes to rest.
        const u = st / T.settle;
        const e = easeOutCubic(u);
        return {
          x: L.x + p.slide.x * e,
          y: L.y + p.slide.y * e,
          z: 10 * Math.sin(Math.PI * u) * (1 - u),
          tilt: LIE - 5 * Math.sin(Math.PI * u) * (1 - u),
          rz: L.rz + 6 * e,
          scale: 1,
          o: 1,
        };
      }
      const rest = { x: L.x + p.slide.x, y: L.y + p.slide.y, rz: L.rz + 6 };
      if (t < p.flyAt) return { ...rest, z: 0, tilt: LIE, scale: 1, o: 1 };
      const fu = (t - p.flyAt) / T.fly;
      if (fu >= 1) return null;
      // Lift off and gather, then sweep across to the owner.
      const liftEnd = 0.26;
      const gx = lerp(rest.x, pile.x, 0.35);
      const gy = lerp(rest.y, pile.y, 0.35);
      if (fu < liftEnd) {
        const u = easeInOutSine(fu / liftEnd);
        return {
          x: lerp(rest.x, gx, u),
          y: lerp(rest.y, gy, u),
          z: 46 * u,
          tilt: lerp(LIE, 30, u),
          rz: lerp(rest.rz, rest.rz * 0.4, u),
          scale: 1,
          o: 1,
        };
      }
      const u = easeInOutSine((fu - liftEnd) / (1 - liftEnd));
      const cx = (gx + owner!.x) / 2;
      const cy = Math.min(gy, owner!.y) - 80;
      const q = (a: number, b: number, c: number) => (1 - u) * (1 - u) * a + 2 * (1 - u) * u * b + u * u * c;
      return {
        x: q(gx, cx, owner!.x),
        y: q(gy, cy, owner!.y),
        z: 46 * (1 - u),
        tilt: lerp(30, 0, u),
        rz: lerp(rest.rz * 0.4, -12, u),
        scale: lerp(1, 0.42, u),
        o: u > 0.72 ? 1 - (u - 0.72) / 0.28 : 1,
      };
    }

    let frame = 0;
    const t0 = performance.now();
    const loop = (now: number) => {
      const t = now - t0;
      let received = 0;
      plans.forEach((p, i) => {
        const el = noteRefs.current[i];
        const sh = shadowRefs.current[i];
        if (!el || !sh) return;
        const q = pose(p, t);
        if (!q) {
          el.style.opacity = '0';
          sh.style.opacity = '0';
        } else {
          el.style.opacity = q.o.toFixed(3);
          el.style.transform =
            `translate3d(${(q.x - NOTE_W / 2).toFixed(2)}px, ${(q.y - NOTE_H / 2 - q.z).toFixed(2)}px, 0) ` +
            `perspective(700px) rotateX(${q.tilt.toFixed(2)}deg) rotateZ(${q.rz.toFixed(2)}deg) scale(${(q.scale * (1 + q.z / 900)).toFixed(3)})`;
          const so = Math.max(0, 0.32 * (1 - q.z / 220)) * q.o;
          sh.style.opacity = so.toFixed(3);
          sh.style.transform =
            `translate3d(${(q.x - NOTE_W / 2 + q.z * 0.15).toFixed(2)}px, ${(q.y - NOTE_H / 2 + q.z * 0.1).toFixed(2)}px, 0) ` +
            `perspective(700px) rotateX(${LIE}deg) rotateZ(${q.rz.toFixed(2)}deg) scale(${(q.scale * (1 + q.z / 400)).toFixed(3)})`;
        }
        if (t > p.flyAt) received += clamp01(((t - p.flyAt) / T.fly - 0.5) / 0.45);
      });

      // Cash: leaves the payer as the notes are thrown, reaches the owner as they arrive.
      const thrown = clamp01((t - T.throwAt) / ((n - 1) * T.gap + T.flight * 0.5));
      const payerNow = realCash(payerCash);
      const ownerNow = realCash(ownerCash);
      if (Number.isFinite(payerNow)) writeCash(payerCash, payerNow + amount * (1 - easeInOutSine(thrown)));
      if (Number.isFinite(ownerNow)) writeCash(ownerCash, ownerNow - amount * (1 - easeInOutSine(received / n)));

      // "Rent ₹600" over the pile while the money lies there.
      const lb = labelRef.current;
      if (lb) {
        const a = clamp01((t - (landed - T.settle)) / 300) * (1 - clamp01((t - flyStart) / 300));
        lb.style.opacity = a.toFixed(3);
        lb.style.transform = `translate3d(${(pile.x).toFixed(1)}px, ${(pile.y - spread - 30 - 8 * a).toFixed(1)}px, 0) translateX(-50%)`;
      }

      if (t >= end) {
        writeCash(payerCash, realCash(payerCash));
        writeCash(ownerCash, realCash(ownerCash));
        doneRef.current();
        return;
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(frame);
      // Always leave the real figures showing.
      writeCash(payerCash, realCash(payerCash));
      writeCash(ownerCash, realCash(ownerCash));
    };
  }, [amount, board, from, id, to, values]);

  return createPortal(
    <div aria-hidden className="pointer-events-none fixed inset-0 z-40 overflow-hidden">
      {values.map((v, i) => (
        <div
          key={`s${i}`}
          ref={(el) => {
            shadowRefs.current[i] = el;
          }}
          className="absolute top-0 left-0 rounded-lg bg-ink/60 opacity-0 blur-[6px] will-change-transform"
          style={{ width: NOTE_W, height: NOTE_H, transformOrigin: '50% 50%' }}
        />
      ))}
      {values.map((v, i) => (
        <div
          key={`n${i}`}
          ref={(el) => {
            noteRefs.current[i] = el;
          }}
          className="absolute top-0 left-0 opacity-0 drop-shadow-md will-change-transform"
          style={{ width: NOTE_W, height: NOTE_H, transformOrigin: '50% 50%' }}
        >
          <MoneyNote value={v} className="block h-full w-full" />
        </div>
      ))}
      <div
        ref={labelRef}
        className="absolute top-0 left-0 rounded-full bg-ink px-3 py-1 font-display text-sm font-bold whitespace-nowrap text-white opacity-0 shadow-lg"
      >
        Rent {formatRupees(amount)}
      </div>
    </div>,
    document.body,
  );
}
