import { describe, expect, it } from 'vitest';
import {
  HOTEL_LIMIT,
  HOUSE_LIMIT,
  PAUSE_FINE,
  PAUSE_SPACE,
  START_SALARY,
  STARTING_CASH,
  GROUPS,
  SPACES,
  buildCheck,
  groupMembers,
  type GroupId,
  type GameAction,
  type GameEvent,
  type GameState,
} from '@dnd/shared';
import { applyAction, autoAct, endOnTime, netWorth, newGame, rentFor, resign, type Rng } from '../src/game/engine';

const A = 'alice';
const B = 'bob';
const C = 'carol';

/** An rng that rolls these dice in order (and returns 0 for shuffles after). */
function dice(...rolls: [number, number][]): Rng {
  const values = rolls.flat().map((d) => (d - 1) / 6 + 0.01);
  return () => values.shift() ?? 0;
}
const noRng: Rng = () => 0;

function game(players = [A, B]): GameState {
  return newGame(
    players.map((id, seat) => ({ id, seat, pawn: null })),
    noRng,
  );
}

function act(state: GameState, playerId: string, action: GameAction, rng: Rng = noRng): { state: GameState; events: GameEvent[] } {
  const result = applyAction(state, playerId, action, rng);
  if (!result.ok) throw new Error(`refused: ${result.error}`);
  return result;
}

const actOnce = act;

function refused(state: GameState, playerId: string, action: GameAction, rng: Rng = noRng): string {
  const result = applyAction(state, playerId, action, rng);
  if (result.ok) throw new Error('expected the move to be refused');
  return result.error;
}

function give(state: GameState, owner: string, ...spaces: number[]): GameState {
  const s = structuredClone(state);
  for (const i of spaces) {
    const st = s.properties[i];
    if (!st) throw new Error(`not ownable: ${i}`);
    st.owner = owner;
  }
  return s;
}

function cash(state: GameState, id: string): number {
  return state.players.find((p) => p.id === id)?.cash ?? NaN;
}
function pos(state: GameState, id: string): number {
  return state.players.find((p) => p.id === id)?.position ?? NaN;
}
function at(state: GameState, id: string, position: number): GameState {
  const s = structuredClone(state);
  const p = s.players.find((x) => x.id === id);
  if (p) p.position = position;
  return s;
}
function withCash(state: GameState, id: string, amount: number): GameState {
  const s = structuredClone(state);
  const p = s.players.find((x) => x.id === id);
  if (p) p.cash = amount;
  return s;
}

describe('setup', () => {
  it('starts everyone on START with ₹15,000 and full decks', () => {
    const s = game([A, B, C]);
    expect(s.players.map((p) => [p.id, p.cash, p.position])).toEqual([
      [A, STARTING_CASH, 0],
      [B, STARTING_CASH, 0],
      [C, STARTING_CASH, 0],
    ]);
    expect(s.current).toBe(A);
    expect(s.phase).toBe('roll');
    expect(s.decks.luck).toHaveLength(15);
    expect(s.decks.fund).toHaveLength(16);
    expect([s.housesLeft, s.hotelsLeft]).toEqual([HOUSE_LIMIT, HOTEL_LIMIT]);
  });

  it('needs two players', () => {
    expect(() => newGame([{ id: A, seat: 0, pawn: null }], noRng)).toThrow();
  });
});

