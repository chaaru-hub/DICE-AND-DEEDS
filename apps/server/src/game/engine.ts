/**
 * Dice and Deeds rules engine. Pure: (state, action, rng) -> new state + events.
 * The server is the only place this runs, so clients cannot cheat.
 *
 * House rules in this version:
 *  - No auctions: declining a property leaves it with the bank.
 *  - No trading between players yet.
 *  - "Collect from each player" cards take what each player can afford.
 */
import {
  BOARD_SIZE,
  HOTEL_LIMIT,
  HOUSE_LIMIT,
  MAX_PAUSE_TURNS,
  METRO_INDEXES,
  METRO_RENT,
  MORTGAGE_INTEREST,
  OWNABLE_INDEXES,
  PAUSE_FINE,
  PAUSE_SPACE,
  START_SALARY,
  STARTING_CASH,
  UTILITY_MULTIPLIER,
  cardById,
  deckCards,
  groupMembers,
  isOwnable,
  spaceAt,
  type Card,
  type CitySpace,
  type DeckId,
  type GameAction,
  type GameEvent,
  type GamePlayer,
  type GameState,
  type OwnableSpace,
  type PropertyState,
  DEFAULT_RULES,
  rentFor,
  type GameRules,
} from '@dnd/shared';

/** Returns a number in [0, 1). */
export type Rng = () => number;

export type EngineResult = { ok: true; state: GameState; events: GameEvent[] } | { ok: false; error: string };

interface Ctx {
  s: GameState;
  ev: GameEvent[];
  rng: Rng;
}

class RuleError extends Error {}
const refuse = (message: string): never => {
  throw new RuleError(message);
};

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

export interface NewPlayer {
  id: string;
  seat: number;
  pawn: string | null;
}

function shuffle<T>(items: T[], rng: Rng): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const a = out[i] as T;
    out[i] = out[j] as T;
    out[j] = a;
  }
  return out;
}

export interface GameOptions extends Partial<GameRules> {
  startingCash?: number;
}

