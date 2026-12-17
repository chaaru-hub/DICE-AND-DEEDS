import { useMemo } from 'react';
import {
  GROUPS,
  OWNABLE_INDEXES,
  PAWNS,
  SPACES,
  formatRupees,
  seatColor,
  spaceAt,
  type GameOverPlayer,
  type GameOverView,
  type PawnShape,
} from '@dnd/shared';
import { Avatar, Brand, Button } from '../components/ui';
import { SpinningPawn } from './SpinningPawn';

const rs = formatRupees;
const CITY_COUNT = SPACES.filter((s) => s.kind === 'city').length;
const isPawn = (p: string | null): p is PawnShape => PAWNS.some((x) => x === p);

/** "1h 12m", "42m", "under a minute". */
export function shortLength(seconds: number): string {
  if (seconds < 60) return 'under a minute';
  const m = Math.round(seconds / 60);
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
}

interface Breakdown {
  cash: number;
  propertyValue: number;
  properties: { index: number; name: string; value: number; color: string; mortgaged: boolean }[];
  houses: number;
  houseValue: number;
  houseCost: number;
  hotels: number;
  hotelValue: number;
  hotelEach: number;
}

/** What a player's worth is made of; adds up exactly as the server ranks players. */
export function breakdownFor(over: GameOverView, playerId: string): Breakdown {
  const game = over.game;
  const b: Breakdown = { cash: 0, propertyValue: 0, properties: [], houses: 0, houseValue: 0, houseCost: 200, hotels: 0, hotelValue: 0, hotelEach: 700 };
  const p = game?.players.find((x) => x.id === playerId);
  if (!game || !p || p.bankrupt) return b;
  b.cash = p.cash;
  for (const index of OWNABLE_INDEXES) {
    const st = game.properties[index];
    if (st?.owner !== playerId) continue;
    const space = spaceAt(index);
    if (space.kind !== 'city' && space.kind !== 'metro' && space.kind !== 'utility') continue;
    const value = st.mortgaged ? space.price - space.mortgage : space.price;
    const color = space.kind === 'city' ? GROUPS[space.group].color : space.kind === 'metro' ? '#4B5563' : '#FFC60A';
    b.properties.push({ index, name: space.name, value, color, mortgaged: st.mortgaged });
    b.propertyValue += value;
    if (space.kind === 'city') {
      b.houseCost = space.houseCost;
      // A hotel counts as its price plus the four houses it replaced.
      b.hotelEach = space.hotelCost + 4 * space.houseCost;
      if (st.houses === 5) {
        b.hotels += 1;
        b.hotelValue += space.hotelCost + 4 * space.houseCost;
      } else {
        b.houses += st.houses;
        b.houseValue += st.houses * space.houseCost;
      }
    }
  }
  return b;
}

const SEGMENTS = [
  { key: 'cash', color: '#1FB5A6' },
  { key: 'propertyValue', color: '#7B5CFF' },
  { key: 'houseValue', color: '#FF9F1C' },
  { key: 'hotelValue', color: '#F2545B' },
] as const;

/** Paper confetti falling over the page; still for reduced motion. */
function Confetti() {
  const bits = useMemo(() => {
    const colors = ['#7B5CFF', '#3A86FF', '#1FB5A6', '#FFC60A', '#FF9F1C', '#F2545B', '#E83E8C', '#FFFFFF'];
    let seed = 7;
    const rand = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
    return Array.from({ length: 46 }, (_, i) => ({
      left: rand() * 100,
      delay: -rand() * 9,
      duration: 7 + rand() * 6,
      size: 6 + rand() * 8,
      round: i % 4 === 0,
      color: colors[i % colors.length] ?? '#FFC60A',
      drift: (rand() - 0.5) * 120,
      spin: rand() * 360,
    }));
  }, []);
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 overflow-hidden">
      {bits.map((b, i) => (
        <span
          key={i}
          className="confetti"
          style={{
            left: `${b.left}%`,
            width: b.size,
            height: b.round ? b.size : b.size * 0.45,
            borderRadius: b.round ? '50%' : 2,
            background: b.color,
            animationDelay: `${b.delay}s`,
            animationDuration: `${b.duration}s`,
            ['--drift' as string]: `${b.drift}px`,
            ['--spin' as string]: `${b.spin}deg`,
          }}
        />
      ))}
    </div>
  );
}

function Crown() {
  return (
    <svg viewBox="0 0 40 26" className="h-7 w-11 drop-shadow" aria-hidden>
      <path d="M3 22 L1 6 L12 14 L20 2 L28 14 L39 6 L37 22 Z" fill="#FFC60A" stroke="#E0A800" strokeWidth="1.5" strokeLinejoin="round" />
      <rect x="3" y="21" width="34" height="4" rx="1.5" fill="#E0A800" />
    </svg>
  );
}