describe('turns', () => {
  it('only the current player can act, and a refused move changes nothing', () => {
    const s = game();
    expect(refused(s, B, { type: 'roll' })).toBe('It is not your turn.');
    expect(refused(s, A, { type: 'end_turn' })).toBe('Finish your move first.');
    expect(refused(s, A, { type: 'buy' })).toMatch(/nothing to buy/);
  });

  it('roll, land on an unowned city, buy it, end the turn', () => {
    let { state, events } = act(game(), A, { type: 'roll' }, dice([2, 4]));
    expect(pos(state, A)).toBe(6); // Agra
    expect(state.phase).toBe('buy');
    expect(events.map((e) => e.type)).toEqual(['rolled', 'moved']);
    ({ state } = act(state, A, { type: 'buy' }));
    expect(state.properties[6]?.owner).toBe(A);
    expect(cash(state, A)).toBe(STARTING_CASH - 1000);
    expect(state.phase).toBe('end');
    ({ state, events } = act(state, A, { type: 'end_turn' }));
    expect(state.current).toBe(B);
    expect(state.phase).toBe('roll');
    expect(events).toEqual([{ type: 'turn', playerId: B }]);
  });

  it('declining leaves the city with the bank', () => {
    let { state } = act(game(), A, { type: 'roll' }, dice([2, 4]));
    ({ state } = act(state, A, { type: 'decline' }));
    expect(state.properties[6]?.owner).toBeNull();
    expect(state.phase).toBe('end');
  });

  it('cannot buy without the cash', () => {
    const { state } = act(withCash(game(), A, 500), A, { type: 'roll' }, dice([2, 4]));
    expect(refused(state, A, { type: 'buy' })).toMatch(/enough cash/);
  });

  it('passing START pays ₹2,000', () => {
    const { state, events } = act(at(game(), A, 38), A, { type: 'roll' }, dice([1, 2]));
    expect(pos(state, A)).toBe(1);
    expect(cash(state, A)).toBe(STARTING_CASH + START_SALARY);
    expect(events).toContainEqual({ type: 'salary', playerId: A, amount: START_SALARY });
  });

  it('doubles earn another roll; three doubles send you to PAUSE', () => {
    let state = game();
    state.decks.luck = ['luck-1', 'luck-11'];
    state.decks.fund = ['fund-1'];
    ({ state } = act(state, A, { type: 'roll' }, dice([5, 5]))); // to 10: PAUSE (visiting)
    expect(state.phase).toBe('roll');
    expect(state.doubles).toBe(1);
    ({ state } = act(state, A, { type: 'roll' }, dice([5, 5]))); // to 20: REST
    expect(state.phase).toBe('roll');
    ({ state } = act(state, A, { type: 'roll' }, dice([4, 4])));
    expect(pos(state, A)).toBe(PAUSE_SPACE);
    expect(state.players[0]?.inPause).toBe(true);
    expect(state.phase).toBe('end');
  });
});

describe('rent', () => {
  it('base rent, doubled for a whole colour group', () => {
    let s = give(game(), A, 6);
    expect(rentFor(s, 6, 7)).toBe(30);
    s = give(s, A, 8, 9);
    expect(rentFor(s, 6, 7)).toBe(60);
  });

  it('landing on an owned city: the rent is due until the player pays it', () => {
    const s = give(game(), B, 6);
    const landed = act(s, A, { type: 'roll' }, dice([2, 4]));
    expect(landed.state.phase).toBe('rent');
    expect(landed.state.rentDue).toEqual({ amount: 30, to: B, space: 6 });
    expect(landed.events).toContainEqual({ type: 'rent_due', playerId: A, to: B, amount: 30, space: 6 });
    expect(cash(landed.state, A)).toBe(STARTING_CASH); // nothing taken yet
    expect(refused(landed.state, A, { type: 'end_turn' })).toMatch(/Finish your move/);
    expect(refused(landed.state, A, { type: 'roll' })).toMatch(/cannot roll/);
    expect(refused(landed.state, B, { type: 'pay_rent' })).toMatch(/not your turn/);

    const { state, events } = act(landed.state, A, { type: 'pay_rent' });
    expect(cash(state, A)).toBe(STARTING_CASH - 30);
    expect(cash(state, B)).toBe(STARTING_CASH + 30);
    expect(events).toContainEqual({ type: 'paid', from: A, to: B, amount: 30, reason: 'Rent for Agra' });
    expect(state.phase).toBe('end');
    expect(state.rentDue).toBeNull();
    expect(refused(state, A, { type: 'pay_rent' })).toMatch(/no rent to pay/);
  });

  it('paying rent after doubles gives the next roll', () => {
    const s = give(game(), B, 6);
    let { state } = act(s, A, { type: 'roll' }, dice([3, 3]));
    expect(state.phase).toBe('rent');
    ({ state } = act(state, A, { type: 'pay_rent' }));
    expect(state.phase).toBe('roll');
  });

  it('the turn timer pays the rent for an absent player', () => {
    const { state } = act(give(game(), B, 6), A, { type: 'roll' }, dice([2, 4]));
    const r = autoAct(state, noRng);
    if (!r.ok) throw new Error(r.error);
    expect(cash(r.state, B)).toBe(STARTING_CASH + 30);
    expect(r.state.phase).toBe('end');
  });

  it('no rent on a mortgaged property', () => {
    const s = give(game(), B, 6);
    const st = s.properties[6];
    if (st) st.mortgaged = true;
    const { state } = act(s, A, { type: 'roll' }, dice([2, 4]));
    expect(cash(state, A)).toBe(STARTING_CASH);
  });

  it('Metro rent grows with lines owned; utilities use the dice', () => {
    let s = give(game(), B, 5);
    expect(rentFor(s, 5, 0)).toBe(250);
    s = give(s, B, 15);
    expect(rentFor(s, 5, 0)).toBe(500);
    s = give(s, B, 25, 35);
    expect(rentFor(s, 5, 0)).toBe(2000);
    s = give(s, B, 12);
    expect(rentFor(s, 12, 8)).toBe(32);
    s = give(s, B, 28);
    expect(rentFor(s, 12, 8)).toBe(80);
  });

  it('house rent follows the deed', () => {
    const s = give(game(), B, 1, 3, 4);
    const st = s.properties[1];
    if (st) st.houses = 3;
    expect(rentFor(s, 1, 0)).toBe(900);
    if (st) st.houses = 5;
    expect(rentFor(s, 1, 0)).toBe(2500);
  });
});

