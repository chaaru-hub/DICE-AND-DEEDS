import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { NOTE_VALUES, formatRupees, notesFor, type NoteValue } from '@dnd/shared';
import { Avatar, Button } from '../components/ui';
import { MoneyNote } from './MoneyNote';

export interface DealPlayer {
  id: string;
  name: string;
  seat: number;
}

interface Props {
  players: DealPlayer[];
  /** Each player's equal share. */
  share: number;
  totalCash: number;
  me: string;
  onDone: () => void;
}

interface Flight {
  key: number;
  value: NoteValue;
  player: number;
  from: DOMRect;
  to: DOMRect;
}

const FLY_MS = 700;

/** A note flying from the bank to a player's pile. */
function FlyingNote({ flight, onLand }: { flight: Flight; onLand: (f: Flight) => void }) {
  const ref = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof el.animate !== 'function') {
      // No animation support: the note simply arrives.
      onLand(flight);
      return;
    }
    const { from, to } = flight;
    const dx = to.left - from.left;
    const dy = to.top - from.top;
    const scale = to.width / from.width;
    const spin = (flight.key % 2 ? 1 : -1) * (14 + (flight.key % 5) * 4);
    const anim = el.animate(
      [
        { transform: `translate(0px, 0px) rotate(0deg) scale(1)`, opacity: 1 },
        { transform: `translate(${dx * 0.5}px, ${dy * 0.5 - 60}px) rotate(${spin}deg) scale(${(1 + scale) / 2})`, opacity: 1, offset: 0.55 },
        { transform: `translate(${dx}px, ${dy}px) rotate(0deg) scale(${scale})`, opacity: 1 },
      ],
      { duration: FLY_MS, easing: 'cubic-bezier(.25,.7,.25,1)', fill: 'forwards' },
    );
    anim.onfinish = () => onLand(flight);
    return () => anim.cancel();
  }, [flight, onLand]);
  return (
    <div
      ref={ref}
      aria-hidden
      className="pointer-events-none fixed z-[60] drop-shadow-xl"
      style={{ left: flight.from.left, top: flight.from.top, width: flight.from.width, transformOrigin: 'top left' }}
    >
      <MoneyNote value={flight.value} className="block w-full" />
    </div>
  );
}

/**
 * The opening of a game: the bank deals every player their equal share in
 * banknotes, one value at a time around the table, and counts it up.
 */
