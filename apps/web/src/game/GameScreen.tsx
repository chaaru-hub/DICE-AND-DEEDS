import { useEffect, useMemo, useState } from 'react';
import {
  DECK_NAMES,
  PLAY_SECONDS,
  ROLL_SECONDS,
  SPACES,
  GROUPS,
  OWNABLE_INDEXES,
  PAUSE_FINE,
  cardById,
  cashPerPlayer,
  formatRupees,
  isOwnable,
  rentFor,
  spaceAt,
  type Ack,
  type GameAction,
  type GamePlayer,
  type GameView,
  type RoomView,
} from '@dnd/shared';
import { Avatar, Brand, Button } from '../components/ui';
import { Board3D } from './Board3D';
import { BuildPanel } from './BuildPanel';
import { DeedCard } from './DeedCard';
import { describe } from './describe';
import type { CameraView } from './scene/BoardScene';
import type { GameClient } from './useGame';

interface Props {
  room: RoomView;
  game: GameView;
  me: string;
  client: GameClient;
}

const rs = formatRupees;

function citiesOwned(game: GameView, id: string): number {
  return OWNABLE_INDEXES.filter((i) => game.properties[i]?.owner === id).length;
}

function statusOf(game: GameView, p: GamePlayer, online: boolean): { text: string; tone: 'go' | 'warn' | 'mute' } {
  if (p.bankrupt) return { text: 'Out', tone: 'mute' };
  if (p.id === game.current) {
    const text = { roll: p.inPause ? 'In PAUSE' : 'To roll', buy: 'Buying', rent: 'Paying rent', draw: 'Drawing a card', debt: 'Owes money', end: 'Ending turn', over: 'Finished' }[game.phase];
    return { text, tone: game.phase === 'debt' ? 'warn' : 'go' };
  }
  if (!online) return { text: 'Offline', tone: 'mute' };
  if (p.inPause) return { text: 'In PAUSE', tone: 'mute' };
  return { text: 'Waiting', tone: 'mute' };
}

/** Seconds left on the turn timer, ticking. */
function useCountdown(deadline: number | null): number | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!deadline) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [deadline]);
  return deadline ? Math.max(0, Math.ceil((deadline - now) / 1000)) : null;
}

