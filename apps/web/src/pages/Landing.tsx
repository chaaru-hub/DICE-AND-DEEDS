import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { GROUPS, PAWNS, groupMembers, type GroupId } from '@dnd/shared';
import { Brand, Button, ColorBar, Pill } from '../components/ui';
import { usePawnPictures } from '../game/Pictures';
import { PAWN_COLORS } from '../game/scene/snapshots';
import { DiceRoller } from './DiceRoller';
import { FloatingPieces } from './FloatingPieces';

const JOIN_KEY = 'dnd:join-code';

/** A room code typed on the intro page, kept through sign-in for the lobby. */
export function savedJoinCode(): string {
  const code = sessionStorage.getItem(JOIN_KEY) ?? '';
  return /^[A-Z]{6}$/.test(code) ? code : '';
}

export function clearSavedJoinCode(): void {
  sessionStorage.removeItem(JOIN_KEY);
}

function Section({ id, title, children, className = '' }: { id: string; title: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className={`mx-auto max-w-6xl px-4 py-14 sm:px-8 ${className}`}>
      <h2 id={`${id}-h`} className="font-display text-3xl font-bold sm:text-4xl">
        {title}
      </h2>
      <div className="mt-8">{children}</div>
    </section>
  );
}

const FEATURES: { color: string; title: string; text: string }[] = [
  { color: '#7B5CFF', title: 'A 3D board', text: 'Orbit the whole board, roll real 3D dice and watch houses grow on your cities.' },
  { color: '#1FB5A6', title: 'Online rooms', text: 'Create a room, share a six-letter code, and reconnect if your signal drops.' },
  { color: '#FFC60A', title: 'Build and upgrade', text: 'Own a colour group, then build up to four houses and a hotel to raise the rent.' },
  { color: '#F2545B', title: 'Your table, your rules', text: 'Pick starting cash, a turn timer and house rules before the first roll.' },
];

const STEPS: { n: string; color: string; title: string; text: string }[] = [
  { n: '01', color: '#7B5CFF', title: 'Roll', text: 'Throw two dice. Doubles give you another go.' },
  { n: '02', color: '#3A86FF', title: 'Move', text: 'Your pawn travels clockwise around the 40 spaces.' },
  { n: '03', color: '#E83E8C', title: 'Buy or pay', text: 'Buy the city you land on, or pay rent to its owner.' },
  { n: '04', color: '#1FB5A6', title: 'Build', text: 'Complete a colour group to build houses and hotels.' },
];