function Line({ color, title, detail, value }: { color: string; title: string; detail: string; value: number }) {
  return (
    <div className="flex items-center gap-3 border-t border-line py-3">
      <span aria-hidden className="size-3 shrink-0 rounded-[3px]" style={{ background: color }} />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{title}</p>
        <p className="text-xs text-ink-soft">{detail}</p>
      </div>
      <p className="num font-display text-lg font-bold">{rs(value)}</p>
    </div>
  );
}

function Tile({ value, label }: { value: string; label: string }) {
  return (
    <div className="rounded-2xl border border-white/12 bg-white/5 px-4 py-3">
      <p className="num font-display text-2xl font-bold">{value}</p>
      <p className="mt-0.5 text-xs text-white/60">{label}</p>
    </div>
  );
}

interface Props {
  result: GameOverView;
  me: string;
  onPlayAgain: () => void;
  onLobby: () => void;
}

/** After the match: the winner's card, the final standings and the numbers of the game. */
export function WinnerScreen({ result, me, onPlayAgain, onLobby }: Props) {
  const byId = new Map<string, GameOverPlayer>(result.players.map((p) => [p.playerId, p]));
  const name = (id: string) => byId.get(id)?.username ?? `Player ${(byId.get(id)?.seat ?? 0) + 1}`;
  const top = result.results.find((r) => r.is_winner) ?? result.results[0];
  const winnerId = top?.player_id ?? '';
  const winner = byId.get(winnerId);
  const b = breakdownFor(result, winnerId);
  const total = top?.final_net_worth ?? 0;
  const best = Math.max(1, ...result.results.map((r) => r.final_net_worth));
  const citiesBought = result.game ? SPACES.filter((s) => s.kind === 'city' && result.game?.properties[s.index]?.owner).length : 0;
  const shape: PawnShape = isPawn(winner?.pawn ?? null) ? (winner?.pawn as PawnShape) : 'Classic';
  const meta = `Room ${result.code} · ${shortLength(result.durationSeconds)} · ${result.turns} turns`;

  return (
    <div className="relative min-h-svh overflow-hidden bg-night text-white">
      <Confetti />
      <div className="relative mx-auto max-w-6xl px-4 pb-10 sm:px-8">
        <header className="flex h-16 items-center justify-between">
          <Brand light />
          <span className="rounded-full border border-white/20 px-4 py-1.5 text-xs font-semibold tracking-[0.12em]">
            GAME OVER · ROOM {result.code}
          </span>
        </header>

        <div className="mt-4 grid items-start gap-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
          {/* The winner's card */}
          <section
            aria-labelledby="winner-h"
            className="winner-card relative overflow-hidden rounded-[28px] border-[3px] border-[#FFC60A] bg-surface text-ink shadow-[0_30px_80px_-20px_rgba(0,0,0,0.6)]"
          >
            <div aria-hidden className="flex h-2">
              {Object.values(GROUPS).map((g) => (
                <span key={g.id} className="flex-1" style={{ background: g.color }} />
              ))}
            </div>
            <div className="p-6 sm:p-8">
              <div className="flex items-center gap-5">
                <div className="relative flex w-32 shrink-0 flex-col items-center">
                  <Crown />
                  <span aria-hidden className="absolute top-8 size-28 rounded-full bg-[radial-gradient(circle,rgba(255,198,10,0.45),transparent_68%)]" />
                  <SpinningPawn shape={shape} index={0} className="relative -mt-1 size-28" />
                </div>
                <div className="min-w-0">
                  <span className="inline-block rounded-full border border-[#E0A800] bg-[#FFC60A] px-3 py-0.5 text-[11px] font-bold tracking-[0.14em]">WINNER</span>
                  <h1 id="winner-h" className="font-display mt-2 truncate text-5xl font-bold sm:text-6xl">
                    {name(winnerId)}
                    {winnerId === me && (
                      <>
                        {' '}
                        <span className="align-middle text-base font-semibold text-ink-soft">(you)</span>
                      </>
                    )}
                  </h1>
                  <p className="mt-1 text-sm text-ink-soft">{meta}</p>
                  {result.reason === 'time_limit' && <p className="text-xs text-ink-soft">Time ran out: the richest player wins.</p>}
                </div>
              </div>

              <p className="mt-6 text-[11px] font-semibold tracking-[0.14em] text-ink-soft">TOTAL WORTH</p>
              <div className="flex flex-wrap items-end gap-x-4">
                <p className="num font-display text-6xl leading-none font-bold sm:text-7xl">{rs(total)}</p>
                <p className="pb-1 text-sm text-ink-soft">cash + properties + buildings</p>
              </div>
              <div className="mt-4 flex h-2.5 overflow-hidden rounded-full bg-paper" role="img" aria-label="How the total worth is made up">
                {SEGMENTS.map((s) => (
                  <span key={s.key} style={{ width: `${total > 0 ? (b[s.key] / total) * 100 : 0}%`, background: s.color }} />
                ))}
              </div>

              <div className="mt-4">
                <Line color="#1FB5A6" title="Cash in hand" detail="Notes in the bank tray" value={b.cash} />
                <Line
                  color="#7B5CFF"
                  title="Properties"
                  detail={`${b.properties.length} ${b.properties.length === 1 ? 'city, rail or utility' : 'cities, rails and utilities'} at purchase price${b.properties.some((p) => p.mortgaged) ? ' (mortgaged ones at half)' : ''}`}
                  value={b.propertyValue}
                />
                <Line color="#FF9F1C" title="Houses" detail={`${b.houses} house${b.houses === 1 ? '' : 's'} × ${rs(b.houseCost)}`} value={b.houseValue} />
                <Line color="#F2545B" title="Hotels" detail={`${b.hotels} hotel${b.hotels === 1 ? '' : 's'} × ${rs(b.hotelEach)} (with the 4 houses it replaced)`} value={b.hotelValue} />
              </div>

              <p className="mt-5 text-[11px] font-semibold tracking-[0.14em] text-ink-soft">PROPERTIES OWNED</p>
              {b.properties.length === 0 ? (
                <p className="mt-2 text-sm text-ink-soft">None: won on cash alone.</p>
              ) : (
                <ul className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {b.properties.map((p) => (
                    <li key={p.index} className="flex items-center gap-2.5 rounded-xl border border-line px-3 py-2">
                      <span aria-hidden className="h-7 w-1.5 shrink-0 rounded-full" style={{ background: p.color }} />
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold">{p.name}</span>
                        <span className="num block text-xs text-ink-soft">
                          {rs(p.value)}
                          {p.mortgaged && ' · mortgaged'}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          {/* Standings and numbers */}
          <div className="space-y-4">
            <section aria-labelledby="standings-h" className="rounded-2xl border border-white/12 bg-white/5 p-5">
              <h2 id="standings-h" className="text-[11px] font-semibold tracking-[0.14em] text-white/70">
                FINAL STANDINGS
              </h2>
              <ol className="mt-3 space-y-3">
                {result.results.map((r) => {
                  const seat = byId.get(r.player_id)?.seat ?? 0;
                  return (
                    <li key={r.player_id} className={`flex items-center gap-3 ${r.is_bankrupt ? 'opacity-50' : ''}`}>
                      <span className="num w-4 text-sm text-white/60">{r.placement}</span>
                      <span className={`rounded-full ${r.is_winner ? 'ring-2 ring-[#FFC60A] ring-offset-2 ring-offset-night' : ''}`}>
                        <Avatar name={name(r.player_id)} seat={seat} size={30} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="truncate font-semibold">
                            {name(r.player_id)}
                            {r.player_id === me && (
                              <>
                                {' '}
                                <span className="text-xs font-normal text-white/60">(you)</span>
                              </>
                            )}
                          </span>
                          <span className="num shrink-0 text-sm font-semibold">{r.is_bankrupt ? 'Bankrupt' : rs(r.final_net_worth)}</span>
                        </div>
                        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/10">
                          <div className="h-full rounded-full" style={{ width: `${(r.final_net_worth / best) * 100}%`, background: seatColor(seat) }} />
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </section>

            <div className="grid grid-cols-2 gap-3">
              <Tile value={shortLength(result.durationSeconds)} label="Game time" />
              <Tile value={String(result.turns)} label="Turns played" />
              <Tile value={`${citiesBought} of ${CITY_COUNT}`} label="Cities bought" />
              <Tile value={rs(result.rentReceived[winnerId] ?? 0)} label={`Rent collected by ${name(winnerId)}`} />
            </div>

            <Button variant="primary" className="h-12 w-full text-base" onClick={onPlayAgain}>
              Play again
            </Button>
            <Button className="w-full border-white/20 bg-transparent text-white hover:border-white/50" onClick={onLobby}>
              Back to lobby
            </Button>
            <p className="text-xs text-white/50">
              Total worth = cash + the price of every property owned (mortgaged ones at half) + houses and hotels. Dice and Deeds is an independent game with original artwork and names.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
