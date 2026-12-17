import { useMemo, useState } from 'react';
import { DEFAULT_RULES, DEFAULT_SETTINGS, OWNABLE_INDEXES, type GameAction, type GameView, type PropertyState, type RoomView } from '@dnd/shared';
import { GameScreen } from './GameScreen';
import type { GameClient, LoggedEvent } from './useGame';

const MIRA = 'mira';
const ARJUN = 'arjun';

function startGame(rent: number): GameView {
  const properties: Record<number, PropertyState> = {};
  for (const i of OWNABLE_INDEXES) properties[i] = { owner: null, houses: 0, mortgaged: false };
  properties[6] = { owner: ARJUN, houses: 1, mortgaged: false };
  return {
    players: [
      { id: MIRA, seat: 0, pawn: 'Classic', cash: 11_900, position: 6, inPause: false, pauseTurns: 0, pausePasses: [], bankrupt: false },
      { id: ARJUN, seat: 1, pawn: 'Gem', cash: 13_500, position: 14, inPause: false, pauseTurns: 0, pausePasses: [], bankrupt: false },
    ],
    properties,
    current: MIRA,
    phase: 'rent',
    doubles: 0,
    dice: [2, 4],
    debt: null,
    rentDue: { amount: rent, to: ARJUN, space: 6 },
    pendingMove: null,
    housesLeft: 31,
    hotelsLeft: 12,
    turn: 7,
    lastCard: null,
    winner: null,
    rules: DEFAULT_RULES,
  };
}

/**
 * Development only (/dev/rent): the real game screen with rent due on Agra,
 * so Pay rent and the money animation can be tried without a live game.
 * ?rent=600 sets the amount.
 */
export function RentPreview() {
  const rent = Number(new URLSearchParams(location.search).get('rent')) || 600;
  const [game, setGame] = useState<GameView>(() => startGame(rent));
  const [latest, setLatest] = useState<LoggedEvent[]>([]);
  const [nextId, setNextId] = useState(1);

  const room: RoomView = useMemo(
    () => ({
      roomId: 'preview',
      code: 'RENTPV',
      status: 'playing',
      hostId: MIRA,
      maxPlayers: 2,
      startedAt: null,
      players: [
        { playerId: MIRA, seat: 0, pawn: 'Classic', username: 'mira', connected: true, bankrupt: false },
        { playerId: ARJUN, seat: 1, pawn: 'Gem', username: 'arjun', connected: true, bankrupt: false },
      ],
      game,
      settings: { ...DEFAULT_SETTINGS, name: 'Rent preview', turnTimerSec: 0 },
      turnDeadline: null,
    }),
    [game],
  );

  const act = (action: GameAction) => {
    if (action.type === 'pay_rent' && game.rentDue) {
      const due = game.rentDue;
      setGame((g) => ({
        ...g,
        phase: 'end',
        rentDue: null,
        players: g.players.map((p) => (p.id === MIRA ? { ...p, cash: p.cash - due.amount } : p.id === ARJUN ? { ...p, cash: p.cash + due.amount } : p)),
      }));
      setLatest([{ id: nextId, event: { type: 'paid', from: MIRA, to: ARJUN, amount: due.amount, reason: 'Rent for Agra' } }]);
      setNextId((n) => n + 1);
    }
    if (action.type === 'end_turn') {
      // Straight back to another rent payment, to watch it again.
      setGame((g) => ({ ...startGame(rent), players: g.players }));
    }
    return Promise.resolve({ ok: true as const, data: null });
  };

  const client: GameClient = {
    connection: 'online',
    ready: true,
    room,
    log: latest,
    latest,
    gameOver: null,
    createRoom: () => Promise.resolve({ ok: false, error: 'Preview' }),
    joinRoom: () => Promise.resolve({ ok: false, error: 'Preview' }),
    leaveRoom: () => Promise.resolve({ ok: true, data: null }),
    startGame: () => Promise.resolve({ ok: false, error: 'Preview' }),
    resign: () => Promise.resolve({ ok: true, data: null }),
    act,
    clearGameOver: () => undefined,
  };

  return <GameScreen room={room} game={game} me={MIRA} client={client} />;
}
