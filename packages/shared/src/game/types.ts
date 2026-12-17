import type { DeckId } from './cards';
import type { GameRules } from './settings';

export interface GamePlayer {
  id: string;
  seat: number;
  pawn: string | null;
  cash: number;
  position: number;
  inPause: boolean;
  /** Failed attempts to roll doubles while in PAUSE. */
  pauseTurns: number;
  /** Ids of "leave PAUSE free" cards held. */
  pausePasses: string[];
  bankrupt: boolean;
}

export interface PropertyState {
  owner: string | null;
  /** 0-4 houses; 5 means a hotel. */
  houses: number;
  mortgaged: boolean;
}

/**
 * roll  - the current player must roll (or, in PAUSE, pay / use a pass first)
 * buy   - the current player landed on an unowned property: buy or decline
 * rent  - the current player landed on someone else's property: pay the rent
 * draw  - the current player landed on Lucky Draw or City Fund: draw the card
 * debt  - the current player owes more than they have: raise cash or go bankrupt
 * end   - the current player may build or mortgage, then end the turn
 * over  - the game has ended
 */
export type TurnPhase = 'roll' | 'buy' | 'rent' | 'draw' | 'debt' | 'end' | 'over';

/** Rent the current player has to pay before carrying on. */
export interface RentDue {
  amount: number;
  /** The owner who receives it. */
  to: string;
  space: number;
}

export interface Debt {
  amount: number;
  /** Player owed, or null for the bank. */
  to: string | null;
  reason: string;
  /** Paid in equal parts to these players (e.g. "pay each player" cards). */
  split?: string[];
}

export interface GameState {
  players: GamePlayer[];
  /** Keyed by space index; only ownable spaces. */
  properties: Record<number, PropertyState>;
  current: string;
  phase: TurnPhase;
  /** Doubles rolled in a row this turn. */
  doubles: number;
  dice: [number, number] | null;
  debt: Debt | null;
  /** Set while the phase is "rent". */
  rentDue: RentDue | null;
  /** The deck to draw from while the phase is "draw". */
  drawFrom: DeckId | null;
  /** Steps still to move once a debt is paid (the forced PAUSE fine). */
  pendingMove: number | null;
  housesLeft: number;
  hotelsLeft: number;
  turn: number;
  /** Remaining draw order of card ids. Hidden from players. */
  decks: Record<DeckId, string[]>;
  lastCard: { cardId: string; playerId: string } | null;
  winner: string | null;
  rules: GameRules;
}

/** What every player sees: everything except the deck order. */
export type GameView = Omit<GameState, 'decks'>;

export type GameAction =
  | { type: 'roll' }
  | { type: 'buy' }
  | { type: 'decline' }
  | { type: 'pay_rent' }
  | { type: 'draw_card' }
  | { type: 'end_turn' }
  | { type: 'pay_fine' }
  | { type: 'use_pass' }
  | { type: 'build'; space: number }
  | { type: 'sell_building'; space: number }
  | { type: 'mortgage'; space: number }
  | { type: 'unmortgage'; space: number }
  | { type: 'bankrupt' };

export type GameEvent =
  | { type: 'turn'; playerId: string }
  | { type: 'rolled'; playerId: string; dice: [number, number] }
  | { type: 'moved'; playerId: string; from: number; to: number; passedStart: boolean; direct: boolean }
  | { type: 'salary'; playerId: string; amount: number }
  | { type: 'paid'; from: string; to: string | null; amount: number; reason: string }
  | { type: 'received'; playerId: string; amount: number; reason: string }
  | { type: 'bought'; playerId: string; space: number; price: number }
  | { type: 'declined'; playerId: string; space: number }
  | { type: 'card'; playerId: string; cardId: string }
  | { type: 'sent_to_pause'; playerId: string }
  | { type: 'left_pause'; playerId: string; how: 'doubles' | 'fine' | 'pass' | 'forced' }
  | { type: 'built'; playerId: string; space: number; houses: number }
  | { type: 'sold_building'; playerId: string; space: number; houses: number }
  | { type: 'mortgaged'; playerId: string; space: number; amount: number }
  | { type: 'unmortgaged'; playerId: string; space: number; amount: number }
  | { type: 'owes'; playerId: string; amount: number; to: string | null }
  | { type: 'rent_due'; playerId: string; to: string; amount: number; space: number }
  | { type: 'draw_due'; playerId: string; deck: DeckId }
  | { type: 'bankrupt'; playerId: string; creditor: string | null }
  | { type: 'game_over'; winner: string | null };

export function toView(state: GameState): GameView {
  const { decks: _hidden, ...view } = state;
  return view;
}