describe('building', () => {
  it('needs at least 2 cities of a colour, and builds evenly across the ones you own', () => {
    let s = give(game(), A, 1);
    expect(refused(s, A, { type: 'build', space: 1 })).toBe('Own at least 2 violet cities to build: buy Vadodara or Ahmedabad.');
    // Two of three is enough, even with the third owned by someone else.
    s = give(give(s, A, 3), B, 4);
    ({ state: s } = act(s, A, { type: 'build', space: 1 }));
    expect(s.properties[1]?.houses).toBe(1);
    expect(refused(s, A, { type: 'build', space: 1 })).toBe('Build evenly: add to Vadodara first.');
    ({ state: s } = act(s, A, { type: 'build', space: 3 }));
    ({ state: s } = act(s, A, { type: 'build', space: 1 }));
    expect([s.properties[1]?.houses, s.properties[3]?.houses]).toEqual([2, 1]);
  });

  it('with all three you build evenly across all three', () => {
    let s = give(game(), A, 1, 3, 4);
    ({ state: s } = act(s, A, { type: 'build', space: 1 }));
    expect(s.properties[1]?.houses).toBe(1);
    expect(cash(s, A)).toBe(STARTING_CASH - 200);
    expect(s.housesLeft).toBe(HOUSE_LIMIT - 1);
    expect(refused(s, A, { type: 'build', space: 1 })).toBe('Build evenly: add to Vadodara and Ahmedabad first.');
    ({ state: s } = act(s, A, { type: 'build', space: 3 }));
    expect(s.properties[3]?.houses).toBe(1);
  });

  it('the shared build check says what comes next and why not', () => {
    let s = give(game(), A, 1, 3, 4);
    expect(buildCheck(s, A, 1)).toMatchObject({ ok: true, kind: 'house', cost: 200 });
    expect(buildCheck(s, B, 1)).toMatchObject({ ok: false, reason: expect.stringMatching(/on your turn/) });
    expect(buildCheck(s, A, 5)).toMatchObject({ ok: false, reason: 'Only cities can have houses and hotels.' });
    for (let round = 0; round < 4; round++) for (const i of [1, 3, 4]) ({ state: s } = act(s, A, { type: 'build', space: i }));
    expect(buildCheck(s, A, 1)).toMatchObject({ ok: true, kind: 'hotel', cost: 500 });
    s = withCash(s, A, 100);
    expect(buildCheck(s, A, 1)).toMatchObject({ ok: false, kind: 'hotel', reason: 'You do not have enough cash.' });
  });

  it('a hotel replaces four houses', () => {
    let s = give(game(), A, 1, 3, 4);
    for (let i = 0; i < 4; i++) {
      for (const space of [1, 3, 4]) ({ state: s } = act(s, A, { type: 'build', space }));
    }
    expect(s.housesLeft).toBe(HOUSE_LIMIT - 12);
    ({ state: s } = act(s, A, { type: 'build', space: 1 }));
    expect(s.properties[1]?.houses).toBe(5);
    expect(s.hotelsLeft).toBe(HOTEL_LIMIT - 1);
    expect(s.housesLeft).toBe(HOUSE_LIMIT - 8);
    expect(cash(s, A)).toBe(STARTING_CASH - 12 * 200 - 500);
    expect(refused(s, A, { type: 'build', space: 1 })).toMatch(/already has a hotel/);
  });

  it('sells evenly for half the cost', () => {
    let s = give(game(), A, 1, 3, 4);
    for (const space of [1, 3, 4, 1]) ({ state: s } = act(s, A, { type: 'build', space }));
    expect(refused(s, A, { type: 'sell_building', space: 3 })).toMatch(/evenly/);
    ({ state: s } = act(s, A, { type: 'sell_building', space: 1 }));
    expect(s.properties[1]?.houses).toBe(1);
    expect(cash(s, A)).toBe(STARTING_CASH - 800 + 100);
  });

  it('your single city can be mortgaged while another player has houses in that colour', () => {
    let s = give(give(game(), B, 1, 3), A, 4);
    const b1 = s.properties[1];
    if (b1) b1.houses = 2;
    ({ state: s } = act(s, A, { type: 'mortgage', space: 4 }));
    expect(s.properties[4]?.mortgaged).toBe(true);
  });

  it('owning every city of a colour doubles the basic rent, for all 8 colours', () => {
    for (const g of Object.keys(GROUPS).map(Number) as GroupId[]) {
      const [first, ...rest] = groupMembers(g);
      if (!first) continue;
      let s = give(game(), B, first.index);
      expect(rentFor(s, first.index, 0)).toBe(first.rent[0]);
      s = give(s, B, ...rest.map((c) => c.index));
      expect(rentFor(s, first.index, 0)).toBe(first.rent[0] * 2);
    }
  });

  it('cannot build on a mortgaged group or on someone else\'s city', () => {
    let s = give(game(), A, 1, 3, 4);
    ({ state: s } = act(s, A, { type: 'mortgage', space: 3 }));
    expect(refused(s, A, { type: 'build', space: 1 })).toMatch(/Unmortgage/);
    s = give(game(), B, 1, 3, 4);
    expect(refused(s, A, { type: 'build', space: 1 })).toMatch(/do not own/);
  });
});