export function GameScreen({ room, game, me, client }: Props) {
  const [selected, setSelected] = useState<number | null>(null);
  const [deed, setDeed] = useState<number | null>(null);
  // A property clicked on the board: its title deed hovers over the board, on this screen only.
  const [floatDeed, setFloatDeed] = useState<number | null>(null);
  // The side card shows one thing at a time, so the screen never scrolls.
  const [tab, setTab] = useState<'build' | 'space' | 'log'>(() =>
    SPACES.some((sp) => sp.kind === 'city' && game.properties[sp.index]?.owner === me) ? 'build' : 'log',
  );
  const clickSpace = (i: number) => {
    setSelected(i);
    setFloatDeed(isOwnable(spaceAt(i)) ? i : null);
  };
  const [view, setView] = useState<CameraView>('angled');
  const [turn, setTurn] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [card, setCard] = useState<{ id: number; cardId: string; playerId: string } | null>(null);
  // Without 3D, drawn cards are shown as a panel instead of floating over the board.
  const [no3d, setNo3d] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [manage, setManage] = useState(false);

  const names = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of room.players) map.set(p.playerId, p.username ?? `Player ${p.seat + 1}`);
    return map;
  }, [room.players]);
  const plainName = (id: string) => names.get(id) ?? 'A player';
  const name = (id: string) => (id === me ? 'You' : plainName(id));

  // Show a drawn card for a few seconds.
  useEffect(() => {
    const drawn = [...client.latest].reverse().find((e) => e.event.type === 'card');
    if (drawn && drawn.event.type === 'card') setCard({ id: drawn.id, cardId: drawn.event.cardId, playerId: drawn.event.playerId });
  }, [client.latest]);
  useEffect(() => {
    if (!card) return;
    const t = setTimeout(() => setCard(null), 6000);
    return () => clearTimeout(t);
  }, [card]);

  const act = async (action: GameAction) => {
    setBusy(true);
    setError(null);
    const res: Ack<null> = await client.act(action);
    setBusy(false);
    if (!res.ok) setError(res.error);
  };

  const meP = game.players.find((p) => p.id === me);
  const current = game.players.find((p) => p.id === game.current);
  const myTurn = game.current === me && game.phase !== 'over';
  const seconds = useCountdown(room.turnDeadline);
  const gameLeft = useCountdown(room.gameEndsAt);
  const s = room.settings;
  // The space card shows what was clicked, else where the current player stands.
  const shown = selected ?? current?.position ?? 0;

  return (
    <div className="flex min-h-svh flex-col bg-paper lg:h-svh lg:overflow-hidden">
      {/* Top bar */}
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-line bg-surface px-5 py-2">
        <Brand />
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-full border border-line px-3 py-1.5 text-ink-soft">
            ROOM <span className="font-semibold tracking-[0.12em] text-ink">{room.code}</span>
          </span>
          <span className="hidden rounded-full border border-line px-3 py-1.5 text-ink-soft sm:inline">
            {game.players.length} players · {rs(cashPerPlayer(s.totalCash, game.players.length))} each · {s.gameMinutes / 60} h game
          </span>
          {gameLeft !== null && (
            <span
              className={`num rounded-full border px-3 py-1.5 font-semibold ${gameLeft <= 300 ? 'border-danger/40 text-danger' : 'border-line text-ink'}`}
              title="When time is up, the richest player wins"
            >
              Game ends in {clock(gameLeft)}
            </span>
          )}
          {confirmLeave ? (
            <>
              <Button className="h-8 border-danger/40 text-danger" onClick={() => void client.leaveRoom()}>
                Leave and go bankrupt
              </Button>
              <Button className="h-8" onClick={() => setConfirmLeave(false)}>
                Stay
              </Button>
            </>
          ) : (
            <Button className="h-8" onClick={() => setConfirmLeave(true)}>
              Leave room
            </Button>
          )}
        </div>
      </header>

      <div className="grid gap-3 p-3 lg:min-h-0 lg:flex-1 lg:grid-cols-[230px_minmax(0,1fr)_300px]">
        {/* Players */}
        <aside className="flex flex-col gap-3 lg:min-h-0 lg:overflow-hidden">
          <section aria-labelledby="players-h">
            <h2 id="players-h" className="mb-2 text-[11px] font-semibold tracking-wider text-ink-soft">
              PLAYERS
            </h2>
            <ul className="space-y-1.5">
              {game.players.map((p) => {
                const rp = room.players.find((x) => x.playerId === p.id);
                const st = statusOf(game, p, rp?.connected ?? false);
                const isCurrent = p.id === game.current;
                return (
                  <li key={p.id} className={`flex items-center gap-2.5 rounded-xl border bg-surface px-3 py-2 ${isCurrent ? 'border-violet ring-1 ring-violet' : 'border-line'} ${p.bankrupt ? 'opacity-50' : ''}`}>
                    <Avatar name={plainName(p.id)} seat={p.seat} size={28} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold">
                        {plainName(p.id)}
                        {p.id === me && <span className="ml-1 text-xs font-normal text-ink-soft">(you)</span>}
                      </p>
                      <p className="text-xs text-ink-soft">{citiesOwned(game, p.id)} cities</p>
                    </div>
                    <div className="text-right">
                      <p className="num text-sm font-semibold">{p.bankrupt ? '' : rs(p.cash)}</p>
                      <p className={`text-[11px] font-medium ${st.tone === 'go' ? 'text-cta' : st.tone === 'warn' ? 'text-danger' : 'text-ink-soft'}`}>{st.text}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
          <MyCities
            game={game}
            me={me}
            title={`${meP ? plainName(me) : 'Your'}'s cities`}
            onPick={(i) => {
              setSelected(i);
              setTab('space');
            }}
          />
        </aside>

        {/* Board */}
        <section aria-label="Board" className="flex min-h-[420px] flex-col lg:min-h-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-semibold tracking-wider text-ink-soft">CAMERA</span>
              <div role="radiogroup" aria-label="Camera" className="flex gap-1">
                {(
                  [
                    ['top', 'Top'],
                    ['angled', '3D'],
                    ['low', 'Low'],
                  ] as const
                ).map(([v, label]) => (
                  <button key={v} type="button" role="radio" aria-checked={view === v} onClick={() => setView(v)} className={`h-8 rounded-lg border px-3 text-xs font-semibold ${view === v ? 'border-ink bg-ink text-white' : 'border-line bg-surface'}`}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex gap-1">
              <button type="button" onClick={() => setTurn((t) => t - 1)} className="h-8 rounded-lg border border-line bg-surface px-3 text-xs font-semibold">
                ↺ Turn
              </button>
              <button type="button" onClick={() => setTurn((t) => t + 1)} className="h-8 rounded-lg border border-line bg-surface px-3 text-xs font-semibold">
                Turn ↻
              </button>
            </div>
          </div>
          <div className="relative mt-2 min-h-0 flex-1 overflow-hidden rounded-2xl bg-gradient-to-b from-[#F3F5F9] to-[#DCE1EA]">
            <Board3D
              game={game}
              latest={client.latest}
              view={view}
              turn={turn}
              onSpaceClick={clickSpace}
              drawFrom={game.phase === 'draw' ? game.drawFrom : null}
              canDraw={myTurn && game.phase === 'draw' && !busy}
              onDeckClick={() => void act({ type: 'draw_card' })}
              onUnavailable={() => setNo3d(true)}
            />
            {floatDeed !== null && (
              <DeedCard
                key={floatDeed}
                variant="float"
                index={floatDeed}
                property={game.properties[floatDeed]}
                ownerName={(() => {
                  const owner = game.properties[floatDeed]?.owner;
                  return owner ? name(owner) : null;
                })()}
                onClose={() => setFloatDeed(null)}
              />
            )}
            {myTurn && game.phase === 'draw' && game.drawFrom && (
              <div className="absolute inset-x-0 bottom-6 mx-auto w-fit max-w-[calc(100%-24px)] rounded-2xl bg-surface/95 px-6 py-4 text-center shadow-lg">
                <p className="font-display text-lg font-bold">Draw a {DECK_NAMES[game.drawFrom]} card</p>
                <p className="text-sm text-ink-soft">Click the glowing {DECK_NAMES[game.drawFrom]} stack on the board.</p>
                <Button variant="primary" className="mt-2" disabled={busy} onClick={() => void act({ type: 'draw_card' })}>
                  Draw the card
                </Button>
              </div>
            )}
            {myTurn && game.phase === 'roll' && meP && (
              <div className="absolute inset-x-0 bottom-6 mx-auto w-fit rounded-2xl bg-surface/95 px-6 py-4 text-center shadow-lg">
                <p className="font-display text-lg font-bold">Your move, {plainName(me)}</p>
                <Button variant="primary" className="mt-2" disabled={busy} onClick={() => void act({ type: 'roll' })}>
                  {game.doubles > 0 ? 'Roll again' : 'Roll the dice'}
                </Button>
              </div>
            )}
            {myTurn && game.phase === 'rent' && game.rentDue && (
              <div className="absolute inset-x-0 bottom-6 mx-auto w-fit rounded-2xl bg-surface/95 px-6 py-4 text-center shadow-lg">
                <p className="font-display text-lg font-bold">
                  Rent due: <span className="num">{rs(game.rentDue.amount)}</span>
                </p>
                <p className="text-sm text-ink-soft">
                  {spaceAt(game.rentDue.space).name} belongs to {plainName(game.rentDue.to)}
                </p>
                <Button variant="primary" className="mt-2" disabled={busy} onClick={() => void act({ type: 'pay_rent' })}>
                  Pay rent
                </Button>
              </div>
            )}
            {card && no3d && <CardPopup cardId={card.cardId} who={name(card.playerId)} onClose={() => setCard(null)} />}
            {card && !no3d && (
              <p role="status" className="sr-only">
                {name(card.playerId)} drew {DECK_NAMES[cardById(card.cardId).deck]}: {cardById(card.cardId).text}
              </p>
            )}
          </div>
        </section>

        {/* Turn, then Build / Space / Log in one card */}
        <aside className="flex flex-col gap-3 lg:min-h-0">
          <section aria-labelledby="turn-h" className="shrink-0 rounded-2xl bg-night p-4 text-white">
            <div className="flex items-center gap-2.5">
              {current && <Avatar name={plainName(current.id)} seat={current.seat} size={30} />}
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-semibold tracking-wider text-white/60">{myTurn ? 'YOUR TURN' : 'NOW PLAYING'}</p>
                <h2 id="turn-h" className="font-display truncate text-lg leading-tight font-bold">
                  {current ? plainName(current.id) : '—'}
                </h2>
              </div>
              {game.dice && (
                <p className="text-right text-[11px] text-white/60">
                  Last roll
                  <span className="num block text-sm font-semibold text-white">
                    {game.dice[0]} + {game.dice[1]} = {game.dice[0] + game.dice[1]}
                  </span>
                </p>
              )}
            </div>
            <TimerBar seconds={seconds} stage={room.turnStage} />
            {myTurn && meP ? (
              <TurnActions game={game} me={meP} busy={busy} act={act} ownerName={plainName} />
            ) : game.phase === 'draw' && game.drawFrom && current ? (
              <p className="mt-3 text-sm text-white/60">
                {plainName(current.id)} is drawing a {DECK_NAMES[game.drawFrom]} card.
              </p>
            ) : game.phase === 'rent' && game.rentDue && current ? (
              <p className="mt-3 text-sm text-white/60">
                {plainName(current.id)} owes {name(game.rentDue.to)} <span className="num font-semibold text-white">{rs(game.rentDue.amount)}</span> rent for{' '}
                {spaceAt(game.rentDue.space).name}.
              </p>
            ) : (
              <p className="mt-3 text-sm text-white/60">Waiting for {current ? plainName(current.id) : 'the next player'}.</p>
            )}
            {error && (
              <p role="alert" className="mt-2 text-sm text-[#FF9B9E]">
                {error}
              </p>
            )}
          </section>

          <div className="flex min-h-[320px] flex-col overflow-hidden rounded-2xl border border-line bg-surface lg:min-h-0 lg:flex-1">
            <div role="tablist" aria-label="Side panel" className="flex shrink-0 border-b border-line">
              {(
                [
                  ['build', 'Build'],
                  ['space', 'Space'],
                  ['log', 'Log'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  id={`tab-${id}`}
                  aria-selected={tab === id}
                  aria-controls={`panel-${id}`}
                  onClick={() => setTab(id)}
                  className={`flex-1 border-b-2 py-2 text-xs font-semibold ${tab === id ? 'border-ink text-ink' : 'border-transparent text-ink-soft hover:text-ink'}`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div role="tabpanel" id="panel-build" aria-labelledby="tab-build" hidden={tab !== 'build'} className="min-h-0 flex-1 overflow-hidden">
              {meP && !meP.bankrupt ? (
                <BuildPanel
                  game={game}
                  me={me}
                  busy={busy}
                  act={act}
                  manageLabel={game.rules.mortgagesAllowed ? 'Sell or mortgage' : 'Sell buildings'}
                  onManage={myTurn ? () => setManage(true) : null}
                />
              ) : (
                <p className="p-4 text-sm text-ink-soft">You are out of the game.</p>
              )}
            </div>
            <div role="tabpanel" id="panel-space" aria-labelledby="tab-space" hidden={tab !== 'space'} className="min-h-0 flex-1 overflow-hidden">
              <SpaceCard game={game} index={shown} ownerName={(id) => name(id)} onDeed={() => setDeed(shown)} />
            </div>
            <div role="tabpanel" id="panel-log" aria-labelledby="tab-log" hidden={tab !== 'log'} className="flex min-h-0 flex-1 flex-col overflow-hidden">
              <GameLog client={client} name={name} />
            </div>
          </div>
        </aside>
      </div>

      {deed !== null && (
        <DeedCard
          index={deed}
          property={game.properties[deed]}
          ownerName={(() => {
            const owner = game.properties[deed]?.owner;
            return owner ? name(owner) : null;
          })()}
          onClose={() => setDeed(null)}
        />
      )}
      {manage && <ManageCities game={game} me={me} busy={busy} act={act} error={error} onClose={() => setManage(false)} />}
    </div>
  );
}

/** "1:05:09" or "54:12". */
function clock(totalSeconds: number): string {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const sec = totalSeconds % 60;
  const mm = String(m).padStart(h > 0 ? 2 : 1, '0');
  return `${h > 0 ? `${h}:` : ''}${mm}:${String(sec).padStart(2, '0')}`;
}

/** 10 seconds to roll, then 40 seconds to play. */
function TimerBar({ seconds, stage }: { seconds: number | null; stage: 'roll' | 'play' | null }) {
  if (!stage) return null;
  const total = stage === 'roll' ? ROLL_SECONDS : PLAY_SECONDS;
  const left = seconds ?? total;
  const pct = Math.max(0, Math.min(100, (left / total) * 100));
  return (
    <div className="mt-2.5 flex items-center gap-2">
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/15">
        <div className="h-full rounded-full bg-[#FFC60A] transition-[width] duration-300" style={{ width: `${pct}%` }} />
      </div>
      <p className={`num text-[11px] ${left <= 5 ? 'font-semibold text-[#FF9B9E]' : 'text-white/60'}`} title={`${ROLL_SECONDS} s to roll, then ${PLAY_SECONDS} s to play`}>
        {stage === 'roll' ? `Roll in ${left}s` : `${left}s left`}
      </p>
    </div>
  );
}

function TurnActions({
  game,
  me,
  busy,
  act,
  ownerName,
}: {
  game: GameView;
  me: GamePlayer;
  busy: boolean;
  act: (a: GameAction) => Promise<void>;
  ownerName: (id: string) => string;
}) {
  const here = spaceAt(me.position);
  const darkQuiet = 'border-white/20 bg-transparent text-white hover:border-white/50';
  const buyable = game.phase === 'buy' && isOwnable(here) ? here : null;

  return (
    <div className="mt-3 space-y-2">
      {game.phase === 'roll' && me.inPause && (
        <>
          <p className="text-sm text-white/80">You are in PAUSE. Roll doubles to get out, pay {rs(PAUSE_FINE)}, or use a pass. {3 - me.pauseTurns} tries left.</p>
          <Button className={`w-full ${darkQuiet}`} disabled={busy || me.cash < PAUSE_FINE} onClick={() => void act({ type: 'pay_fine' })}>
            Pay {rs(PAUSE_FINE)}
          </Button>
          {me.pausePasses.length > 0 && (
            <Button className={`w-full ${darkQuiet}`} disabled={busy} onClick={() => void act({ type: 'use_pass' })}>
              Use pass
            </Button>
          )}
        </>
      )}
      {game.phase === 'roll' && (
        <Button variant="primary" className="w-full" disabled={busy} onClick={() => void act({ type: 'roll' })}>
          {game.doubles > 0 ? 'Roll again' : 'Roll the dice'}
        </Button>
      )}
      {game.phase === 'draw' && game.drawFrom && (
        <>
          <p className="text-sm text-white/80">You landed on {DECK_NAMES[game.drawFrom]}. Click the glowing stack on the board, or draw here.</p>
          <Button variant="primary" className="w-full" disabled={busy} onClick={() => void act({ type: 'draw_card' })}>
            Draw a {DECK_NAMES[game.drawFrom]} card
          </Button>
        </>
      )}
      {game.phase === 'rent' && game.rentDue && (
        <>
          <p className="text-sm text-white/80">
            {spaceAt(game.rentDue.space).name} belongs to {ownerName(game.rentDue.to)}. Rent due:{' '}
            <span className="num font-semibold text-white">{rs(game.rentDue.amount)}</span>
            {me.cash < game.rentDue.amount && ' (more than you have: you will need to raise the rest)'}.
          </p>
          <Button variant="primary" className="w-full" disabled={busy} onClick={() => void act({ type: 'pay_rent' })}>
            Pay rent · {rs(game.rentDue.amount)}
          </Button>
        </>
      )}
      {game.phase === 'debt' && game.debt && (
        <>
          <p className="text-sm text-white/80">
            You owe <span className="num font-semibold text-white">{rs(game.debt.amount)}</span> ({game.debt.reason}). Raise{' '}
            <span className="num font-semibold text-white">{rs(game.debt.amount - me.cash)}</span> more with Build (sell) or Mortgage. It is paid as soon as you have it.
          </p>
          <Button className="w-full border-[#FF9B9E]/40 bg-transparent text-[#FF9B9E]" disabled={busy} onClick={() => void act({ type: 'bankrupt' })}>
            Go bankrupt
          </Button>
        </>
      )}
      {/* Only the buttons that apply right now. */}
      {buyable && (
        <>
          <Button variant="primary" className="w-full" disabled={busy || me.cash < buyable.price} onClick={() => void act({ type: 'buy' })}>
            Buy {buyable.name} · {rs(buyable.price)}
          </Button>
          <Button className={`w-full ${darkQuiet}`} disabled={busy} onClick={() => void act({ type: 'decline' })}>
            Don't buy
          </Button>
        </>
      )}
      {game.phase === 'end' && (
        <Button className={`w-full ${darkQuiet}`} disabled={busy} onClick={() => void act({ type: 'end_turn' })}>
          End turn
        </Button>
      )}
    </div>
  );
}

function SpaceCard({ game, index, ownerName, onDeed }: { game: GameView; index: number; ownerName: (id: string) => string; onDeed: () => void }) {
  const space = spaceAt(index);
  const st = game.properties[index];
  let kind = 'SPACE';
  let accent = '#DDE1E8';
  if (space.kind === 'city') {
    kind = `CITY · ${GROUPS[space.group].name.toUpperCase()}`;
    accent = GROUPS[space.group].color;
  } else if (space.kind === 'metro') kind = 'METRO LINE';
  else if (space.kind === 'utility') kind = 'UTILITY';
  else if (space.kind === 'luck' || space.kind === 'fund') kind = 'CARD';
  else kind = 'CORNER';

  const rows: [string, string][] = [];
  if (isOwnable(space)) {
    rows.push(['Price', rs(space.price)]);
    if (space.kind === 'utility') rows.push(['Rent', st?.owner ? `${rentFor(game, index, 1)} × dice` : '4 × or 10 × dice']);
    else if (st?.owner) rows.push(['Rent', rs(rentFor(game, index, 0))]);
    else rows.push(['Rent', space.kind === 'city' ? rs(space.rent[0]) : rs(250)]);
    if (space.kind === 'city' && st && st.houses > 0) rows.push(['Buildings', st.houses === 5 ? 'Hotel' : `${st.houses} house${st.houses > 1 ? 's' : ''}`]);
    rows.push(['Status', st?.owner ? `${ownerName(st.owner)}${st.mortgaged ? ' · mortgaged' : ''}` : 'Available']);
  }

  return (
    <section aria-label="Space" className="overflow-hidden">
      <div className="h-1.5" style={{ background: accent }} />
      <div className="px-4 py-3">
        <p className="text-[11px] font-semibold tracking-wider text-ink-soft">{kind}</p>
        <h2 className="font-display text-xl font-bold">{space.name}</h2>
        {rows.length > 0 && (
          <dl className="mt-2 divide-y divide-line text-sm">
            {rows.map(([k, v]) => (
              <div key={k} className="flex justify-between py-1.5">
                <dt className="text-ink-soft">{k}</dt>
                <dd className={`num font-semibold ${v === 'Available' ? 'text-[#14866D]' : ''}`}>{v}</dd>
              </div>
            ))}
          </dl>
        )}
        <button type="button" onClick={onDeed} className="mt-2 text-xs font-semibold text-violet hover:underline">
          {isOwnable(space) ? 'View title deed' : 'About this space'}
        </button>
      </div>
    </section>
  );
}

function MyCities({ game, me, title, onPick }: { game: GameView; me: string; title: string; onPick: (i: number) => void }) {
  const mine = OWNABLE_INDEXES.filter((i) => game.properties[i]?.owner === me);
  return (
    <section aria-label={title} className="min-h-0 overflow-hidden rounded-xl border border-line bg-surface p-3 lg:flex-1">
      <h2 className="text-[11px] font-semibold tracking-wider text-ink-soft">{title.toUpperCase()}</h2>
      {mine.length === 0 ? (
        <p className="mt-2 text-xs text-ink-soft">None yet. Land on a city, Metro line or utility to buy it.</p>
      ) : (
        <ul className="mt-2 flex flex-wrap gap-1">
          {mine.map((i) => {
            const space = spaceAt(i);
            const st = game.properties[i];
            const color = space.kind === 'city' ? GROUPS[space.group].color : '#9AA1AD';
            const extra = st?.mortgaged ? 'mortgaged' : st?.houses === 5 ? 'hotel' : st && st.houses > 0 ? `${st.houses}h` : '';
            return (
              <li key={i}>
                <button
                  type="button"
                  onClick={() => onPick(i)}
                  className="flex items-center gap-1 rounded-md border border-line px-1.5 py-0.5 text-[11px] font-medium hover:border-ink/40"
                >
                  <span aria-hidden className="size-2 rounded-sm" style={{ background: color }} />
                  {space.name}
                  {extra && <span className="text-ink-soft">{extra}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function ManageCities({ game, me, busy, act, error, onClose }: { game: GameView; me: string; busy: boolean; act: (a: GameAction) => Promise<void>; error: string | null; onClose: () => void }) {
  const mine = OWNABLE_INDEXES.filter((i) => game.properties[i]?.owner === me);
  const small = 'h-8 px-3 text-xs';
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="manage-h" className="fixed inset-0 z-30 flex items-center justify-center bg-ink/40 p-4" onClick={onClose}>
      <div className="max-h-[80vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-surface p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <h2 id="manage-h" className="font-display text-xl font-bold">
          Your cities
        </h2>
        <p className="mt-1 text-sm text-ink-soft">Build on a full colour group, sell buildings back at half price, or mortgage for cash.</p>
        {mine.length === 0 ? (
          <p className="mt-4 text-sm text-ink-soft">You don't own anything yet.</p>
        ) : (
          <ul className="mt-4 space-y-2">
            {mine.map((i) => {
              const space = spaceAt(i);
              const st = game.properties[i];
              if (!st || !isOwnable(space)) return null;
              const color = space.kind === 'city' ? GROUPS[space.group].color : '#9AA1AD';
              return (
                <li key={i} className="flex items-center gap-3 rounded-xl border border-line px-3 py-2">
                  <span aria-hidden className="h-7 w-1.5 rounded-full" style={{ background: color }} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{space.name}</p>
                    <p className="text-xs text-ink-soft">
                      {st.mortgaged ? 'Mortgaged' : st.houses === 5 ? 'Hotel' : st.houses > 0 ? `${st.houses} house${st.houses > 1 ? 's' : ''}` : 'No buildings'}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-1">
                    {space.kind === 'city' && !st.mortgaged && st.houses < 5 && (
                      <Button className={small} disabled={busy} onClick={() => void act({ type: 'build', space: i })} title={`Costs ${rs(st.houses === 4 ? space.hotelCost : space.houseCost)}`}>
                        Build
                      </Button>
                    )}
                    {space.kind === 'city' && st.houses > 0 && (
                      <Button className={small} disabled={busy} onClick={() => void act({ type: 'sell_building', space: i })}>
                        Sell
                      </Button>
                    )}
                    {game.rules.mortgagesAllowed &&
                      (st.mortgaged ? (
                        <Button className={small} disabled={busy} onClick={() => void act({ type: 'unmortgage', space: i })} title={`Costs ${rs(Math.round(space.mortgage * 1.1))}`}>
                          Unmortgage
                        </Button>
                      ) : (
                        st.houses === 0 && (
                          <Button className={small} disabled={busy} onClick={() => void act({ type: 'mortgage', space: i })} title={`Get ${rs(space.mortgage)}`}>
                            Mortgage
                          </Button>
                        )
                      ))}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {error && (
          <p role="alert" className="mt-3 text-sm text-danger">
            {error}
          </p>
        )}
        <Button className="mt-4 w-full" onClick={onClose}>
          Done
        </Button>
      </div>
    </div>
  );
}

/** The latest lines that fit, newest at the bottom; older lines slide out of view (no scrollbar). */
function GameLog({ client, name }: { client: GameClient; name: (id: string) => string }) {
  return (
    <section aria-labelledby="log-h" className="flex min-h-0 flex-1 flex-col p-3">
      <h2 id="log-h" className="sr-only">
        GAME LOG
      </h2>
      <ol aria-live="polite" className="flex min-h-0 flex-1 flex-col justify-end space-y-1.5 overflow-hidden text-[13px] leading-snug">
        {client.log.length === 0 && <li className="text-ink-soft">The game has started.</li>}
        {client.log
          .filter((e) => e.event.type !== 'moved')
          .slice(-40)
          .map((e) => (
            <li key={e.id} className={`flex gap-2 ${e.event.type === 'turn' ? 'font-semibold' : 'text-ink-soft'}`}>
              <span aria-hidden className={`mt-1.5 size-1.5 shrink-0 rounded-full ${e.event.type === 'turn' ? 'bg-violet' : 'bg-line'}`} />
              {describe(e.event, name)}
            </li>
          ))}
      </ol>
    </section>
  );
}

function CardPopup({ cardId, who, onClose }: { cardId: string; who: string; onClose: () => void }) {
  const card = cardById(cardId);
  const luck = card.deck === 'luck';
  return (
    <div role="status" className="absolute inset-x-0 top-6 mx-auto w-[min(380px,calc(100%-24px))] rounded-2xl px-6 py-5 text-center shadow-xl" style={{ background: luck ? '#FF9F1C' : '#14161A', color: luck ? '#14161A' : '#FFFFFF' }}>
      <p className="text-sm font-semibold opacity-80">
        {who} drew {DECK_NAMES[card.deck]}
      </p>
      <p className="font-display mt-2 text-lg leading-snug font-bold">{card.text}</p>
      <button type="button" onClick={onClose} className="mt-3 rounded-md px-3 py-1 text-sm font-medium underline underline-offset-4">
        Close
      </button>
    </div>
  );
}
