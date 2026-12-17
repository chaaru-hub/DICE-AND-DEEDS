export type { Database, Json, Tables, TablesInsert, TablesUpdate } from './database.types';
export type {
  AppDatabase,
  RoomSummaryRow,
  PlayerRoomPlaytimeRow,
  PlayerStatsRow,
} from './db';

export * from './game/board';
export * from './game/cards';
export * from './game/types';
export * from './devPlayers';
export * from './game/settings';
export * from './game/rent';
export * from './game/build';
import type { RoomSettings } from './game/settings';
import type { GameAction, GameEvent, GameView } from './game/types';

// ---------------------------------------------------------------------------
// Domain values (mirror the CHECK constraints in the migration)
// ---------------------------------------------------------------------------

export const ROOM_STATUSES = ['waiting', 'playing', 'finished', 'abandoned'] as const;
export type RoomStatus = (typeof ROOM_STATUSES)[number];

export const END_REASONS = ['last_player_standing', 'time_limit', 'abandoned'] as const;
export type EndReason = (typeof END_REASONS)[number];

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 8;
export const ROOM_CODE_PATTERN = /^[A-Z]{6}$/;

/** One element of the p_results array passed to end_game(). */
export interface PlayerResult {
  player_id: string;
  final_cash: number;
  final_net_worth: number;
  placement: number;
  is_winner: boolean;
  is_bankrupt: boolean;
}

// ---------------------------------------------------------------------------
// Socket.io contract between apps/server and apps/web
// ---------------------------------------------------------------------------

export type Ack<T> = { ok: true; data: T } | { ok: false; error: string };

export interface RoomPlayerView {
  playerId: string;
  seat: number;
  pawn: string | null;
  username: string | null;
  connected: boolean;
  bankrupt: boolean;
}

export interface RoomView {
  roomId: string;
  code: string;
  status: RoomStatus;
  hostId: string;
  maxPlayers: number;
  startedAt: string | null;
  players: RoomPlayerView[];
  /** The board, once the game has started. */
  game: GameView | null;
  settings: RoomSettings;
  /** When the current turn will be played automatically (epoch ms), if timed. */
  turnDeadline: number | null;
  /** Which part of the turn the deadline is for: rolling (10 s) or playing (40 s). */
  turnStage: 'roll' | 'play' | null;
  /** Epoch ms when the game ends on time (richest player wins), once it has started. */
  gameEndsAt: number | null;
}

export interface GameOverPlayer {
  playerId: string;
  username: string | null;
  seat: number;
  pawn: string | null;
}

export interface GameOverView {
  code: string;
  winnerId: string | null;
  reason: EndReason;
  /** Best first. */
  results: PlayerResult[];
  /** Everyone who played, for names, colours and pawns. */
  players: GameOverPlayer[];
  /** The board as it ended (cash, cities, buildings), or null if the game never started. */
  game: GameView | null;
  turns: number;
  /** From the first roll to the end. */
  durationSeconds: number;
  /** Rent each player received during the game. */
  rentReceived: Record<string, number>;
}

export interface CreateRoomPayload {
  maxPlayers?: number;
  pawn?: string;
  settings?: Partial<RoomSettings>;
}

export interface JoinRoomPayload {
  code: string;
  pawn?: string;
}

export interface ClientToServerEvents {
  'room:create': (payload: CreateRoomPayload, ack: (res: Ack<RoomView>) => void) => void;
  'room:join': (payload: JoinRoomPayload, ack: (res: Ack<RoomView>) => void) => void;
  'room:leave': (ack: (res: Ack<null>) => void) => void;
  'game:start': (ack: (res: Ack<RoomView>) => void) => void;
  /** The player gives up (goes bankrupt voluntarily). */
  'game:resign': (ack: (res: Ack<null>) => void) => void;
  /** A move in the game. The server checks it against the rules. */
  'game:action': (action: GameAction, ack: (res: Ack<null>) => void) => void;
}

export interface ServerToClientEvents {
  /** Sent once on every connection: the room you are in, or null. */
  'room:current': (room: RoomView | null) => void;
  'room:state': (room: RoomView) => void;
  /** What just happened, in order, for animation and the game log. */
  'game:events': (payload: { code: string; events: GameEvent[] }) => void;
  'game:over': (result: GameOverView) => void;
}