describe('house rules', () => {
  function withRules(rules: Partial<GameState['rules']>, players = [A, B]): GameState {
    return newGame(players.map((id, seat) => ({ id, seat, pawn: null })), noRng, rules);
  }

  it('starting cash is configurable', () => {
    const s = newGame([{ id: A, seat: 0, pawn: null }, { id: B, seat: 1, pawn: null }], noRng, { startingCash: 25_000 });
    expect(cash(s, A)).toBe(25_000);
  });

  it('double rent can be turned off', () => {
    const s = give(withRules({ doubleRentOnGroups: false }), A, 6, 8, 9);
    expect(rentFor(s, 6, 7)).toBe(30);
  });

  it('mortgages can be turned off', () => {
    const s = give(withRules({ mortgagesAllowed: false }), A, 39);
    expect(refused(s, A, { type: 'mortgage', space: 39 })).toMatch(/turned off/);
  });

  it('uneven building is allowed when build evenly is off', () => {
    let s = give(withRules({ buildEvenly: false }), A, 1, 3, 4);
    ({ state: s } = act(s, A, { type: 'build', space: 1 }));
    ({ state: s } = act(s, A, { type: 'build', space: 1 }));
    expect(s.properties[1]?.houses).toBe(2);
  });

  it('double salary for landing exactly on START, normal salary for passing it', () => {
    const on = withRules({ doubleSalaryOnStart: true });
    const landed = act(at(on, A, 37), A, { type: 'roll' }, dice([1, 2])).state;
    expect(cash(landed, A)).toBe(STARTING_CASH + 2 * START_SALARY);
    const passed = act(at(on, A, 37), A, { type: 'roll' }, dice([1, 3])).state;
    expect(cash(passed, A)).toBe(STARTING_CASH + START_SALARY); // passed START onto Surat
  });
});

