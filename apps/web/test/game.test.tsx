import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_RULES, DEFAULT_SETTINGS, OWNABLE_INDEXES, type GameAction, type GameEvent, type GameView, type PropertyState, type RoomView } from '@dnd/shared';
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
    rentDue: null,
    pendingMove: null,
    housesLeft: 32,
    hotelsLeft: 12,
    turn: 1,
    lastCard: null,
    winner: null,
    rules: DEFAULT_RULES,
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
      { playerId: ME, seat: 0, pawn: 'Classic', username: 'Mira', connected: true, bankrupt: false },
      { playerId: BOB, seat: 1, pawn: 'Gem', username: 'bob', connected: false, bankrupt: false },
    ],
    game: g,
    settings: { ...DEFAULT_SETTINGS, name: "Mira's table" },
    turnDeadline: null,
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
  render(
    <MemoryRouter>
      <GameScreen room={room(g)} game={g} me={ME} client={c} />
    </MemoryRouter>,
  );
  return c;
}

describe('game space', () => {
  // These tests are about the game itself: the opening deal has been seen.
  beforeEach(() => sessionStorage.setItem('dnd:dealt:ABCDEF', '1'));

  it('opens a new game with the bank dealing each player their equal share in notes', async () => {
    sessionStorage.removeItem('dnd:dealt:ABCDEF');
    const user = userEvent.setup();
    const g = game();
    show(g);
    const deal = screen.getByRole('dialog', { name: /₹30,000 each/ });
    expect(within(deal).getByText(/₹60,000 shared equally between 2 players/)).toBeInTheDocument();
    // Each pile shows the notes it will get: 58 notes of 500 among them.
    expect(within(deal).getAllByText('× 58')).toHaveLength(2);
    expect(within(deal).getAllByRole('img', { name: '500 note' })).toHaveLength(2);
    await user.click(within(deal).getByRole('button', { name: 'Skip' }));
    expect(screen.queryByRole('dialog', { name: /each/ })).not.toBeInTheDocument();
    expect(sessionStorage.getItem('dnd:dealt:ABCDEF')).toBe('1');
  }, 20_000); // many banknotes to draw; slow when the whole suite runs at once

  it('does not deal again once the first roll is made', () => {
    sessionStorage.removeItem('dnd:dealt:ABCDEF');
    const g = game({ dice: [2, 3] });
    show(g);
    expect(screen.queryByRole('dialog', { name: /each/ })).not.toBeInTheDocument();
  });

  it('my turn: roll from the board or the turn panel', async () => {
    const c = show(game());
    expect(screen.getByText('YOUR TURN')).toBeInTheDocument();
    expect(screen.getByText('Your move, Mira')).toBeInTheDocument();
    const rolls = screen.getAllByRole('button', { name: 'Roll the dice' });
    expect(rolls).toHaveLength(2);
    await userEvent.click(rolls[0] as HTMLElement);
    expect(c.actions).toEqual([{ type: 'roll' }]);
  });

  it('rent due: Pay rent on the board and in the turn panel', async () => {
    const owned = game().properties;
    owned[6] = { owner: BOB, houses: 0, mortgaged: false };
    const c = show(game({ phase: 'rent', rentDue: { amount: 600, to: BOB, space: 6 }, properties: owned }));
    expect(screen.getByText('Agra belongs to bob')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /End turn/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Pay rent · ₹600' }));
    await userEvent.click(screen.getByRole('button', { name: 'Pay rent' }));
    expect(c.actions).toEqual([{ type: 'pay_rent' }, { type: 'pay_rent' }]);
  });

  it("rent due on someone else's turn: says who owes whom", () => {
    show(game({ current: BOB, phase: 'rent', rentDue: { amount: 600, to: ME, space: 6 } }));
    expect(screen.getByText(/bob owes You/)).toHaveTextContent('bob owes You ₹600 rent for Agra.');
    expect(screen.queryByRole('button', { name: /Pay rent/ })).not.toBeInTheDocument();
  });

  it("someone else's turn: no actions, and it says who", () => {
    show(game({ current: BOB }));
    expect(screen.getByText('NOW PLAYING')).toBeInTheDocument();
    expect(screen.getByText('Waiting for bob.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Roll the dice' })).toBeNull();
  });

  it('offers to buy where I landed, and shows the server refusal', async () => {
    const g = game({ phase: 'buy', dice: [2, 4] });
    const p = g.players[0];
    if (p) p.position = 6;
    const c = show(g);
    const space = screen.getByRole('region', { name: 'Space' });
    expect(within(space).getByText('Agra')).toBeInTheDocument();
    expect(within(space).getByText('Available')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Buy Agra · ₹1,000' }));
    expect(c.actions).toEqual([{ type: 'buy' }]);
    expect(await screen.findByRole('alert')).toHaveTextContent('You do not have enough cash.');
    await userEvent.click(screen.getByRole('button', { name: "Don't buy" }));
    expect(c.actions.at(-1)).toEqual({ type: 'decline' });
  });

  it('in PAUSE: pay the fine or use a pass', () => {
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

  it('build, sell and mortgage from Your cities; end the turn', async () => {
    const g = game({ phase: 'end' });
    g.properties[1] = { owner: ME, houses: 2, mortgaged: false };
    g.properties[3] = { owner: ME, houses: 0, mortgaged: true };
    const c = show(g);
    expect(screen.getByRole('region', { name: "Mira's cities" })).toHaveTextContent('Surat');
    await userEvent.click(screen.getByRole('button', { name: 'Build' }));
    const dialog = screen.getByRole('dialog');
    const surat = within(dialog).getByText('Surat').closest('li') as HTMLElement;
    await userEvent.click(within(surat).getByRole('button', { name: 'Build' }));
    await userEvent.click(within(surat).getByRole('button', { name: 'Sell' }));
    const vadodara = within(dialog).getByText('Vadodara').closest('li') as HTMLElement;
    await userEvent.click(within(vadodara).getByRole('button', { name: 'Unmortgage' }));
    expect(c.actions).toEqual([
      { type: 'build', space: 1 },
      { type: 'sell_building', space: 1 },
      { type: 'unmortgage', space: 3 },
    ]);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    await userEvent.click(screen.getByRole('button', { name: 'End turn' }));
    expect(c.actions.at(-1)).toEqual({ type: 'end_turn' });
  });

  it('the Mortgage button is off when the room turned mortgages off', () => {
    show(game({ phase: 'end', rules: { ...DEFAULT_RULES, mortgagesAllowed: false } }));
    expect(screen.getByRole('button', { name: 'Mortgage' })).toBeDisabled();
  });

  it('shows rent from the shared rule, and the deed', async () => {
    const g = game();
    g.properties[39] = { owner: BOB, houses: 0, mortgaged: false };
    g.properties[37] = { owner: BOB, houses: 0, mortgaged: false };
    const p = g.players[0];
    if (p) p.position = 39;
    show(g);
    const space = screen.getByRole('region', { name: 'Space' });
    expect(within(space).getByText('₹260')).toBeInTheDocument(); // doubled for the full black group
    expect(within(space).getByText('bob')).toBeInTheDocument();
    await userEvent.click(within(space).getByRole('button', { name: 'View title deed' }));
    expect(within(screen.getByRole('dialog')).getByText('₹16,250')).toBeInTheDocument();
  });

  it('shows players with cash and status, room details, and a drawn card', () => {
    show(game(), client([{ type: 'card', playerId: BOB, cardId: 'fund-3' }]));
    const players = screen.getByRole('region', { name: 'PLAYERS' });
    expect(within(players).getByText('Offline')).toBeInTheDocument();
    expect(within(players).getByText('To roll')).toBeInTheDocument();
    expect(within(players).getAllByText('₹15,000')).toHaveLength(2);
    expect(screen.getByText('ABCDEF')).toBeInTheDocument();
    expect(screen.getByText(/2 players · ₹30,000 each · 60 sec turns/)).toBeInTheDocument();
    expect(screen.getByText('bob drew City Fund')).toBeInTheDocument();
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
