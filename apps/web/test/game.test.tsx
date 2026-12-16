import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { OWNABLE_INDEXES, type GameAction, type GameEvent, type GameView, type PropertyState, type RoomView } from '@dnd/shared';
import { describe as describeEvent } from '../src/game/describe';
import type { GameClient, LoggedEvent } from '../src/game/useGame';

vi.mock('../src/lib/supabase', () => ({ configError: null, supabase: {}, gameServerUrl: '' }));
// No WebGL in the test browser: the board is replaced by a stub.
vi.mock('../src/game/Board3D', () => ({ Board3D: () => <div data-testid="board" /> }));
const { GameScreen } = await import('../src/game/GameScreen');

const ME = 'me';
const BOB = 'bob';

function game(over: Partial<GameView> = {}): GameView {
  const properties: Record<number, PropertyState> = {};
  for (const i of OWNABLE_INDEXES) properties[i] = { owner: null, houses: 0, mortgaged: false };
  return {
    players: [
      { id: ME, seat: 0, pawn: 'Classic', cash: 15000, position: 0, inPause: false, pauseTurns: 0, pausePasses: [], bankrupt: false },
      { id: BOB, seat: 1, pawn: 'Gem', cash: 15000, position: 0, inPause: false, pauseTurns: 0, pausePasses: [], bankrupt: false },
    ],
    properties,
    current: ME,
    phase: 'roll',
    doubles: 0,
    dice: null,
    debt: null,
    pendingMove: null,
    housesLeft: 32,
    hotelsLeft: 12,
    turn: 1,
    lastCard: null,
    winner: null,
    ...over,
  };
}

function room(g: GameView): RoomView {
  return {
    roomId: 'r1',
    code: 'ABCDEF',
    status: 'playing',
    hostId: ME,
    maxPlayers: 4,
    startedAt: null,
    players: [
      { playerId: ME, seat: 0, pawn: 'Classic', username: 'CHAARU_08', connected: true, bankrupt: false },
      { playerId: BOB, seat: 1, pawn: 'Gem', username: 'bob', connected: false, bankrupt: false },
    ],
    game: g,
  };
}

function client(log: GameEvent[] = []): GameClient & { actions: GameAction[] } {
  const actions: GameAction[] = [];
  const logged: LoggedEvent[] = log.map((event, i) => ({ id: i + 1, event }));
  return {
    actions,
    connection: 'online',
    ready: true,
    room: null,
    log: logged,
    latest: logged,
    gameOver: null,
    createRoom: () => Promise.resolve({ ok: false, error: 'x' }),
    joinRoom: () => Promise.resolve({ ok: false, error: 'x' }),
    leaveRoom: () => Promise.resolve({ ok: true, data: null }),
    startGame: () => Promise.resolve({ ok: false, error: 'x' }),
    resign: () => Promise.resolve({ ok: true, data: null }),
    act: (a) => {
      actions.push(a);
      return a.type === 'buy' ? Promise.resolve({ ok: false, error: 'You do not have enough cash.' }) : Promise.resolve({ ok: true, data: null });
    },
    clearGameOver: () => undefined,
  };
}

function show(g: GameView, c = client()) {
  render(<GameScreen room={room(g)} game={g} me={ME} client={c} />);
  return c;
}