describe('mortgages', () => {
  it('mortgage pays half, unmortgage costs it plus 10%', () => {
    let s = give(game(), A, 39);
    ({ state: s } = act(s, A, { type: 'mortgage', space: 39 }));
    expect(cash(s, A)).toBe(STARTING_CASH + 2000);
    expect(refused(s, A, { type: 'mortgage', space: 39 })).toMatch(/already/);
    ({ state: s } = act(s, A, { type: 'unmortgage', space: 39 }));
    expect(cash(s, A)).toBe(STARTING_CASH + 2000 - 2200);
  });

  it('sell buildings before mortgaging a group', () => {
    let s = give(game(), A, 1, 3, 4);
    ({ state: s } = act(s, A, { type: 'build', space: 1 }));
    expect(refused(s, A, { type: 'mortgage', space: 3 })).toMatch(/Sell the buildings/);
  });
});

describe('spaces', () => {
  it('every colour has three cities, and there are no tax spaces', () => {
    for (const g of Object.keys(GROUPS).map(Number) as GroupId[]) expect(groupMembers(g)).toHaveLength(3);
    expect(SPACES.filter((sp) => sp.kind === 'city')).toHaveLength(24);
    expect(SPACES).toHaveLength(40);
    expect(SPACES[4]).toMatchObject({ kind: 'city', name: 'Ahmedabad', group: 1, price: 800 });
    expect(SPACES[38]).toMatchObject({ kind: 'city', name: 'Kolkata', group: 8, price: 3500 });
  });

  it('DETOUR sends you to PAUSE without passing START', () => {
    const { state } = act(at(game(), A, 25), A, { type: 'roll' }, dice([2, 3]));
    expect(pos(state, A)).toBe(PAUSE_SPACE);
    expect(state.players[0]?.inPause).toBe(true);
    expect(cash(state, A)).toBe(STARTING_CASH);
    expect(state.phase).toBe('end');
  });
});

describe('PAUSE', () => {
  function paused(): GameState {
    const s = at(game(), A, PAUSE_SPACE);
    const p = s.players[0];
    if (p) p.inPause = true;
    return s;
  }

  it('pay the fine, then roll normally', () => {
    let { state } = act(paused(), A, { type: 'pay_fine' });
    expect(cash(state, A)).toBe(STARTING_CASH - PAUSE_FINE);
    expect(state.players[0]?.inPause).toBe(false);
    ({ state } = act(state, A, { type: 'roll' }, dice([1, 2])));
    expect(pos(state, A)).toBe(13);
  });

  it('rolling doubles gets you out, without another roll', () => {
    const { state } = act(paused(), A, { type: 'roll' }, dice([3, 3]));
    expect(state.players[0]?.inPause).toBe(false);
    expect(pos(state, A)).toBe(16);
    expect(state.phase).toBe('buy');
    const after = act(state, A, { type: 'decline' }).state;
    expect(after.phase).toBe('end');
  });

  it('a miss keeps you in; the third miss forces the fine and moves you', () => {
    let s = paused();
    for (let miss = 1; miss <= 2; miss++) {
      ({ state: s } = act(s, A, { type: 'roll' }, dice([1, 2])));
      expect(s.players[0]?.inPause).toBe(true);
      expect(s.players[0]?.pauseTurns).toBe(miss);
      s.current = A;
      s.phase = 'roll';
    }
    ({ state: s } = act(s, A, { type: 'roll' }, dice([1, 2])));
    expect(s.players[0]?.inPause).toBe(false);
    expect(cash(s, A)).toBe(STARTING_CASH - PAUSE_FINE);
    expect(pos(s, A)).toBe(13);
  });

  it('a pass card gets you out for free and goes back in its deck', () => {
    const s = paused();
    s.players[0]?.pausePasses.push('luck-12');
    s.decks.luck = s.decks.luck.filter((id) => id !== 'luck-12');
    const { state } = act(s, A, { type: 'use_pass' });
    expect(state.players[0]?.inPause).toBe(false);
    expect(state.players[0]?.pausePasses).toEqual([]);
    expect(state.decks.luck.at(-1)).toBe('luck-12');
  });
});