export function newGame(players: readonly NewPlayer[], rng: Rng, options: GameOptions = {}): GameState {
  const { startingCash = STARTING_CASH, ...rules } = options;
  if (players.length < 2) throw new Error('a game needs at least 2 players');
  const ordered = [...players].sort((a, b) => a.seat - b.seat);
  const properties: Record<number, PropertyState> = {};
  for (const index of OWNABLE_INDEXES) properties[index] = { owner: null, houses: 0, mortgaged: false };
  const first = ordered[0];
  if (!first) throw new Error('no players');
  return {
    players: ordered.map(
      (p): GamePlayer => ({
        id: p.id,
        seat: p.seat,
        pawn: p.pawn,
        cash: startingCash,
        position: 0,
        inPause: false,
        pauseTurns: 0,
        pausePasses: [],
        bankrupt: false,
      }),
    ),
    properties,
    current: first.id,
    phase: 'roll',
    doubles: 0,
    dice: null,
    debt: null,
    rentDue: null,
    drawFrom: null,
    pendingMove: null,
    housesLeft: HOUSE_LIMIT,
    hotelsLeft: HOTEL_LIMIT,
    turn: 1,
    decks: {
      luck: shuffle(deckCards('luck').map((c) => c.id), rng),
      fund: shuffle(deckCards('fund').map((c) => c.id), rng),
    },
    lastCard: null,
    winner: null,
    rules: { ...DEFAULT_RULES, ...rules },
  };
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

function findPlayer(s: GameState, id: string): GamePlayer | undefined {
  return s.players.find((p) => p.id === id);
}

function player(s: GameState, id: string): GamePlayer {
  return findPlayer(s, id) ?? refuse('You are not in this game.');
}

function prop(s: GameState, index: number): PropertyState {
  return s.properties[index] ?? refuse('That space cannot be owned.');
}

function ownable(index: number): OwnableSpace {
  const space = spaceAt(index);
  return isOwnable(space) ? space : refuse('That space cannot be owned.');
}

function cityAt(index: number): CitySpace {
  const space = spaceAt(index);
  return space.kind === 'city' ? space : refuse('You can only build on cities.');
}

export function alivePlayers(s: GameState): GamePlayer[] {
  return s.players.filter((p) => !p.bankrupt);
}

function ownsWholeGroup(s: GameState, owner: string, city: CitySpace): boolean {
  return groupMembers(city.group).every((m) => s.properties[m.index]?.owner === owner);
}

export { rentFor };

/** Cash plus what everything owned is worth (mortgaged property at its equity). */
export function netWorth(s: GameState, playerId: string): number {
  const p = findPlayer(s, playerId);
  if (!p || p.bankrupt) return 0;
  let total = p.cash;
  for (const index of OWNABLE_INDEXES) {
    const st = s.properties[index];
    if (st?.owner !== playerId) continue;
    const space = ownable(index);
    total += st.mortgaged ? space.price - space.mortgage : space.price;
    if (space.kind === 'city') {
      total += st.houses === 5 ? space.hotelCost + 4 * space.houseCost : st.houses * space.houseCost;
    }
  }
  return total;
}

function unmortgageCost(space: OwnableSpace): number {
  return Math.round(space.mortgage * (1 + MORTGAGE_INTEREST));
}

// ---------------------------------------------------------------------------
// Money
// ---------------------------------------------------------------------------

function credit(ctx: Ctx, playerId: string, amount: number, reason: string): void {
  if (amount <= 0) return;
  player(ctx.s, playerId).cash += amount;
  ctx.ev.push({ type: 'received', playerId, amount, reason });
}

function transfer(ctx: Ctx, from: string, to: string | null, amount: number, reason: string): void {
  player(ctx.s, from).cash -= amount;
  if (to) player(ctx.s, to).cash += amount;
  ctx.ev.push({ type: 'paid', from, to, amount, reason });
}

/**
 * Charges the current player. If they cannot pay, the game waits in the
 * "debt" phase until they raise the money or go bankrupt.
 * `split` pays the amount in equal parts to several players.
 */
function charge(ctx: Ctx, from: string, amount: number, to: string | null, reason: string, split?: string[]): boolean {
  if (amount <= 0) return true;
  const payer = player(ctx.s, from);
  if (payer.cash >= amount) {
    if (split && split.length > 0) {
      const share = amount / split.length;
      for (const id of split) transfer(ctx, from, id, share, reason);
    } else {
      transfer(ctx, from, to, amount, reason);
    }
    return true;
  }
  ctx.s.debt = { amount, to, reason, ...(split ? { split } : {}) };
  ctx.s.phase = 'debt';
  ctx.ev.push({ type: 'owes', playerId: from, amount, to });
  return false;
}

// ---------------------------------------------------------------------------
// Movement
// ---------------------------------------------------------------------------

function moveForward(ctx: Ctx, playerId: string, steps: number): void {
  const p = player(ctx.s, playerId);
  const from = p.position;
  const to = (from + steps) % BOARD_SIZE;
  const passedStart = from + steps >= BOARD_SIZE;
  p.position = to;
  ctx.ev.push({ type: 'moved', playerId, from, to, passedStart, direct: false });
  if (passedStart) {
    // With the house rule on, landing exactly on START pays double.
    const amount = to === 0 && ctx.s.rules.doubleSalaryOnStart ? START_SALARY * 2 : START_SALARY;
    p.cash += amount;
    ctx.ev.push({ type: 'salary', playerId, amount });
  }
}

function advanceTo(ctx: Ctx, playerId: string, target: number): void {
  const p = player(ctx.s, playerId);
  const steps = (target - p.position + BOARD_SIZE) % BOARD_SIZE;
  if (steps === 0 && target !== 0) return;
  // Moving to START itself also pays the salary.
  moveForward(ctx, playerId, steps === 0 ? BOARD_SIZE : steps);
}

function sendToPause(ctx: Ctx, playerId: string): void {
  const p = player(ctx.s, playerId);
  ctx.ev.push({ type: 'moved', playerId, from: p.position, to: PAUSE_SPACE, passedStart: false, direct: true });
  p.position = PAUSE_SPACE;
  p.inPause = true;
  p.pauseTurns = 0;
  ctx.s.doubles = 0;
  ctx.s.phase = 'end';
  ctx.ev.push({ type: 'sent_to_pause', playerId });
}

function leavePause(ctx: Ctx, playerId: string, how: 'doubles' | 'fine' | 'pass' | 'forced'): void {
  const p = player(ctx.s, playerId);
  p.inPause = false;
  p.pauseTurns = 0;
  ctx.ev.push({ type: 'left_pause', playerId, how });
}

// ---------------------------------------------------------------------------
// Landing
// ---------------------------------------------------------------------------

function diceTotal(s: GameState): number {
  return s.dice ? s.dice[0] + s.dice[1] : 0;
}

function land(ctx: Ctx, playerId: string, rentMultiplier = 1): void {
  const p = player(ctx.s, playerId);
  const space = spaceAt(p.position);
  switch (space.kind) {
    case 'start':
    case 'pause':
    case 'rest':
      return;
    case 'detour':
      sendToPause(ctx, playerId);
      return;
    case 'tax':
      charge(ctx, playerId, space.amount, null, space.name);
      return;
    case 'luck':
    case 'fund':
      // The player draws it themselves by clicking the stack on the board.
      ctx.s.drawFrom = space.kind;
      ctx.s.phase = 'draw';
      ctx.ev.push({ type: 'draw_due', playerId, deck: space.kind });
      return;
    default: {
      const st = prop(ctx.s, space.index);
      if (!st.owner) {
        ctx.s.phase = 'buy';
        return;
      }
      if (st.owner === playerId || st.mortgaged) return;
      const rent = rentFor(ctx.s, space.index, diceTotal(ctx.s)) * rentMultiplier;
      if (rent <= 0) return;
      // The player pays it themselves (Pay rent), so everyone sees it handed over.
      ctx.s.rentDue = { amount: rent, to: st.owner, space: space.index };
      ctx.s.phase = 'rent';
      ctx.ev.push({ type: 'rent_due', playerId, to: st.owner, amount: rent, space: space.index });
    }
  }
}

function drawCard(ctx: Ctx, playerId: string, deck: DeckId): void {
  if (ctx.s.decks[deck].length === 0) {
    // Reshuffle every card except the PAUSE passes players are holding.
    const held = new Set(ctx.s.players.flatMap((p) => p.pausePasses));
    ctx.s.decks[deck] = shuffle(
      deckCards(deck).map((c) => c.id).filter((id) => !held.has(id)),
      ctx.rng,
    );
  }
  const cardId = ctx.s.decks[deck].shift();
  if (!cardId) return;
  ctx.s.lastCard = { cardId, playerId };
  ctx.ev.push({ type: 'card', playerId, cardId });
  applyCard(ctx, playerId, cardById(cardId));
}

function applyCard(ctx: Ctx, playerId: string, card: Card): void {
  const e = card.effect;
  const others = alivePlayers(ctx.s).filter((p) => p.id !== playerId);
  switch (e.type) {
    case 'collect':
      credit(ctx, playerId, e.amount, card.text);
      return;
    case 'pay':
      charge(ctx, playerId, e.amount, null, card.text);
      return;
    case 'collect_from_each':
      for (const o of others) {
        const amount = Math.min(o.cash, e.amount);
        if (amount > 0) transfer(ctx, o.id, playerId, amount, card.text);
      }
      return;
    case 'pay_each':
      charge(ctx, playerId, e.amount * others.length, null, card.text, others.map((o) => o.id));
      return;
    case 'move_to':
      advanceTo(ctx, playerId, e.space);
      land(ctx, playerId);
      return;
    case 'move_back': {
      const p = player(ctx.s, playerId);
      const from = p.position;
      p.position = (from - e.spaces + BOARD_SIZE) % BOARD_SIZE;
      ctx.ev.push({ type: 'moved', playerId, from, to: p.position, passedStart: false, direct: false });
      land(ctx, playerId);
      return;
    }
    case 'nearest_metro': {
      const pos = player(ctx.s, playerId).position;
      const target = METRO_INDEXES.find((i) => i > pos) ?? METRO_INDEXES[0] ?? 5;
      advanceTo(ctx, playerId, target);
      land(ctx, playerId, 2);
      return;
    }
    case 'go_to_pause':
      sendToPause(ctx, playerId);
      return;
    case 'pause_pass':
      player(ctx.s, playerId).pausePasses.push(card.id);
      return;
    case 'repairs': {
      let houses = 0;
      let hotels = 0;
      for (const index of OWNABLE_INDEXES) {
        const st = ctx.s.properties[index];
        if (st?.owner !== playerId) continue;
        if (st.houses === 5) hotels++;
        else houses += st.houses;
      }
      charge(ctx, playerId, houses * e.perHouse + hotels * e.perHotel, null, card.text);
      return;
    }
  }
}

/** After a roll (and anything it led to) is resolved: roll again on doubles, or finish the turn. */
function settleTurn(ctx: Ctx): void {
  const s = ctx.s;
  if (s.phase === 'buy' || s.phase === 'rent' || s.phase === 'draw' || s.phase === 'debt' || s.phase === 'over') return;
  const p = player(s, s.current);
  const doubles = s.dice !== null && s.dice[0] === s.dice[1];
  s.phase = doubles && s.doubles > 0 && !p.inPause ? 'roll' : 'end';
}

// ---------------------------------------------------------------------------
// Bankruptcy and turns
// ---------------------------------------------------------------------------

function nextTurn(ctx: Ctx): void {
  const s = ctx.s;
  const alive = alivePlayers(s);
  if (alive.length <= 1) {
    finishGame(ctx);
    return;
  }
  const order = s.players;
  const start = order.findIndex((p) => p.id === s.current);
  for (let step = 1; step <= order.length; step++) {
    const candidate = order[(start + step) % order.length];
    if (candidate && !candidate.bankrupt) {
      s.current = candidate.id;
      break;
    }
  }
  s.phase = 'roll';
  s.doubles = 0;
  s.debt = null;
  s.rentDue = null;
  s.drawFrom = null;
  s.pendingMove = null;
  s.turn += 1;
  ctx.ev.push({ type: 'turn', playerId: s.current });
}

function finishGame(ctx: Ctx): void {
  const alive = alivePlayers(ctx.s);
  ctx.s.phase = 'over';
  ctx.s.winner = alive.length === 1 ? (alive[0]?.id ?? null) : null;
  ctx.ev.push({ type: 'game_over', winner: ctx.s.winner });
}

function goBankrupt(ctx: Ctx, playerId: string, creditor: string | null): void {
  const s = ctx.s;
  const p = player(s, playerId);
  if (p.bankrupt) return;
  const receiver = creditor ? findPlayer(s, creditor) : undefined;
  const toPlayer = receiver && !receiver.bankrupt ? receiver : undefined;

  for (const index of OWNABLE_INDEXES) {
    const st = s.properties[index];
    if (st?.owner !== playerId) continue;
    const space = ownable(index);
    // Buildings go back to the bank; their resale value follows the cash.
    if (space.kind === 'city' && st.houses > 0) {
      if (st.houses === 5) {
        s.hotelsLeft += 1;
        p.cash += space.hotelCost / 2 + (4 * space.houseCost) / 2;
      } else {
        s.housesLeft += st.houses;
        p.cash += (st.houses * space.houseCost) / 2;
      }
      st.houses = 0;
    }
    if (toPlayer) {
      st.owner = toPlayer.id;
    } else {
      st.owner = null;
      st.mortgaged = false;
    }
  }
  if (toPlayer) {
    toPlayer.cash += Math.max(0, p.cash);
    toPlayer.pausePasses.push(...p.pausePasses);
  }
  p.pausePasses = [];
  p.cash = 0;
  p.bankrupt = true;
  p.inPause = false;
  ctx.ev.push({ type: 'bankrupt', playerId, creditor: toPlayer?.id ?? null });

  if (alivePlayers(s).length <= 1) {
    finishGame(ctx);
  } else if (s.current === playerId) {
    nextTurn(ctx);
  }
}

/** Pays the debt once the player has the cash, then carries on with the turn. */
function trySettleDebt(ctx: Ctx): void {
  const s = ctx.s;
  if (s.phase !== 'debt' || !s.debt) return;
  const p = player(s, s.current);
  const debt = s.debt;
  if (p.cash < debt.amount) return;
  s.debt = null;
  s.phase = 'end';
  charge(ctx, p.id, debt.amount, debt.to, debt.reason, debt.split);
  if (s.pendingMove !== null) {
    const steps = s.pendingMove;
    s.pendingMove = null;
    moveForward(ctx, p.id, steps);
    land(ctx, p.id);
  }
  settleTurn(ctx);
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

function rollDie(rng: Rng): number {
  return 1 + Math.floor(rng() * 6);
}

function doRoll(ctx: Ctx, playerId: string): void {
  const s = ctx.s;
  if (s.phase !== 'roll') refuse('You cannot roll now.');
  const p = player(s, playerId);
  const dice: [number, number] = [rollDie(ctx.rng), rollDie(ctx.rng)];
  s.dice = dice;
  ctx.ev.push({ type: 'rolled', playerId, dice });
  const isDouble = dice[0] === dice[1];
  const total = dice[0] + dice[1];

  if (p.inPause) {
    if (isDouble) {
      leavePause(ctx, playerId, 'doubles');
      s.doubles = 0; // leaving PAUSE on doubles does not earn another roll
      moveForward(ctx, playerId, total);
      land(ctx, playerId);
      settleTurn(ctx);
      return;
    }
    p.pauseTurns += 1;
    if (p.pauseTurns < MAX_PAUSE_TURNS) {
      s.phase = 'end';
      return;
    }
    // Third miss: pay the fine and move anyway.
    leavePause(ctx, playerId, 'forced');
    s.doubles = 0;
    s.phase = 'end';
    if (!charge(ctx, playerId, PAUSE_FINE, null, 'PAUSE fine')) {
      s.pendingMove = total;
      return;
    }
    moveForward(ctx, playerId, total);
    land(ctx, playerId);
    settleTurn(ctx);
    return;
  }

  if (isDouble) {
    s.doubles += 1;
    if (s.doubles >= 3) {
      sendToPause(ctx, playerId);
      return;
    }
  } else {
    s.doubles = 0;
  }
  s.phase = 'end';
  moveForward(ctx, playerId, total);
  land(ctx, playerId);
  settleTurn(ctx);
}

function doBuy(ctx: Ctx, playerId: string): void {
  const s = ctx.s;
  if (s.phase !== 'buy') refuse('There is nothing to buy right now.');
  const p = player(s, playerId);
  const space = ownable(p.position);
  const st = prop(s, space.index);
  if (st.owner) refuse('Someone already owns this.');
  if (p.cash < space.price) refuse('You do not have enough cash. Mortgage or sell something first, or decline.');
  p.cash -= space.price;
  st.owner = playerId;
  ctx.ev.push({ type: 'bought', playerId, space: space.index, price: space.price });
  s.phase = 'end';
  settleTurn(ctx);
}

function doPayRent(ctx: Ctx, playerId: string): void {
  const s = ctx.s;
  const due = s.rentDue;
  if (s.phase !== 'rent' || !due) return refuse('There is no rent to pay right now.');
  s.rentDue = null;
  s.phase = 'end';
  const owner = findPlayer(s, due.to);
  // An owner who has left the game is not paid.
  if (owner && !owner.bankrupt) {
    if (!charge(ctx, playerId, due.amount, due.to, `Rent for ${spaceAt(due.space).name}`)) return;
  }
  settleTurn(ctx);
}

/** Draws the card and carries out what it says. */
function doDrawCard(ctx: Ctx, playerId: string): void {
  const s = ctx.s;
  const deck = s.drawFrom;
  if (s.phase !== 'draw' || !deck) return refuse('There is no card to draw right now.');
  s.drawFrom = null;
  s.phase = 'end';
  drawCard(ctx, playerId, deck);
  settleTurn(ctx);
}

function doDecline(ctx: Ctx, playerId: string): void {
  const s = ctx.s;
  if (s.phase !== 'buy') refuse('There is nothing to decline right now.');
  ctx.ev.push({ type: 'declined', playerId, space: player(s, playerId).position });
  s.phase = 'end';
  settleTurn(ctx);
}

function requireManagePhase(s: GameState, allowed: readonly string[]): void {
  if (!allowed.includes(s.phase)) refuse('You cannot do that right now.');
}

function doBuild(ctx: Ctx, playerId: string, index: number): void {
  const s = ctx.s;
  requireManagePhase(s, ['roll', 'end']);
  const city = cityAt(index);
  const st = prop(s, index);
  if (st.owner !== playerId) refuse('You do not own this city.');
  if (!ownsWholeGroup(s, playerId, city)) refuse(`You need every city in the group first.`);
  const members = groupMembers(city.group).map((m) => prop(s, m.index));
  if (members.some((m) => m.mortgaged)) refuse('Unmortgage the whole group before building.');
  if (st.houses >= 5) refuse('This city already has a hotel.');
  const lowest = Math.min(...members.map((m) => m.houses));
  if (s.rules.buildEvenly && st.houses > lowest) refuse('Build evenly: add to the other cities in the group first.');
  const p = player(s, playerId);
  if (st.houses < 4) {
    if (s.housesLeft <= 0) refuse('The bank has no houses left.');
    if (p.cash < city.houseCost) refuse('You do not have enough cash.');
    p.cash -= city.houseCost;
    s.housesLeft -= 1;
  } else {
    if (s.hotelsLeft <= 0) refuse('The bank has no hotels left.');
    if (p.cash < city.hotelCost) refuse('You do not have enough cash.');
    p.cash -= city.hotelCost;
    s.hotelsLeft -= 1;
    s.housesLeft += 4;
  }
  st.houses += 1;
  ctx.ev.push({ type: 'built', playerId, space: index, houses: st.houses });
}

function doSellBuilding(ctx: Ctx, playerId: string, index: number): void {
  const s = ctx.s;
  requireManagePhase(s, ['roll', 'end', 'buy', 'debt']);
  const city = cityAt(index);
  const st = prop(s, index);
  if (st.owner !== playerId) refuse('You do not own this city.');
  if (st.houses === 0) refuse('There is nothing built here.');
  const highest = Math.max(...groupMembers(city.group).map((m) => prop(s, m.index).houses));
  if (s.rules.buildEvenly && st.houses < highest) refuse('Sell evenly: sell from the other cities in the group first.');
  const p = player(s, playerId);
  if (st.houses === 5) {
    if (s.housesLeft < 4) refuse('The bank does not have 4 houses to replace the hotel.');
    s.hotelsLeft += 1;
    s.housesLeft -= 4;
    p.cash += city.hotelCost / 2;
  } else {
    s.housesLeft += 1;
    p.cash += city.houseCost / 2;
  }
  st.houses -= 1;
  ctx.ev.push({ type: 'sold_building', playerId, space: index, houses: st.houses });
  trySettleDebt(ctx);
}

function doMortgage(ctx: Ctx, playerId: string, index: number): void {
  const s = ctx.s;
  requireManagePhase(s, ['roll', 'end', 'buy', 'debt']);
  if (!s.rules.mortgagesAllowed) refuse('Mortgages are turned off in this room.');
  const space = ownable(index);
  const st = prop(s, index);
  if (st.owner !== playerId) refuse('You do not own this.');
  if (st.mortgaged) refuse('It is already mortgaged.');
  if (space.kind === 'city' && groupMembers(space.group).some((m) => prop(s, m.index).houses > 0)) {
    refuse('Sell the buildings in this group first.');
  }
  st.mortgaged = true;
  player(s, playerId).cash += space.mortgage;
  ctx.ev.push({ type: 'mortgaged', playerId, space: index, amount: space.mortgage });
  trySettleDebt(ctx);
}

function doUnmortgage(ctx: Ctx, playerId: string, index: number): void {
  const s = ctx.s;
  requireManagePhase(s, ['roll', 'end']);
  const space = ownable(index);
  const st = prop(s, index);
  if (st.owner !== playerId) refuse('You do not own this.');
  if (!st.mortgaged) refuse('It is not mortgaged.');
  const cost = unmortgageCost(space);
  const p = player(s, playerId);
  if (p.cash < cost) refuse(`You need ${cost} to unmortgage this.`);
  p.cash -= cost;
  st.mortgaged = false;
  ctx.ev.push({ type: 'unmortgaged', playerId, space: index, amount: cost });
}

function doPayFine(ctx: Ctx, playerId: string): void {
  const s = ctx.s;
  const p = player(s, playerId);
  if (s.phase !== 'roll' || !p.inPause) refuse('You are not in PAUSE.');
  if (p.cash < PAUSE_FINE) refuse('You do not have enough cash for the fine.');
  transfer(ctx, playerId, null, PAUSE_FINE, 'PAUSE fine');
  leavePause(ctx, playerId, 'fine');
}

function doUsePass(ctx: Ctx, playerId: string): void {
  const s = ctx.s;
  const p = player(s, playerId);
  if (s.phase !== 'roll' || !p.inPause) refuse('You are not in PAUSE.');
  const card = p.pausePasses.shift() ?? refuse('You do not have a pass.');
  const deck = cardById(card).deck;
  s.decks[deck].push(card); // back to the bottom of its deck
  leavePause(ctx, playerId, 'pass');
}

function run(state: GameState, rng: Rng, body: (ctx: Ctx) => void): EngineResult {
  const ctx: Ctx = { s: structuredClone(state), ev: [], rng };
  try {
    body(ctx);
    return { ok: true, state: ctx.s, events: ctx.ev };
  } catch (error) {
    if (error instanceof RuleError) return { ok: false, error: error.message };
    throw error;
  }
}

/** A move by a player. Refused moves leave the state untouched. */
export function applyAction(state: GameState, playerId: string, action: GameAction, rng: Rng): EngineResult {
  return run(state, rng, (ctx) => {
    if (ctx.s.phase === 'over') refuse('The game is over.');
    const p = player(ctx.s, playerId);
    if (p.bankrupt) refuse('You are out of the game.');
    if (ctx.s.current !== playerId) refuse('It is not your turn.');
    switch (action.type) {
      case 'roll':
        return doRoll(ctx, playerId);
      case 'buy':
        return doBuy(ctx, playerId);
      case 'decline':
        return doDecline(ctx, playerId);
      case 'pay_rent':
        return doPayRent(ctx, playerId);
      case 'draw_card':
        return doDrawCard(ctx, playerId);
      case 'end_turn':
        if (ctx.s.phase !== 'end') refuse('Finish your move first.');
        return nextTurn(ctx);
      case 'pay_fine':
        return doPayFine(ctx, playerId);
      case 'use_pass':
        return doUsePass(ctx, playerId);
      case 'build':
        return doBuild(ctx, playerId, action.space);
      case 'sell_building':
        return doSellBuilding(ctx, playerId, action.space);
      case 'mortgage':
        return doMortgage(ctx, playerId, action.space);
      case 'unmortgage':
        return doUnmortgage(ctx, playerId, action.space);
      case 'bankrupt':
        if (ctx.s.phase !== 'debt') refuse('You only go bankrupt when you cannot pay.');
        return goBankrupt(ctx, playerId, ctx.s.debt?.to ?? null);
    }
  });
}

/** A player leaves or gives up, at any time. Their assets go to whoever they owe, else the bank. */
export function resign(state: GameState, playerId: string, rng: Rng): EngineResult {
  return run(state, rng, (ctx) => {
    const creditor = ctx.s.current === playerId && ctx.s.phase === 'debt' ? (ctx.s.debt?.to ?? null) : null;
    goBankrupt(ctx, playerId, creditor);
  });
}

/** Ends the game on the time limit; the richest player wins. */
export function endOnTime(state: GameState): { state: GameState; events: GameEvent[]; winner: string | null } {
  const s = structuredClone(state);
  const ranked = alivePlayers(s).sort((a, b) => netWorth(s, b.id) - netWorth(s, a.id) || a.seat - b.seat);
  s.phase = 'over';
  s.winner = ranked[0]?.id ?? null;
  return { state: s, events: [{ type: 'game_over', winner: s.winner }], winner: s.winner };
}

/**
 * Plays the current player's turn for them when they run out of time
 * (for example, they disconnected): roll, never buy, raise cash by selling
 * and mortgaging if in debt, and end the turn.
 */
export function autoAct(state: GameState, rng: Rng): EngineResult {
  const id = state.current;
  switch (state.phase) {
    case 'roll':
      return applyAction(state, id, { type: 'roll' }, rng);
    case 'buy':
      return applyAction(state, id, { type: 'decline' }, rng);
    case 'rent':
      return applyAction(state, id, { type: 'pay_rent' }, rng);
    case 'draw':
      return applyAction(state, id, { type: 'draw_card' }, rng);
    case 'end':
      return applyAction(state, id, { type: 'end_turn' }, rng);
    case 'debt':
      return run(state, rng, (ctx) => {
        const owned = OWNABLE_INDEXES.filter((i) => ctx.s.properties[i]?.owner === id);
        // Sell buildings first (most built first), then mortgage.
        let progress = true;
        while (ctx.s.phase === 'debt' && progress) {
          progress = false;
          const built = owned
            .filter((i) => (ctx.s.properties[i]?.houses ?? 0) > 0)
            .sort((a, b) => (ctx.s.properties[b]?.houses ?? 0) - (ctx.s.properties[a]?.houses ?? 0));
          for (const i of built) {
            try {
              doSellBuilding(ctx, id, i);
              progress = true;
              break;
            } catch (error) {
              if (!(error instanceof RuleError)) throw error;
            }
          }
          if (progress) continue;
          for (const i of owned) {
            const st = ctx.s.properties[i];
            if (!st || st.mortgaged) continue;
            try {
              doMortgage(ctx, id, i);
              progress = true;
              break;
            } catch (error) {
              if (!(error instanceof RuleError)) throw error;
            }
          }
        }
        if (ctx.s.phase === 'debt') goBankrupt(ctx, id, ctx.s.debt?.to ?? null);
      });
    case 'over':
      return { ok: false, error: 'The game is over.' };
  }
}
