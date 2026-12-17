import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_RULES, DEFAULT_SETTINGS, OWNABLE_INDEXES, type GameAction, type GameEvent, type GameView, type PropertyState, type RoomView } from '@dnd/shared';
import { describe as describeEvent } from '../src/game/describe';
import type { GameClient, LoggedEvent } from '../src/game/useGame';

vi.mock('../src/lib/supabase', () => ({ configError: null, supabase: {}, gameServerUrl: '' }));
// No WebGL in the test browser: the board is replaced by a stub with buttons for spaces.
vi.mock('../src/game/Board3D', () => ({
  Board3D: ({ onSpaceClick }: { onSpaceClick: (i: number) => void }) => (
    <div data-testid="board">
      <button type="button" onClick={() => onSpaceClick(6)}>
        Board space Agra
      </button>
      <button type="button" onClick={() => onSpaceClick(2)}>
        Board space Lucky Draw
      </button>
    </div>
  ),
}));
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
    drawFrom: null,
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
    turnStage: null,
    gameEndsAt: null,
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

function show(g: GameView, c = client(), roomOver: Partial<RoomView> = {}) {
  render(
    <MemoryRouter>
      <GameScreen room={{ ...room(g), ...roomOver }} game={g} me={ME} client={c} />
    </MemoryRouter>,
  );
  return c;
}

