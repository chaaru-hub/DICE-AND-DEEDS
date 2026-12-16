import { randomUUID } from 'node:crypto';
import {
  MAX_PLAYERS,
  MIN_PLAYERS,
  type Ack,
  type CreateRoomPayload,
  type EndReason,
  type GameOverView,
  type JoinRoomPayload,
  type PlayerResult,
  type RoomStatus,
  type RoomView,
} from '@dnd/shared';
import { randomRoomCode, type GameDb } from '../db/gameDb';
import type { DbResult } from '../db/retry';
import type { WriteQueue } from '../db/writeQueue';
import type { Logger } from '../logger';

interface PlayerState {
  playerId: string;
  seat: number;
  pawn: string | null;
  sockets: Set<string>;
  bankrupt: boolean;
  cash: number;
  netWorth: number;
}

interface Room {
  id: string;
  code: string;
  hostId: string;
  maxPlayers: number;
  status: RoomStatus;
  startedAt: Date | null;
  players: Map<string, PlayerState>;
  /** False when the database could not create the room; writes are skipped. */
  persisted: boolean;
  turnCount: number;
  bankruptOrder: string[];
  timeLimitTimer: ReturnType<typeof setTimeout> | null;
  abandonTimer: ReturnType<typeof setTimeout> | null;
}

export interface RoomManagerOptions {
  db: GameDb;
  queue: WriteQueue;
  logger: Logger;
  now?: () => Date;
  newId?: () => string;
  newCode?: () => string;
  /** 0 disables the time limit. */
  gameTimeLimitMs?: number;
  /** How long a waiting room with nobody connected survives. */
  emptyWaitingRoomGraceMs?: number;
  startingCash?: number;
  onRoomState?: (room: RoomView) => void;
  onGameOver?: (result: GameOverView) => void;
  onRoomClosed?: (code: string) => void;
}

const ok = <T>(data: T): Ack<T> => ({ ok: true, data });
const err = <T>(error: string): Ack<T> => ({ ok: false, error });