describe('drawing a card', () => {
  function onStack(): GameState {
    const s = game([A, B, C]);
    s.decks.luck = ['luck-1', 'luck-2'];
    return s;
  }

  it('landing on a stack waits for the player to draw', () => {
    const landed = actOnce(onStack(), A, { type: 'roll' }, dice([1, 1])); // START -> 2 Lucky Draw
    expect(landed.state.phase).toBe('draw');
    expect(landed.state.drawFrom).toBe('luck');
    expect(landed.events).toContainEqual({ type: 'draw_due', playerId: A, deck: 'luck' });
    expect(landed.events.some((e) => e.type === 'card')).toBe(false);
    expect(cash(landed.state, A)).toBe(STARTING_CASH);
    expect(refused(landed.state, A, { type: 'end_turn' })).toMatch(/Finish your move/);
    expect(refused(landed.state, A, { type: 'roll' })).toMatch(/cannot roll/);
    expect(refused(landed.state, B, { type: 'draw_card' })).toMatch(/not your turn/);
  });

  it('drawing carries out the card at once, then the turn goes on', () => {
    const landed = actOnce(onStack(), A, { type: 'roll' }, dice([1, 1]));
    const { state, events } = actOnce(landed.state, A, { type: 'draw_card' });
    expect(events).toContainEqual({ type: 'card', playerId: A, cardId: 'luck-1' });
    expect(cash(state, A)).toBe(STARTING_CASH + 500);
    expect(state.drawFrom).toBeNull();
    expect(state.phase).toBe('roll'); // rolled doubles, so another roll
    expect(refused(state, A, { type: 'draw_card' })).toMatch(/no card to draw/);
  });

  it('the turn timer draws for an absent player', () => {
    const onIt = actOnce(onStack(), A, { type: 'roll' }, dice([1, 1])); // START -> 2 Lucky Draw
    const r = autoAct(onIt.state, noRng);
    if (!r.ok) throw new Error(r.error);
    expect(r.events).toContainEqual({ type: 'card', playerId: A, cardId: 'luck-1' });
    expect(cash(r.state, A)).toBe(STARTING_CASH + 500);
  });
});

describe('cards', () => {
  function onCard(deck: 'luck' | 'fund', cardId: string): GameState {
    const s = game([A, B, C]);
    s.decks[deck] = [cardId];
    return s;
  }
  // Here the player draws as soon as they land on a stack.
  function act(state: GameState, playerId: string, action: GameAction, rng: Rng = noRng): { state: GameState; events: GameEvent[] } {
    const r = actOnce(state, playerId, action, rng);
    if (action.type !== 'roll' || r.state.phase !== 'draw') return r;
    const d = actOnce(r.state, playerId, { type: 'draw_card' });
    return { state: d.state, events: [...r.events, ...d.events] };
  }

  it('collect and pay', () => {
    const { state, events } = act(onCard('luck', 'luck-1'), A, { type: 'roll' }, dice([1, 1]));
    expect(events).toContainEqual({ type: 'card', playerId: A, cardId: 'luck-1' });
    expect(cash(state, A)).toBe(STARTING_CASH + 500);
    expect(state.lastCard).toEqual({ cardId: 'luck-1', playerId: A });
  });

  it('go back 3 spaces from the first Lucky Draw lands on Mumbai', () => {
    const { state } = act(onCard('luck', 'luck-8'), A, { type: 'roll' }, dice([1, 1]));
    expect(pos(state, A)).toBe(39);
    expect(state.phase).toBe('buy');
  });

  it('go to PAUSE', () => {
    const { state } = act(onCard('luck', 'luck-10'), A, { type: 'roll' }, dice([1, 1]));
    expect(pos(state, A)).toBe(PAUSE_SPACE);
    expect(state.players[0]?.inPause).toBe(true);
    expect(state.phase).toBe('end');
  });

  it('pay each player and collect from each player', () => {
    let { state } = act(onCard('luck', 'luck-14'), A, { type: 'roll' }, dice([1, 1]));
    expect(cash(state, A)).toBe(STARTING_CASH - 200);
    expect(cash(state, B)).toBe(STARTING_CASH + 100);
    state = onCard('luck', 'luck-6');
    ({ state } = act(state, A, { type: 'roll' }, dice([1, 1])));
    expect(cash(state, A)).toBe(STARTING_CASH + 400);
  });

  it('nearest Metro: pay the owner double', () => {
    const s = give(onCard('luck', 'luck-9'), B, 5);
    let { state } = act(s, A, { type: 'roll' }, dice([1, 1]));
    expect(state.rentDue).toMatchObject({ amount: 500, to: B });
    ({ state } = act(state, A, { type: 'pay_rent' }));
    expect(pos(state, A)).toBe(5);
    expect(cash(state, A)).toBe(STARTING_CASH - 500);
  });

  it('advance to START collects the salary', () => {
    const { state } = act(onCard('luck', 'luck-13'), A, { type: 'roll' }, dice([1, 1]));
    expect(pos(state, A)).toBe(0);
    expect(cash(state, A)).toBe(STARTING_CASH + START_SALARY);
  });

  it('repairs charge per house and hotel', () => {
    const s = give(onCard('fund', 'fund-7'), A, 1, 3, 4);
    const st1 = s.properties[1];
    const st3 = s.properties[3];
    if (st1) st1.houses = 2;
    if (st3) st3.houses = 5;
    const { state } = act(at(s, A, 5), A, { type: 'roll' }, dice([1, 1])); // 5 -> 7 City Fund
    expect(cash(state, A)).toBe(STARTING_CASH - (2 * 250 + 1000));
  });

  it('keeps a PAUSE pass and leaves it out of the reshuffle', () => {
    let { state } = act(onCard('luck', 'luck-12'), A, { type: 'roll' }, dice([1, 1]));
    expect(state.players[0]?.pausePasses).toEqual(['luck-12']);
    expect(state.decks.luck).toEqual([]);
    state.current = B;
    state.phase = 'roll';
    ({ state } = act(state, B, { type: 'roll' }, dice([1, 1])));
    expect(state.decks.luck).not.toContain('luck-12');
    expect(state.decks.luck).toHaveLength(13);
  });
});

