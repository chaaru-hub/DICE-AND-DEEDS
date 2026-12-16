import { useEffect, useMemo, useRef, useState } from 'react';
import {
  DECK_NAMES,
  GROUPS,
  OWNABLE_INDEXES,
  PAUSE_FINE,
  cardById,
  formatRupees,
  isOwnable,
  seatColor,
  spaceAt,
  type Ack,
  type GameAction,
  type GameView,
  type RoomView,
} from '@dnd/shared';
import { Button } from '../components/ui';
import { Board3D } from './Board3D';
import { DeedCard } from './DeedCard';
import { describe } from './describe';
import type { GameClient } from './useGame';

interface Props {
  room: RoomView;
  game: GameView;
  me: string;
  client: GameClient;
}

const rs = formatRupees;

export function GameScreen({ room, game, me, client }: Props) {
  const [deed, setDeed] = useState<number | null>(null);
  const [view, setView] = useState<'angled' | 'top'>('angled');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [card, setCard] = useState<{ id: number; cardId: string; playerId: string } | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);

  const names = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of room.players) map.set(p.playerId, p.username ?? `Player ${p.seat + 1}`);
    return map;
  }, [room.players]);
  const name = (id: string) => (id === me ? 'You' : (names.get(id) ?? 'A player'));
  const plainName = (id: string) => names.get(id) ?? 'A player';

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

  const myTurn = game.current === me && game.phase !== 'over';
  const meP = game.players.find((p) => p.id === me);
  const currentP = game.players.find((p) => p.id === game.current);
  const position = meP ? spaceAt(meP.position) : null;

  return (
    <div className="flex h-[calc(100vh-3.5rem)] flex-col lg:flex-row">
      <div className="relative min-h-[50vh] flex-1 bg-gradient-to-b from-[#F3F5F9] to-[#DCE1EA]">
        <Board3D game={game} latest={client.latest} view={view} onSpaceClick={setDeed} />
        <div className="absolute top-3 left-3 flex gap-2">
          <Button onClick={() => setView(view === 'top' ? 'angled' : 'top')}>{view === 'top' ? 'Angled view' : 'Top view'}</Button>
        </div>
        {card && <CardPopup cardId={card.cardId} who={name(card.playerId)} onClose={() => setCard(null)} />}
      </div>

      <aside className="flex w-full flex-col gap-4 overflow-y-auto border-l border-line bg-surface p-4 lg:w-[380px]">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs text-ink-soft">Room</p>
            <p className="font-semibold tracking-[0.12em]">{room.code}</p>
          </div>
          <p className="text-xs text-ink-soft">Turn {game.turn}</p>
          {confirmLeave ? (
            <div className="flex gap-1">
              <Button onClick={() => void client.leaveRoom()} className="border-danger/40 text-danger">Leave and go bankrupt</Button>
              <Button onClick={() => setConfirmLeave(false)}>Stay</Button>
            </div>
          ) : (
            <Button onClick={() => setConfirmLeave(true)}>Leave game</Button>
          )}
        </div>

        {/* Turn */}
        <section aria-labelledby="turn-h" className="rounded-xl border border-line p-4" style={{ borderTopColor: currentP ? seatColor(currentP.seat) : undefined, borderTopWidth: 4 }}>
          <h2 id="turn-h" className="font-semibold">{myTurn ? 'Your turn' : `${plainName(game.current)}'s turn`}</h2>
          {game.dice && (
            <p className="mt-1 text-sm text-ink-soft">
              Last roll: <span className="num font-semibold text-ink">{game.dice[0]} + {game.dice[1]} = {game.dice[0] + game.dice[1]}</span>
            </p>
          )}
          {myTurn && meP && position ? (
            <TurnActions game={game} me={me} busy={busy} act={act} positionName={position.name} />
          ) : (
            <p className="mt-2 text-sm text-ink-soft">Waiting for {plainName(game.current)}.</p>
          )}
          {error && (
            <p role="alert" className="mt-2 text-sm text-danger">
              {error}
            </p>
          )}
        </section>

        {/* Players */}
        <section aria-labelledby="players-h">
          <h2 id="players-h" className="mb-2 text-sm font-semibold">Players</h2>
          <ul className="space-y-1.5">
            {game.players.map((p) => {
              const rp = room.players.find((x) => x.playerId === p.id);
              return (
                <li key={p.id} className={`flex items-center gap-3 rounded-lg px-3 py-2 ${p.id === game.current ? 'bg-paper' : ''} ${p.bankrupt ? 'opacity-50' : ''}`}>
                  <span aria-hidden className="size-3 shrink-0 rounded-full" style={{ background: seatColor(p.seat) }} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">
                      {plainName(p.id)}
                      {p.id === me && <span className="ml-1 text-xs text-ink-soft">(you)</span>}
                    </p>
                    <p className="truncate text-xs text-ink-soft">
                      {p.bankrupt ? 'Out of the game' : `${spaceAt(p.position).name}${p.inPause ? ' · in PAUSE' : ''}${rp && !rp.connected ? ' · offline' : ''}`}
                    </p>
                  </div>
                  <span className="num text-sm font-semibold">{p.bankrupt ? '' : rs(p.cash)}</span>
                </li>
              );
            })}
          </ul>
        </section>

        {/* My properties */}
        <MyProperties game={game} me={me} busy={busy} act={act} onOpen={setDeed} />

        {/* Log */}
        <GameLog client={client} name={name} />
      </aside>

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
    </div>
  );
}