function cleanPawn(pawn: unknown): string | null {
  if (typeof pawn !== 'string') return null;
  const trimmed = pawn.trim().slice(0, 20);
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * In-memory room and game lifecycle. Game state lives here; the database is a
 * record of it. Writes are queued per room and never block or break the game.
 */
export class RoomManager {
  private readonly rooms = new Map<string, Room>();
  private readonly roomOfUser = new Map<string, string>();
  private readonly creating = new Set<string>();
  private readonly now: () => Date;
  private readonly newId: () => string;
  private readonly newCode: () => string;
  private readonly gameTimeLimitMs: number;
  private readonly graceMs: number;
  private readonly startingCash: number;

  constructor(private readonly options: RoomManagerOptions) {
    this.now = options.now ?? (() => new Date());
    this.newId = options.newId ?? randomUUID;
    this.newCode = options.newCode ?? randomRoomCode;
    this.gameTimeLimitMs = options.gameTimeLimitMs ?? 0;
    this.graceMs = options.emptyWaitingRoomGraceMs ?? 60_000;
    this.startingCash = options.startingCash ?? 1500;
  }

  // -------------------------------------------------------------------------
  // Queries
  // -------------------------------------------------------------------------

  roomCodeOf(userId: string): string | null {
    return this.roomOfUser.get(userId) ?? null;
  }

  getRoom(code: string): RoomView | null {
    const room = this.rooms.get(code);
    return room ? this.view(room) : null;
  }

  // -------------------------------------------------------------------------
  // Lobby
  // -------------------------------------------------------------------------

  async createRoom(userId: string, socketId: string, payload: CreateRoomPayload): Promise<Ack<RoomView>> {
    const existing = this.roomOfUser.get(userId);
    if (existing) return err(`You are already in room ${existing}. Leave it first.`);
    if (this.creating.has(userId)) return err('A room is already being created.');

    const maxPlayers = payload.maxPlayers ?? MAX_PLAYERS;
    if (!Number.isInteger(maxPlayers) || maxPlayers < MIN_PLAYERS || maxPlayers > MAX_PLAYERS) {
      return err(`Max players must be between ${MIN_PLAYERS} and ${MAX_PLAYERS}.`);
    }

    this.creating.add(userId);
    try {
      const roomId = this.newId();
      const pawn = cleanPawn(payload.pawn);
      const at = this.now();
      let code = this.newCode();
      while (this.rooms.has(code)) code = this.newCode();

      const result = await this.options.db.createRoom({ roomId, code, hostId: userId, maxPlayers, pawn, at });
      let persisted = false;
      if (result.ok) {
        persisted = true;
        code = result.value.code;
      } else {
        this.options.logger.error('room will run without being saved', { roomId, code });
      }
      if (this.rooms.has(code)) {
        // Extremely unlikely: the stored code clashes with an unsaved room.
        return err('Could not create a room, please try again.');
      }

      const room: Room = {
        id: roomId,
        code,
        hostId: userId,
        maxPlayers,
        status: 'waiting',
        startedAt: null,
        players: new Map(),
        persisted,
        turnCount: 0,
        bankruptOrder: [],
        timeLimitTimer: null,
        abandonTimer: null,
      };
      room.players.set(userId, this.newPlayer(userId, 0, pawn));
      this.rooms.set(code, room);
      this.roomOfUser.set(userId, code);
      this.attachSocket(room, userId, socketId);
      this.emitState(room);
      return ok(this.view(room));
    } finally {
      this.creating.delete(userId);
    }
  }

  joinRoom(userId: string, socketId: string, payload: JoinRoomPayload): Ack<RoomView> {
    const code = typeof payload.code === 'string' ? payload.code.trim().toUpperCase() : '';
    const current = this.roomOfUser.get(userId);
    if (current && current !== code) return err(`You are already in room ${current}. Leave it first.`);

    const room = this.rooms.get(code);
    if (!room) return err('Room not found.');

    if (room.players.has(userId)) {
      // Already a member (e.g. a second tab): just attach this socket.
      this.attachSocket(room, userId, socketId);
      this.emitState(room);
      return ok(this.view(room));
    }
    if (room.status !== 'waiting') return err('This game has already started.');
    if (room.players.size >= room.maxPlayers) return err('Room is full.');

    const seat = this.freeSeat(room);
    const pawn = cleanPawn(payload.pawn);
    room.players.set(userId, this.newPlayer(userId, seat, pawn));
    this.roomOfUser.set(userId, code);
    const at = this.now();
    this.write(room, 'addPlayer', () => this.options.db.addPlayer(room.id, userId, seat, pawn, at));
    this.attachSocket(room, userId, socketId);
    this.emitState(room);
    return ok(this.view(room));
  }

  leaveRoom(userId: string): Ack<null> {
    const room = this.roomFor(userId);
    if (!room) return ok(null);
    const player = room.players.get(userId);
    if (!player) return ok(null);

    const at = this.now();
    this.roomOfUser.delete(userId);
    player.sockets.clear();
    this.write(room, 'markLeft', () => this.options.db.markLeft(room.id, userId, at));

    if (room.status === 'waiting') {
      room.players.delete(userId);
      if (room.players.size === 0) {
        this.abandon(room);
        return ok(null);
      }
      if (room.hostId === userId) {
        const next = [...room.players.values()].sort((a, b) => a.seat - b.seat)[0];
        if (next) room.hostId = next.playerId;
      }
      this.emitState(room);
      return ok(null);
    }

    if (room.status === 'playing') {
      // Leaving a running game counts as going bankrupt.
      this.declareBankrupt(room.code, userId);
    }
    return ok(null);
  }

  // -------------------------------------------------------------------------
  // Connections
  // -------------------------------------------------------------------------

  /** A socket for this user connected. Returns their current room, if any. */
  connect(userId: string, socketId: string): RoomView | null {
    const room = this.roomFor(userId);
    if (!room) return null;
    this.attachSocket(room, userId, socketId);
    this.emitState(room);
    return this.view(room);
  }

  disconnect(userId: string, socketId: string): void {
    const room = this.roomFor(userId);
    if (!room) return;
    const player = room.players.get(userId);
    if (!player || !player.sockets.delete(socketId)) return;

    if (player.sockets.size === 0) {
      const at = this.now();
      this.write(room, 'closeSession', () => this.options.db.closeSession(room.id, userId, at));
    }
    if (room.status === 'waiting' && this.connectedCount(room) === 0 && !room.abandonTimer) {
      room.abandonTimer = setTimeout(() => {
        room.abandonTimer = null;
        if (room.status === 'waiting' && this.connectedCount(room) === 0) this.abandon(room);
      }, this.graceMs);
    }
    this.emitState(room);
  }

  // -------------------------------------------------------------------------
  // Game
  // -------------------------------------------------------------------------

  startGame(userId: string): Ack<RoomView> {
    const room = this.roomFor(userId);
    if (!room) return err('You are not in a room.');
    if (room.hostId !== userId) return err('Only the host can start the game.');
    if (room.status !== 'waiting') return err('The game has already started.');
    if (room.players.size < MIN_PLAYERS) return err(`At least ${MIN_PLAYERS} players are needed.`);

    const at = this.now();
    room.status = 'playing';
    room.startedAt = at;
    for (const player of room.players.values()) {
      player.cash = this.startingCash;
      player.netWorth = this.startingCash;
    }
    this.write(room, 'startGame', () => this.options.db.startGame(room.id, at));

    if (this.gameTimeLimitMs > 0) {
      room.timeLimitTimer = setTimeout(() => {
        room.timeLimitTimer = null;
        this.finish(room, 'time_limit');
      }, this.gameTimeLimitMs);
    }
    this.emitState(room);
    return ok(this.view(room));
  }

  resign(userId: string): Ack<null> {
    const room = this.roomFor(userId);
    if (!room || room.status !== 'playing') return err('You are not in a running game.');
    this.declareBankrupt(room.code, userId);
    return ok(null);
  }

  /** Called by the game engine after each turn. */
  recordTurn(code: string): void {
    const room = this.rooms.get(code);
    if (room?.status === 'playing') room.turnCount += 1;
  }

  /** Called by the game engine whenever a player's money changes. */
  updateFinances(code: string, playerId: string, cash: number, netWorth: number): void {
    const player = this.rooms.get(code)?.players.get(playerId);
    if (!player || player.bankrupt) return;
    player.cash = Math.trunc(cash);
    player.netWorth = Math.trunc(netWorth);
  }

  /** Called by the game engine when a player goes bankrupt (or resigns). */
  declareBankrupt(code: string, playerId: string): void {
    const room = this.rooms.get(code);
    const player = room?.players.get(playerId);
    if (!room || !player || room.status !== 'playing' || player.bankrupt) return;
    player.bankrupt = true;
    player.cash = 0;
    player.netWorth = 0;
    room.bankruptOrder.push(playerId);

    const alive = [...room.players.values()].filter((p) => !p.bankrupt);
    if (alive.length <= 1) this.finish(room, 'last_player_standing');
    else this.emitState(room);
  }

  /** Stops timers; used on server shutdown and in tests. */
  shutdown(): void {
    for (const room of this.rooms.values()) this.clearTimers(room);
  }

  // -------------------------------------------------------------------------
  // Internals
  // -------------------------------------------------------------------------

  private finish(room: Room, reason: EndReason): void {
    if (room.status !== 'playing') return;
    this.clearTimers(room);
    room.status = 'finished';

    const players = [...room.players.values()];
    const alive = players
      .filter((p) => !p.bankrupt)
      .sort((a, b) => b.netWorth - a.netWorth || a.seat - b.seat);
    const outLastFirst = [...room.bankruptOrder]
      .reverse()
      .map((id) => room.players.get(id))
      .filter((p): p is PlayerState => p !== undefined);
    const ranking = [...alive, ...outLastFirst];

    const winnerId = ranking[0]?.playerId ?? null;
    const results: PlayerResult[] = ranking.map((p, index) => ({
      player_id: p.playerId,
      final_cash: p.cash,
      final_net_worth: p.netWorth,
      placement: index + 1,
      is_winner: p.playerId === winnerId,
      is_bankrupt: p.bankrupt,
    }));

    const turnCount = room.turnCount;
    this.write(room, 'endGame', () =>
      this.options.db.endGame({ roomId: room.id, winnerId, reason, results, turnCount }),
    );

    this.emitState(room);
    this.safely('onGameOver', () => this.options.onGameOver?.({ code: room.code, winnerId, reason, results }));
    this.close(room);
  }

  private abandon(room: Room): void {
    if (room.status !== 'waiting') return;
    this.clearTimers(room);
    room.status = 'abandoned';
    const at = this.now();
    this.write(room, 'abandonRoom', () => this.options.db.abandonRoom(room.id, at));
    this.close(room);
  }

  private close(room: Room): void {
    for (const playerId of room.players.keys()) {
      if (this.roomOfUser.get(playerId) === room.code) this.roomOfUser.delete(playerId);
    }
    this.rooms.delete(room.code);
    this.safely('onRoomClosed', () => this.options.onRoomClosed?.(room.code));
  }

  private attachSocket(room: Room, userId: string, socketId: string): void {
    const player = room.players.get(userId);
    if (!player) return;
    const wasOffline = player.sockets.size === 0;
    player.sockets.add(socketId);
    if (room.abandonTimer) {
      clearTimeout(room.abandonTimer);
      room.abandonTimer = null;
    }
    if (wasOffline) {
      const at = this.now();
      this.write(room, 'openSession', () => this.options.db.openSession(room.id, userId, at));
    }
  }

  private write(room: Room, label: string, task: () => Promise<DbResult<unknown>>): void {
    if (!room.persisted) {
      this.options.logger.warn(`skipping ${label}: room was not saved`, { roomId: room.id });
      return;
    }
    void this.options.queue.enqueue(room.id, label, task);
  }

  private emitState(room: Room): void {
    this.safely('onRoomState', () => this.options.onRoomState?.(this.view(room)));
  }

  private safely(label: string, fn: () => void): void {
    try {
      fn();
    } catch (error) {
      this.options.logger.error(`${label} callback threw`, {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  private roomFor(userId: string): Room | undefined {
    const code = this.roomOfUser.get(userId);
    return code ? this.rooms.get(code) : undefined;
  }

  private newPlayer(playerId: string, seat: number, pawn: string | null): PlayerState {
    return { playerId, seat, pawn, sockets: new Set(), bankrupt: false, cash: 0, netWorth: 0 };
  }

  private freeSeat(room: Room): number {
    const taken = new Set([...room.players.values()].map((p) => p.seat));
    let seat = 0;
    while (taken.has(seat)) seat++;
    return seat;
  }

  private connectedCount(room: Room): number {
    let count = 0;
    for (const p of room.players.values()) if (p.sockets.size > 0) count++;
    return count;
  }

  private clearTimers(room: Room): void {
    if (room.timeLimitTimer) clearTimeout(room.timeLimitTimer);
    if (room.abandonTimer) clearTimeout(room.abandonTimer);
    room.timeLimitTimer = null;
    room.abandonTimer = null;
  }

  private view(room: Room): RoomView {
    return {
      roomId: room.id,
      code: room.code,
      status: room.status,
      hostId: room.hostId,
      maxPlayers: room.maxPlayers,
      startedAt: room.startedAt?.toISOString() ?? null,
      players: [...room.players.values()]
        .sort((a, b) => a.seat - b.seat)
        .map((p) => ({
          playerId: p.playerId,
          seat: p.seat,
          pawn: p.pawn,
          connected: p.sockets.size > 0,
          bankrupt: p.bankrupt,
        })),
    };
  }
}