describe('game space', () => {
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

  it('shows the game countdown and the turn clock: 10 s to roll, then 40 s to play', () => {
    const now = Date.now();
    show(game(), client(), { gameEndsAt: now + (54 * 60 + 12) * 1000, turnDeadline: now + 7_000, turnStage: 'roll' });
    expect(screen.getByText(/Game ends in 54:1[12]/)).toBeInTheDocument();
    expect(screen.getByText(/Roll in [67]s/)).toBeInTheDocument();
  });

  it('after rolling the clock counts the 40 seconds to play', () => {
    show(game({ phase: 'end', dice: [2, 3] }), client(), { turnDeadline: Date.now() + 32_000, turnStage: 'play' });
    expect(screen.getByText(/^3[12]s left$/)).toBeInTheDocument();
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
    await userEvent.click(screen.getByRole('tab', { name: 'Space' }));
    const space = screen.getByRole('region', { name: 'Space' });
    expect(within(space).getByText('Agra')).toBeInTheDocument();
    expect(within(space).getByText('Available')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Buy Agra · ₹1,000' }));
    expect(c.actions).toEqual([{ type: 'buy' }]);
    expect(await screen.findByRole('alert')).toHaveTextContent('You do not have enough cash.');
    await userEvent.click(screen.getByRole('button', { name: "Don't buy" }));
    expect(c.actions.at(-1)).toEqual({ type: 'decline' });
    expect(screen.queryByRole('button', { name: 'End turn' })).not.toBeInTheDocument(); // only what applies now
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

  it('sell and mortgage from Your cities; end the turn', async () => {
    const g = game({ phase: 'end' });
    g.properties[1] = { owner: ME, houses: 2, mortgaged: false };
    g.properties[3] = { owner: ME, houses: 0, mortgaged: true };
    const c = show(g);
    expect(screen.getByRole('region', { name: "Mira's cities" })).toHaveTextContent('Surat');
    await userEvent.click(screen.getByRole('button', { name: 'Sell or mortgage' }));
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

  it('with mortgages turned off, the button only offers selling', async () => {
    show(game({ phase: 'end', rules: { ...DEFAULT_RULES, mortgagesAllowed: false } }));
    await userEvent.click(screen.getByRole('tab', { name: 'Build' }));
    expect(screen.getByRole('button', { name: 'Sell buildings' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Sell or mortgage' })).not.toBeInTheDocument();
  });

  it('Build panel: pick a city, see its buildings and build a house', async () => {
    const g = game({ phase: 'end' });
    g.properties[1] = { owner: ME, houses: 1, mortgaged: false }; // Surat
    g.properties[3] = { owner: ME, houses: 0, mortgaged: false }; // Vadodara
    g.properties[4] = { owner: ME, houses: 0, mortgaged: false }; // Ahmedabad
    g.properties[11] = { owner: ME, houses: 0, mortgaged: false }; // Bhopal (teal group not complete)
    const c = show(g);
    const panel = screen.getByRole('region', { name: 'BUILD' });
    const cities = within(panel).getByRole('radiogroup', { name: 'City to build on' });
    expect(within(cities).getAllByRole('radio').map((r) => r.textContent)).toEqual(['Surat', 'Vadodara', 'Ahmedabad']);
    // Bhopal is the only teal city owned, so it is not offered yet.
    expect(within(panel).getByText('One more of the same colour to build on Bhopal.')).toBeInTheDocument();
    // It opens on a city you can build on: Vadodara is behind, so build evenly there.
    expect(within(cities).getByRole('radio', { name: 'Vadodara' })).toBeChecked();
    expect(within(panel).getByText('Ready: you can build a house.')).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'Hotel ₹500' })).toBeDisabled();
    await userEvent.click(within(panel).getByRole('button', { name: 'House ₹200' }));
    expect(c.actions).toEqual([{ type: 'build', space: 3 }]);

    await userEvent.click(within(cities).getByRole('radio', { name: 'Surat' }));
    expect(within(panel).getByRole('img', { name: 'Surat: 1 house' })).toBeInTheDocument();
    expect(within(panel).getByText('Build evenly: add to Vadodara and Ahmedabad first.')).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'House ₹200' })).toBeDisabled();

  });

  it('Build panel: the hotel once a city has four houses', async () => {
    const g = game({ phase: 'roll' });
    g.properties[1] = { owner: ME, houses: 4, mortgaged: false };
    g.properties[3] = { owner: ME, houses: 4, mortgaged: false };
    g.properties[4] = { owner: ME, houses: 4, mortgaged: false };
    const c = show(g);
    const panel = screen.getByRole('region', { name: 'BUILD' });
    expect(within(panel).getByText('Ready: you can build the hotel.')).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'House ₹200' })).toBeDisabled();
    await userEvent.click(within(panel).getByRole('button', { name: 'Hotel ₹500' }));
    expect(c.actions).toEqual([{ type: 'build', space: 1 }]);
  });

  it('Build panel: with no cities yet it says how to start', async () => {
    show(game());
    // With no cities the side card opens on the log; Build is one click away.
    expect(screen.getByRole('tab', { name: 'Log' })).toHaveAttribute('aria-selected', 'true');
    await userEvent.click(screen.getByRole('tab', { name: 'Build' }));
    expect(within(screen.getByRole('region', { name: 'BUILD' })).getByText('Own at least 2 cities of one colour, then build houses and a hotel on them here.')).toBeInTheDocument();
  });

  it('shows rent from the shared rule, and the deed', async () => {
    const g = game();
    g.properties[39] = { owner: BOB, houses: 0, mortgaged: false };
    g.properties[37] = { owner: BOB, houses: 0, mortgaged: false };
    g.properties[38] = { owner: BOB, houses: 0, mortgaged: false };
    const p = g.players[0];
    if (p) p.position = 39;
    show(g);
    await userEvent.click(screen.getByRole('tab', { name: 'Space' }));
    const space = screen.getByRole('region', { name: 'Space' });
    expect(within(space).getByText('₹260')).toBeInTheDocument(); // doubled for the full black group
    expect(within(space).getByText('bob')).toBeInTheDocument();
    await userEvent.click(within(space).getByRole('button', { name: 'View title deed' }));
    expect(within(screen.getByRole('dialog')).getByText('₹16,250')).toBeInTheDocument();
  });

  it('clicking a city on the board floats its title deed over the board', async () => {
    const g = game();
    g.properties[6] = { owner: BOB, houses: 2, mortgaged: false };
    show(g);
    await userEvent.click(screen.getByRole('button', { name: 'Board space Agra' }));
    const deed = screen.getByRole('dialog', { name: 'Agra' });
    expect(deed).not.toHaveAttribute('aria-modal'); // hovers over the board; the page stays usable
    expect(within(deed).getByText('Owned by bob, 2 houses')).toBeInTheDocument();
    expect(within(deed).getByText('₹1,350')).toBeInTheDocument(); // rent with 3 houses
    await userEvent.click(within(deed).getByRole('button', { name: 'Close title deed' }));
    expect(screen.queryByRole('dialog', { name: 'Agra' })).not.toBeInTheDocument();
    // Escape closes it too; a space that is not a property shows no deed.
    await userEvent.click(screen.getByRole('button', { name: 'Board space Agra' }));
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Agra' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Board space Lucky Draw' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows players with cash and status, room details, and a drawn card', () => {
    show(game(), client([{ type: 'card', playerId: BOB, cardId: 'fund-3' }]));
    const players = screen.getByRole('region', { name: 'PLAYERS' });
    expect(within(players).getByText('Offline')).toBeInTheDocument();
    expect(within(players).getByText('To roll')).toBeInTheDocument();
    expect(within(players).getAllByText('₹15,000')).toHaveLength(2);
    expect(screen.getByText('ABCDEF')).toBeInTheDocument();
    expect(screen.getByText(/2 players · ₹15,000 each · 1 h game/)).toBeInTheDocument();
    // The card itself floats over the 3D board; it is also announced.
    expect(screen.getByRole('status')).toHaveTextContent(/^bob drew City Fund: /);
  });

  it('landed on a stack: draw from the board prompt or the turn panel', async () => {
    const c = show(game({ phase: 'draw', drawFrom: 'luck', players: game().players.map((p) => (p.id === ME ? { ...p, position: 2 } : p)) }));
    expect(screen.getByText('Click the glowing Lucky Draw stack on the board.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /End turn/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Draw the card' }));
    await userEvent.click(screen.getByRole('button', { name: 'Draw a Lucky Draw card' }));
    expect(c.actions).toEqual([{ type: 'draw_card' }, { type: 'draw_card' }]);
  });

  it("someone else drawing: says who, with no draw buttons", () => {
    show(game({ current: BOB, phase: 'draw', drawFrom: 'fund' }));
    expect(screen.getByText('bob is drawing a City Fund card.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Draw/ })).not.toBeInTheDocument();
  });
});

describe('game log text', () => {
  const name = (id: string) => (id === ME ? 'You' : id);
  it.each<[GameEvent, string]>([
    [{ type: 'rolled', playerId: BOB, dice: [3, 3] }, 'bob rolled 3 + 3 (doubles)'],
    [{ type: 'bought', playerId: ME, space: 39, price: 4000 }, 'You bought Mumbai for ₹4,000'],
    [{ type: 'draw_due', playerId: BOB, deck: 'luck' }, 'bob landed on Lucky Draw: draw a card'],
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