export function MoneyDeal({ players: seated, share, totalCash, me, onDone }: Props) {
  // The table as it was when the deal began; later updates do not restart it.
  const [players] = useState(seated);
  const bundles = useMemo(() => notesFor(share), [share]);
  const reduceMotion = useMemo(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false, []);
  const bankRef = useRef<HTMLDivElement | null>(null);
  const slotRefs = useRef(new Map<string, HTMLDivElement>());
  const [flights, setFlights] = useState<Flight[]>([]);
  // landed[player] = set of note values that have arrived in that player's pile
  const [landed, setLanded] = useState<Set<NoteValue>[]>(() =>
    players.map(() => (reduceMotion ? new Set(bundles.map((b) => b.value)) : new Set())),
  );
  const steps = bundles.length * players.length;
  const [arrived, setArrived] = useState(reduceMotion ? steps : 0);
  const done = arrived >= steps;

  // Deal: each value in turn, around the table.
  useEffect(() => {
    if (reduceMotion) return;
    const gap = Math.min(170, Math.max(80, 2800 / Math.max(1, steps)));
    const timers: ReturnType<typeof setTimeout>[] = [];
    let key = 0;
    bundles.forEach((b, bi) => {
      players.forEach((_, pi) => {
        const at = 600 + (bi * players.length + pi) * gap;
        timers.push(
          setTimeout(() => {
            const bank = bankRef.current?.getBoundingClientRect();
            const slot = slotRefs.current.get(`${pi}:${b.value}`)?.getBoundingClientRect();
            if (!bank || !slot) return;
            const from = new DOMRect(bank.left + bank.width / 2 - 80, bank.top + bank.height / 2 - 40, 160, 80);
            setFlights((f) => [...f, { key: key++, value: b.value, player: pi, from, to: slot }]);
          }, at),
        );
      });
    });
    return () => timers.forEach(clearTimeout);
  }, [bundles, players, reduceMotion, steps]);

  const land = useCallback((f: Flight) => {
    setFlights((all) => all.filter((x) => x.key !== f.key));
    setLanded((all) => all.map((set, i) => (i === f.player ? new Set(set).add(f.value) : set)));
    setArrived((n) => n + 1);
  }, []);

  // Close by itself a little after the last note lands.
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(onDone, 3500);
    return () => clearTimeout(t);
  }, [done, onDone]);

  const counted = (i: number) => bundles.reduce((sum, b) => sum + (landed[i]?.has(b.value) ? b.value * b.count : 0), 0);

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="deal-h" className="fixed inset-0 z-50 overflow-y-auto bg-night/85 backdrop-blur-sm">
      <div className="mx-auto flex min-h-full max-w-6xl flex-col items-center px-4 py-8 text-white">
        <div className="flex w-full justify-end">
          <Button variant="ghost" className="text-white/70 hover:text-white" onClick={onDone}>
            {done ? 'Start playing' : 'Skip'}
          </Button>
        </div>
        <p className="text-[11px] font-semibold tracking-[0.25em] text-white/60">THE BANK DEALS</p>
        <h2 id="deal-h" className="font-display mt-2 text-center text-4xl font-bold sm:text-5xl">
          {formatRupees(share)} each
        </h2>
        <p className="mt-2 text-center text-sm text-white/65">
          {formatRupees(totalCash)} shared equally between {players.length} players
        </p>

        {/* The bank's stack of notes */}
        <div ref={bankRef} aria-hidden className="relative mt-8 h-28 w-56">
          {NOTE_VALUES.slice()
            .reverse()
            .map((v, i) => (
              <div
                key={v}
                className="absolute top-1/2 left-1/2 w-44 drop-shadow-lg"
                style={{ transform: `translate(-50%, -50%) translate(${(i - 3) * 6}px, ${(i - 3) * -3}px) rotate(${(i - 3) * 4}deg)` }}
              >
                <MoneyNote value={v} className="block w-full" />
              </div>
            ))}
        </div>

        {/* The players and their piles */}
        <ul className={`mt-8 grid w-full gap-4 sm:grid-cols-2 ${players.length > 4 ? 'xl:grid-cols-4' : ''}`}>
          {players.map((p, pi) => (
            <li key={p.id} className={`rounded-2xl border p-4 ${p.id === me ? 'border-white/40 bg-white/10' : 'border-white/10 bg-white/5'}`}>
              <div className="flex items-center gap-2">
                <Avatar name={p.name} seat={p.seat} size={28} />
                <span className="truncate text-sm font-semibold">{p.id === me ? `${p.name} (you)` : p.name}</span>
                <span className="num ml-auto text-sm font-bold tabular-nums">{formatRupees(counted(pi))}</span>
              </div>
              <div className={`mt-3 grid gap-x-2 gap-y-3 grid-cols-4`}>
                {bundles.map((b) => {
                  const here = landed[pi]?.has(b.value) ?? false;
                  return (
                    <div key={b.value} className="flex flex-col items-center">
                      <div
                        ref={(el) => {
                          const k = `${pi}:${b.value}`;
                          if (el) slotRefs.current.set(k, el);
                          else slotRefs.current.delete(k);
                        }}
                        className={`relative w-full rounded-md transition-opacity duration-200 ${here ? 'opacity-100' : 'opacity-15'}`}
                      >
                        {/* A little stack when there is more than one note */}
                        {here && b.count > 1 && (
                          <div aria-hidden className="absolute inset-0 translate-x-0.5 -translate-y-0.5 opacity-70">
                            <MoneyNote value={b.value} className="block w-full" />
                          </div>
                        )}
                        <div className="relative">
                          <MoneyNote value={b.value} className="block w-full" />
                        </div>
                      </div>
                      <span className={`mt-1 text-[11px] font-semibold tabular-nums ${here ? 'text-white' : 'text-white/30'}`}>× {b.count}</span>
                    </div>
                  );
                })}
              </div>
            </li>
          ))}
        </ul>

        <p aria-live="polite" className="mt-8 min-h-6 text-center text-sm text-white/80">
          {done ? `Everyone has ${formatRupees(share)}. Good luck!` : 'Dealing the notes…'}
        </p>
      </div>
      {flights.map((f) => (
        <FlyingNote key={f.key} flight={f} onLand={land} />
      ))}
    </div>
  );
}