describe('debt and bankruptcy', () => {
  function owesHotelRent(): GameState {
    let s = give(game([A, B, C]), B, 1, 3, 4);
    const st = s.properties[1];
    if (st) st.houses = 5;
    s = withCash(s, A, 1000);
    return give(s, A, 39); // something to mortgage (worth ₹2,000)
  }

  it('waits in debt, then pays automatically once cash is raised', () => {
    const s = at(owesHotelRent(), A, 39); // Mumbai -> roll 2 -> Surat (1) via START
    let { state, events } = act(s, A, { type: 'roll' }, dice([1, 1]));
    ({ state, events } = act(state, A, { type: 'pay_rent' }));
    expect(pos(state, A)).toBe(1);
    // 1000 + 2000 salary = 3000 < 2500? no: rent is 2500, cash is 3000 -> paid
    expect(events).toContainEqual({ type: 'paid', from: A, to: B, amount: 2500, reason: 'Rent for Surat' });
    expect(cash(state, A)).toBe(500);

    const poor = withCash(at(owesHotelRent(), A, 39), A, 0); // salary 2000 < 2500
    ({ state, events } = act(poor, A, { type: 'roll' }, dice([1, 1])));
    ({ state, events } = act(state, A, { type: 'pay_rent' }));
    expect(state.phase).toBe('debt');
    expect(state.debt).toMatchObject({ amount: 2500, to: B });
    expect(refused(state, A, { type: 'end_turn' })).toMatch(/Finish your move/);
    ({ state, events } = act(state, A, { type: 'mortgage', space: 39 }));
    expect(state.phase).toBe('roll'); // rolled doubles, so another roll
    expect(state.debt).toBeNull();
    expect(cash(state, A)).toBe(2000 + 2000 - 2500);
    expect(cash(state, B)).toBe(STARTING_CASH + 2500);
  });

  it('bankrupt to a player: they get the cash and the property', () => {
    const poor = withCash(at(owesHotelRent(), A, 38), A, 0); // 38 -> roll 1+2=3 -> 1 Surat
    let { state } = act(poor, A, { type: 'roll' }, dice([1, 2]));
    ({ state } = act(state, A, { type: 'pay_rent' }));
    expect(state.phase).toBe('debt');
    ({ state } = act(state, A, { type: 'bankrupt' }));
    expect(state.players[0]?.bankrupt).toBe(true);
    expect(state.properties[39]?.owner).toBe(B);
    expect(cash(state, B)).toBe(STARTING_CASH + 2000);
    expect(state.current).toBe(B);
    expect(state.phase).toBe('roll');
  });

  it('bankrupt to the bank: property returns unowned, buildings to the bank', () => {
    let s = give(withCash(game([A, B, C]), A, 0), A, 6, 8, 9);
    const st = s.properties[6];
    if (st) {
      st.houses = 2;
      st.mortgaged = false;
    }
    s.housesLeft -= 2;
    s = at(s, A, 5);
    s.decks.fund = ['fund-5']; // Hospital bill: pay the bank ₹1,000
    let { state } = act(s, A, { type: 'roll' }, dice([1, 1])); // 5 -> 7 City Fund
    ({ state } = act(state, A, { type: 'draw_card' }));
    expect(state.phase).toBe('debt');
    ({ state } = act(state, A, { type: 'bankrupt' }));
    expect(state.properties[6]).toEqual({ owner: null, houses: 0, mortgaged: false });
    expect(state.housesLeft).toBe(HOUSE_LIMIT);
  });

  it('the last player standing wins', () => {
    const poor = withCash(at(give(game(), B, 1, 3, 4), A, 38), A, 0);
    const st = poor.properties[1];
    if (st) st.houses = 5;
    let { state } = act(poor, A, { type: 'roll' }, dice([1, 2]));
    ({ state } = act(state, A, { type: 'pay_rent' }));
    const result = act(state, A, { type: 'bankrupt' });
    state = result.state;
    expect(state.phase).toBe('over');
    expect(state.winner).toBe(B);
    expect(result.events).toContainEqual({ type: 'game_over', winner: B });
    expect(refused(state, B, { type: 'roll' })).toBe('The game is over.');
  });

  it('only when in debt', () => {
    expect(refused(game(), A, { type: 'bankrupt' })).toMatch(/only go bankrupt/);
  });
});