export function Landing() {
  const navigate = useNavigate();
  const pics = usePawnPictures();
  const [code, setCode] = useState('');
  // The top section: the dice are thrown across all of it.
  const [stage, setStage] = useState<HTMLDivElement | null>(null);

  const join = (e: FormEvent) => {
    e.preventDefault();
    if (code.length === 6) sessionStorage.setItem(JOIN_KEY, code);
    navigate('/login');
  };

  return (
    <div className="overflow-x-hidden bg-paper">
      <div ref={setStage} className="relative flex min-h-svh flex-col">
      <FloatingPieces />
      {/* Nav */}
      <header className="relative z-10 mx-auto flex h-20 w-full max-w-7xl items-center justify-between px-4 text-base sm:px-8">
        <Brand />
        <nav aria-label="Main" className="flex items-center gap-5 text-sm">
          <a href="#how" className="hidden hover:underline sm:inline">
            How to play
          </a>
          <a href="#cities" className="hidden hover:underline sm:inline">
            Cities
          </a>
          <a href="#pawns" className="hidden hover:underline sm:inline">
            Pawns
          </a>
          <Link to="/login" className="font-medium hover:underline">
            Log in
          </Link>
          <Link to="/login" className="inline-flex h-9 items-center rounded-lg bg-night px-4 font-semibold text-white hover:bg-night-soft">
            Play now
          </Link>
        </nav>
      </header>

      {/* Hero */}
      <section className="relative z-10 mx-auto grid w-full max-w-7xl flex-1 content-center items-center gap-12 px-4 py-10 sm:px-8 lg:grid-cols-[1fr_600px]">
        <div>
          <Pill className="px-4 py-1.5 text-sm">2 TO 8 PLAYERS · ONLINE · 3D BOARD</Pill>
          <h1 className="font-display mt-6 text-7xl leading-[0.92] font-bold sm:text-8xl xl:text-9xl">
            Roll. Buy. <span className="block">Build.</span>
          </h1>
          <p className="mt-7 max-w-xl text-xl leading-relaxed text-ink-soft">
            Dice and Deeds is an original city-trading game across India. Buy cities from Surat to Mumbai, build houses and hotels, and outlast your rivals.
          </p>
          <div className="mt-9 flex flex-wrap gap-4">
            <Button variant="primary" className="h-14 px-8 text-lg" onClick={() => navigate('/login')}>
              Create a room
            </Button>
            <Button className="h-14 px-8 text-lg" onClick={() => document.getElementById('cta-code')?.focus()}>
              Join with a code
            </Button>
          </div>
        </div>
        <DiceRoller stage={stage} />
      </section>
      </div>

      {/* Numbers */}
      <section aria-label="The game in numbers" className="bg-night text-white">
        <dl className="mx-auto grid max-w-6xl grid-cols-2 gap-6 px-4 py-10 sm:px-8 md:grid-cols-4">
          {(
            [
              ['2 to 8', 'players per room'],
              ['22', 'Indian cities to own'],
              ['4', 'build stages, then a hotel'],
              ['3D', 'board you can orbit and zoom'],
            ] as const
          ).map(([big, small]) => (
            <div key={small}>
              <dt className="sr-only">{small}</dt>
              <dd className="font-display text-4xl font-bold">{big}</dd>
              <dd className="mt-1 text-sm text-white/65">{small}</dd>
            </div>
          ))}
        </dl>
      </section>

      {/* Features */}
      <Section id="features" title={<>Everything a trading game needs, <span className="block">rebuilt for the browser</span></>}>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map((f) => (
            <div key={f.title} className="rounded-2xl border border-line bg-surface p-5">
              <span aria-hidden className="block size-2.5 rounded-full" style={{ background: f.color }} />
              <h3 className="mt-3 font-semibold">{f.title}</h3>
              <p className="mt-1 text-sm text-ink-soft">{f.text}</p>
            </div>
          ))}
        </div>
      </Section>

      {/* How a turn works */}
      <Section id="how" title="How a turn works">
        <ol className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((s) => (
            <li key={s.n} className="border-t-2 pt-3" style={{ borderColor: s.color }}>
              <p className="font-display text-3xl font-bold" style={{ color: s.color }}>
                {s.n}
              </p>
              <h3 className="mt-1 font-semibold">{s.title}</h3>
              <p className="mt-1 text-sm text-ink-soft">{s.text}</p>
            </li>
          ))}
        </ol>
      </Section>

      {/* Cities */}
      <Section id="cities" title="22 cities, 8 colour groups">
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {(Object.keys(GROUPS).map(Number) as GroupId[]).map((g) => (
            <li key={g} className="overflow-hidden rounded-xl border border-line bg-surface">
              <div className="h-1.5" style={{ background: GROUPS[g].color }} />
              <div className="p-3">
                <p className="text-[11px] font-semibold tracking-wider text-ink-soft">{GROUPS[g].name.toUpperCase()}</p>
                <p className="mt-0.5 text-sm font-semibold">{groupMembers(g).map((c) => c.name).join(', ')}</p>
              </div>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-ink-soft">Plus four Metro lines and two utilities.</p>
      </Section>

      {/* Pawns */}
      <Section id="pawns" title="Pick your pawn">
        <ul className="grid grid-cols-4 gap-3 sm:grid-cols-8">
          {PAWNS.map((p) => (
            <li key={p} className="flex flex-col items-center rounded-xl border border-line bg-surface px-2 pt-3 pb-2">
              {pics[p] ? <img src={pics[p]} alt="" className="size-20 object-contain" /> : <span aria-hidden className="m-5 size-10 rounded-full" style={{ background: PAWN_COLORS[p][0] }} />}
              <span className="mt-1 text-xs font-semibold">{p}</span>
            </li>
          ))}
        </ul>
      </Section>

      {/* Call to action */}
      <section className="mx-auto max-w-6xl px-4 pb-10 sm:px-8">
        <div className="grid items-center gap-6 rounded-3xl bg-night p-8 text-white md:grid-cols-[1fr_340px]">
          <div>
            <ColorBar className="mb-4 w-32" />
            <h2 className="font-display text-3xl font-bold">Ready to roll?</h2>
            <p className="mt-2 text-sm text-white/65">Start a room, share the six-letter code, and play with friends anywhere.</p>
          </div>
          <div className="space-y-3">
            <Button variant="primary" className="w-full" onClick={() => navigate('/login')}>
              Create a room
            </Button>
            <form onSubmit={join} className="flex gap-2">
              <label htmlFor="cta-code" className="sr-only">
                Room code
              </label>
              <input
                id="cta-code"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 6))}
                placeholder="ROOM CODE"
                autoComplete="off"
                className="h-10 min-w-0 flex-1 rounded-lg border border-white/15 bg-white/5 px-3 text-sm font-semibold tracking-[0.2em] text-white placeholder:text-white/40 focus:border-white/50 focus:outline-none"
              />
              <Button type="submit" className="border-white bg-white text-ink" disabled={code.length !== 6}>
                Join
              </Button>
            </form>
          </div>
        </div>
        <p className="mt-8 text-xs text-ink-soft">Dice and Deeds is an independent game with original artwork, names and rules. It is not affiliated with any other board game.</p>
      </section>
    </div>
  );
}