describe('game screen', () => {
  it('my turn: roll the dice', async () => {
    const c = show(game());
    expect(screen.getByRole('heading', { name: 'Your turn' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Roll dice' }));
    expect(c.actions).toEqual([{ type: 'roll' }]);
  });

  it("someone else's turn: no actions, and it says who", () => {
    show(game({ current: BOB }));
    expect(screen.getByRole('heading', { name: "bob's turn" })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Roll dice' })).toBeNull();
  });

  it('offers to buy where I landed, and shows the server refusal', async () => {
    const g = game({ phase: 'buy', dice: [2, 4] });
    const p = g.players[0];
    if (p) p.position = 6;
    const c = show(g);
    expect(screen.getByText(/Agra is for sale/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Buy for ₹1,000' }));
    expect(c.actions).toEqual([{ type: 'buy' }]);
    expect(await screen.findByRole('alert')).toHaveTextContent('You do not have enough cash.');
    await userEvent.click(screen.getByRole('button', { name: "Don't buy" }));
    expect(c.actions.at(-1)).toEqual({ type: 'decline' });
  });

  it('in PAUSE: roll, pay the fine or use a pass', () => {
    const g = game();
    const p = g.players[0];
    if (p) {
      p.inPause = true;
      p.pausePasses = ['luck-12'];
      p.position = 10;
    }
    show(g);
    expect(screen.getByText(/You are in PAUSE/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pay ₹500' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Use pass' })).toBeInTheDocument();
  });

  it('in debt: says how much to raise and offers bankruptcy', () => {
    const g = game({ phase: 'debt', debt: { amount: 2500, to: BOB, reason: 'Rent for Surat' } });
    const p = g.players[0];
    if (p) p.cash = 1000;
    show(g);
    expect(screen.getByText(/You owe/)).toHaveTextContent('₹2,500');
    expect(screen.getByText(/You owe/)).toHaveTextContent('₹1,500');
    expect(screen.getByRole('button', { name: 'Go bankrupt' })).toBeInTheDocument();
  });

  it('lists my properties with build, sell and mortgage', async () => {
    const g = game({ phase: 'end' });
    g.properties[1] = { owner: ME, houses: 2, mortgaged: false };
    g.properties[3] = { owner: ME, houses: 0, mortgaged: true };
    const c = show(g);
    const list = screen.getByRole('region', { name: 'Your properties' });
    const surat = within(list).getByText(/Surat/).closest('li') as HTMLElement;
    await userEvent.click(within(surat).getByRole('button', { name: 'Build' }));
    await userEvent.click(within(surat).getByRole('button', { name: 'Sell' }));
    const vadodara = within(list).getByText(/Vadodara/).closest('li') as HTMLElement;
    await userEvent.click(within(vadodara).getByRole('button', { name: 'Unmortgage' }));
    expect(c.actions).toEqual([
      { type: 'build', space: 1 },
      { type: 'sell_building', space: 1 },
      { type: 'unmortgage', space: 3 },
    ]);
    await userEvent.click(screen.getByRole('button', { name: 'End turn' }));
    expect(c.actions.at(-1)).toEqual({ type: 'end_turn' });
  });

  it('opens a deed from my property list', async () => {
    const g = game();
    g.properties[39] = { owner: ME, houses: 0, mortgaged: false };
    show(g);
    await userEvent.click(screen.getByRole('button', { name: 'Mumbai' }));
    const deed = screen.getByRole('dialog');
    expect(within(deed).getByText('With hotel')).toBeInTheDocument();
    expect(within(deed).getByText('₹16,250')).toBeInTheDocument();
    expect(within(deed).getByText('Owned by You')).toBeInTheDocument();
  });

  it('shows players with cash, offline status, and a drawn card', () => {
    show(game(), client([{ type: 'card', playerId: BOB, cardId: 'fund-3' }]));
    const players = screen.getByRole('region', { name: 'Players' });
    expect(within(players).getByText(/offline/)).toBeInTheDocument();
    expect(within(players).getAllByText('₹15,000')).toHaveLength(2);
    expect(screen.getByText('bob drew City Fund')).toBeInTheDocument();
    expect(screen.getAllByText('Diwali bonus. Collect ₹1,000.').length).toBeGreaterThan(0);
  });
});

describe('game log text', () => {
  const name = (id: string) => (id === ME ? 'You' : id);
  it.each<[GameEvent, string]>([
    [{ type: 'rolled', playerId: BOB, dice: [3, 3] }, 'bob rolled 3 + 3 (doubles)'],
    [{ type: 'bought', playerId: ME, space: 39, price: 4000 }, 'You bought Mumbai for ₹4,000'],
    [{ type: 'paid', from: ME, to: BOB, amount: 130, reason: 'Rent for Mumbai' }, 'You paid bob ₹130: Rent for Mumbai'],
    [{ type: 'built', playerId: BOB, space: 1, houses: 5 }, 'bob built a hotel on Surat'],
    [{ type: 'left_pause', playerId: BOB, how: 'fine' }, 'bob paid the fine and left PAUSE'],
    [{ type: 'bankrupt', playerId: BOB, creditor: ME }, 'bob went bankrupt; everything goes to You'],
    [{ type: 'game_over', winner: ME }, 'You win the game'],
    [{ type: 'turn', playerId: ME }, 'Your turn'],
    [{ type: 'turn', playerId: BOB }, "bob's turn"],
  ])('%j', (event, text) => {
    expect(describeEvent(event, name)).toBe(text);
  });
});