describe('leaving, time limit, and playing for absent players', () => {
  it('resigning on your turn passes the turn on', () => {
    const r = resign(game([A, B, C]), A, noRng);
    if (!r.ok) throw new Error(r.error);
    expect(r.state.players[0]?.bankrupt).toBe(true);
    expect(r.state.current).toBe(B);
  });

  it('resigning when two are left ends the game', () => {
    const r = resign(game(), B, noRng);
    if (!r.ok) throw new Error(r.error);
    expect(r.state.phase).toBe('over');
    expect(r.state.winner).toBe(A);
  });

  it('time limit: the richest player wins', () => {
    const s = give(game([A, B, C]), C, 39, 37);
    const { winner, state } = endOnTime(s);
    expect(winner).toBe(C);
    expect(state.phase).toBe('over');
    expect(netWorth(s, C)).toBe(STARTING_CASH + 7500);
  });

  it('auto-play rolls, declines, ends the turn', () => {
    let s = game();
    let r = autoAct(s, dice([2, 4]));
    if (!r.ok) throw new Error(r.error);
    expect(r.state.phase).toBe('buy');
    r = autoAct(r.state, noRng);
    if (!r.ok) throw new Error(r.error);
    expect(r.state.properties[6]?.owner).toBeNull();
    r = autoAct(r.state, noRng);
    if (!r.ok) throw new Error(r.error);
    expect(r.state.current).toBe(B);
    s = r.state;
    expect(s.phase).toBe('roll');
  });

  function hotelDebt(withMumbai: boolean): GameState {
    let s = give(withCash(at(game([A, B, C]), A, 38), A, 0), B, 1, 3, 4);
    const st = s.properties[1];
    if (st) st.houses = 5;
    if (withMumbai) s = give(s, A, 39);
    // 38 -> 1 passes START (+₹2,000) and owes ₹2,500 hotel rent on Surat.
    const rolled = applyAction(s, A, { type: 'roll' }, dice([1, 2]));
    if (!rolled.ok) throw new Error(rolled.error);
    const r = applyAction(rolled.state, A, { type: 'pay_rent' }, noRng);
    if (!r.ok) throw new Error(r.error);
    expect(r.state.phase).toBe('debt');
    return r.state;
  }

  it('auto-play mortgages to pay a debt when it can', () => {
    const r = autoAct(hotelDebt(true), noRng);
    if (!r.ok) throw new Error(r.error);
    expect(r.state.players[0]?.bankrupt).toBe(false);
    expect(r.state.properties[39]).toMatchObject({ owner: A, mortgaged: true });
    expect(cash(r.state, A)).toBe(2000 + 2000 - 2500);
    expect(r.state.phase).toBe('end');
  });

  it('auto-play goes bankrupt when there is nothing left to raise', () => {
    const r = autoAct(hotelDebt(false), noRng);
    if (!r.ok) throw new Error(r.error);
    expect(r.state.players[0]?.bankrupt).toBe(true);
    expect(cash(r.state, B)).toBe(STARTING_CASH + 2000);
    expect(r.state.current).toBe(B);
  });
});