function TurnActions({ game, me, busy, act, positionName }: { game: GameView; me: string; busy: boolean; act: (a: GameAction) => Promise<void>; positionName: string }) {
  const p = game.players.find((x) => x.id === me);
  if (!p) return null;
  const here = spaceAt(p.position);

  if (game.phase === 'roll') {
    return (
      <div className="mt-3 space-y-2">
        {p.inPause && (
          <p className="text-sm">
            You are in PAUSE. Roll doubles to get out, pay {rs(PAUSE_FINE)}, or use a pass. ({3 - p.pauseTurns} tries left)
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" disabled={busy} onClick={() => void act({ type: 'roll' })}>
            {game.doubles > 0 ? 'Roll again' : 'Roll dice'}
          </Button>
          {p.inPause && (
            <Button disabled={busy || p.cash < PAUSE_FINE} onClick={() => void act({ type: 'pay_fine' })}>
              Pay {rs(PAUSE_FINE)}
            </Button>
          )}
          {p.inPause && p.pausePasses.length > 0 && (
            <Button disabled={busy} onClick={() => void act({ type: 'use_pass' })}>
              Use pass
            </Button>
          )}
        </div>
      </div>
    );
  }
  if (game.phase === 'buy' && isOwnable(here)) {
    return (
      <div className="mt-3 space-y-2">
        <p className="text-sm">
          {positionName} is for sale for <span className="num font-semibold">{rs(here.price)}</span>.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" disabled={busy || p.cash < here.price} onClick={() => void act({ type: 'buy' })}>
            Buy for {rs(here.price)}
          </Button>
          <Button disabled={busy} onClick={() => void act({ type: 'decline' })}>
            Don't buy
          </Button>
        </div>
        {p.cash < here.price && <p className="text-xs text-ink-soft">Not enough cash. Mortgage or sell below, or don't buy.</p>}
      </div>
    );
  }
  if (game.phase === 'debt' && game.debt) {
    const short = game.debt.amount - p.cash;
    return (
      <div className="mt-3 space-y-2">
        <p className="text-sm">
          You owe <span className="num font-semibold">{rs(game.debt.amount)}</span> ({game.debt.reason}). Raise{' '}
          <span className="num font-semibold">{rs(short)}</span> more by selling buildings or mortgaging below. It is paid as soon as you have it.
        </p>
        <Button disabled={busy} onClick={() => void act({ type: 'bankrupt' })} className="border-danger/40 text-danger">
          Go bankrupt
        </Button>
      </div>
    );
  }
  if (game.phase === 'end') {
    return (
      <div className="mt-3 space-y-2">
        <p className="text-sm text-ink-soft">Build or mortgage below if you like, then end your turn.</p>
        <Button variant="primary" disabled={busy} onClick={() => void act({ type: 'end_turn' })}>
          End turn
        </Button>
      </div>
    );
  }
  return null;
}

function MyProperties({ game, me, busy, act, onOpen }: { game: GameView; me: string; busy: boolean; act: (a: GameAction) => Promise<void>; onOpen: (i: number) => void }) {
  const mine = OWNABLE_INDEXES.filter((i) => game.properties[i]?.owner === me);
  const myTurn = game.current === me;
  return (
    <section aria-labelledby="mine-h">
      <h2 id="mine-h" className="mb-2 text-sm font-semibold">Your properties</h2>
      {mine.length === 0 ? (
        <p className="text-sm text-ink-soft">None yet. Land on a city, Metro line or utility to buy it.</p>
      ) : (
        <ul className="space-y-1">
          {mine.map((i) => {
            const space = spaceAt(i);
            const st = game.properties[i];
            if (!st || !isOwnable(space)) return null;
            const color = space.kind === 'city' ? GROUPS[space.group].color : '#9AA1AD';
            const small = 'h-7 px-2 text-xs';
            return (
              <li key={i} className="flex items-center gap-2 rounded-lg border border-line px-2 py-1.5">
                <span aria-hidden className="h-6 w-1.5 shrink-0 rounded-full" style={{ background: color }} />
                <button type="button" onClick={() => onOpen(i)} className="min-w-0 flex-1 truncate text-left text-sm font-medium hover:underline">
                  {space.name}
                  {st.houses === 5 ? ' · hotel' : st.houses > 0 ? ` · ${st.houses}h` : ''}
                  {st.mortgaged && <span className="ml-1 text-xs font-normal text-ink-soft">(mortgaged)</span>}
                </button>
                {myTurn && (
                  <div className="flex shrink-0 gap-1">
                    {space.kind === 'city' && !st.mortgaged && st.houses < 5 && (
                      <Button className={small} disabled={busy} onClick={() => void act({ type: 'build', space: i })} title={`Build for ${rs(st.houses === 4 ? space.hotelCost : space.houseCost)}`}>
                        Build
                      </Button>
                    )}
                    {space.kind === 'city' && st.houses > 0 && (
                      <Button className={small} disabled={busy} onClick={() => void act({ type: 'sell_building', space: i })}>
                        Sell
                      </Button>
                    )}
                    {st.mortgaged ? (
                      <Button className={small} disabled={busy} onClick={() => void act({ type: 'unmortgage', space: i })} title={`Costs ${rs(Math.round(space.mortgage * 1.1))}`}>
                        Unmortgage
                      </Button>
                    ) : (
                      st.houses === 0 && (
                        <Button className={small} disabled={busy} onClick={() => void act({ type: 'mortgage', space: i })} title={`Get ${rs(space.mortgage)}`}>
                          Mortgage
                        </Button>
                      )
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function GameLog({ client, name }: { client: GameClient; name: (id: string) => string }) {
  const ref = useRef<HTMLOListElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [client.log]);
  return (
    <section aria-labelledby="log-h" className="flex min-h-40 flex-1 flex-col">
      <h2 id="log-h" className="mb-2 text-sm font-semibold">What happened</h2>
      <ol ref={ref} aria-live="polite" className="max-h-72 flex-1 space-y-1 overflow-y-auto text-sm text-ink-soft">
        {client.log.length === 0 && <li>The game has started.</li>}
        {client.log
          .filter((e) => e.event.type !== 'moved')
          .map((e) => (
            <li key={e.id} className={e.event.type === 'turn' ? 'pt-1 font-medium text-ink' : ''}>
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
    <div role="status" className="absolute inset-x-0 top-14 mx-auto w-[min(380px,calc(100%-24px))] rounded-2xl px-6 py-5 text-center shadow-xl" style={{ background: luck ? '#FF9F1C' : '#14161A', color: luck ? '#14161A' : '#FFFFFF' }}>
      <p className="text-sm font-semibold opacity-80">{who} drew {DECK_NAMES[card.deck]}</p>
      <p className="mt-2 text-lg leading-snug font-semibold">{card.text}</p>
      <button type="button" onClick={onClose} className="mt-3 rounded-md px-3 py-1 text-sm font-medium underline underline-offset-4">
        Close
      </button>
    </div>
  );
}
