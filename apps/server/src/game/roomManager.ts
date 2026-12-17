import { randomInt, randomUUID } from 'node:crypto';
import {
  MAX_PLAYERS,
  MIN_PLAYERS,
  cleanSettings,
  PLAY_SECONDS,
  ROLL_SECONDS,
  cashPerPlayer,
  rulesOf,
  toView,
  type RoomSettings,
  type Ack,
  type CreateRoomPayload,
  type EndReason,
  type GameAction,
  type GameEvent,
  type GameOverView,
  type GameState,
  type JoinRoomPayload,
  type PlayerResult,
  type RoomStatus,
  type RoomView,
} from '@dnd/shared';
import { applyAction, autoAct, endOnTime, netWorth, newGame, resign as resignInGame, type EngineResult, type Rng } from './engine';
import { randomRoomCode, type GameDb } from '../db/gameDb';
import type { DbResult } from '../db/retry';
import type { WriteQueue } from '../db/writeQueue';
import type { Logger } from '../logger';

interface PlayerState {
  playerId: string;
  seat: number;
  pawn: string | null;
  username: string | null;
  sockets: Set<string>;
  bankrupt: boolean;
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
  /** Rent each player has received, for the game-over screen. */
  rentReceived: Record<string, number>;
  timeLimitTimer: ReturnType<typeof setTimeout> | null;
  abandonTimer: ReturnType<typeof setTimeout> | null;
  /** Plays the current turn if the player takes too long. */
  turnTimer: ReturnType<typeof setTimeout> | null;
  /** Epoch ms when the current turn will be played automatically. */
  turnDeadline: number | null;
  /** Whose turn the running timer is for. */
  timerPlayer: string | null;
  /** Which part of the turn: 10 s to roll, then 40 s to play. */
  timerStage: 'roll' | 'play' | null;
  /** Epoch ms when the game ends on time. */
  gameEndsAt: number | null;
  game: GameState | null;
  settings: RoomSettings;
}

export interface RoomManagerOptions {
  db: GameDb;
  queue: WriteQueue;
  logger: Logger;
  now?: () => Date;
  newId?: () => string;
  newCode?: () => string;
  /** Overrides the room's own game length (1 or 2 hours); for tests. 0 or unset uses the room's. */
  gameTimeLimitMs?: number;
  /** How long a waiting room with nobody connected survives. */
  emptyWaitingRoomGraceMs?: number;
  /** Dice and shuffles. Defaults to crypto randomness. */
  rng?: Rng;
  /** Time a disconnected player has before their turn is played for them. */
  offlineTurnTimeoutMs?: number;
  /** Finds a player's username to show in the room. */
  lookupUsername?: (playerId: string) => Promise<string | null>;
  onRoomState?: (room: RoomView) => void;
  onGameEvents?: (code: string, events: GameEvent[]) => void;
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
  private readonly rng: Rng;
  private readonly offlineTurnTimeoutMs: number;

  constructor(private readonly options: RoomManagerOptions) {
    this.now = options.now ?? (() => new Date());
    this.newId = options.newId ?? randomUUID;
    this.newCode = options.newCode ?? randomRoomCode;
    this.gameTimeLimitMs = options.gameTimeLimitMs ?? 0;
    this.graceMs = options.emptyWaitingRoomGraceMs ?? 60_000;
    this.rng = options.rng ?? (() => randomInt(0, 2 ** 32) / 2 ** 32);
    this.offlineTurnTimeoutMs = options.offlineTurnTimeoutMs ?? 20_000;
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
        rentReceived: {},
        timeLimitTimer: null,
        abandonTimer: null,
        turnTimer: null,
        turnDeadline: null,
        timerPlayer: null,
        timerStage: null,
        gameEndsAt: null,
        game: null,
        settings: cleanSettings(payload.settings),
      };
      room.players.set(userId, this.newPlayer(userId, 0, pawn));
      this.rooms.set(code, room);
      this.loadUsername(room, userId);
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
    this.loadUsername(room, userId);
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
      if (room.game) this.commit(room, resignInGame(room.game, userId, this.rng));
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
    if (room.game?.current === userId) this.armTurnTimer(room, true); // back online: full time again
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
      if (room.game?.current === userId) this.armTurnTimer(room, true); // offline: shorter deadline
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
    room.game = newGame(
      [...room.players.values()].map((p) => ({ id: p.playerId, seat: p.seat, pawn: p.pawn })),
      this.rng,
      { startingCash: cashPerPlayer(room.settings.totalCash, room.players.size), ...rulesOf(room.settings) },
    );
    this.write(room, 'startGame', () => this.options.db.startGame(room.id, at));

    // The game runs for the room's 1 or 2 hours; then the richest player wins.
    const limitMs = this.gameTimeLimitMs > 0 ? this.gameTimeLimitMs : room.settings.gameMinutes * 60_000;
    room.gameEndsAt = Date.now() + limitMs;
    room.timeLimitTimer = setTimeout(() => {
      room.timeLimitTimer = null;
      this.finish(room, 'time_limit');
    }, limitMs);
    this.armTurnTimer(room);
    this.emitState(room);
    this.emitEvents(room, [{ type: 'turn', playerId: room.game.current }]);
    return ok(this.view(room));
  }

  resign(userId: string): Ack<null> {
    const room = this.roomFor(userId);
    if (!room || room.status !== 'playing' || !room.game) return err('You are not in a running game.');
    this.commit(room, resignInGame(room.game, userId, this.rng));
    return ok(null);
  }

  /** A move in the game, checked against the rules. */
  gameAction(userId: string, action: GameAction): Ack<null> {
    const room = this.roomFor(userId);
    if (!room || room.status !== 'playing' || !room.game) return err('You are not in a running game.');
    const result = applyAction(room.game, userId, action, this.rng);
    if (!result.ok) return err(result.error);
    this.commit(room, result);
    return ok(null);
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
    if (reason === 'time_limit' && room.game && room.game.phase !== 'over') {
      const ended = endOnTime(room.game);
      room.game = ended.state;
      this.emitEvents(room, ended.events);
    }
    const game = room.game;
    const worth = (id: string) => (game ? netWorth(game, id) : 0);
    const cashOf = (id: string) => game?.players.find((p) => p.id === id)?.cash ?? 0;

    const players = [...room.players.values()];
    const alive = players
      .filter((p) => !p.bankrupt)
      .sort((a, b) => worth(b.playerId) - worth(a.playerId) || a.seat - b.seat);
    const outLastFirst = [...room.bankruptOrder]
      .reverse()
      .map((id) => room.players.get(id))
      .filter((p): p is PlayerState => p !== undefined);
    const ranking = [...alive, ...outLastFirst];

    const winnerId = ranking[0]?.playerId ?? null;
    const results: PlayerResult[] = ranking.map((p, index) => ({
      player_id: p.playerId,
      final_cash: p.bankrupt ? 0 : cashOf(p.playerId),
      final_net_worth: p.bankrupt ? 0 : worth(p.playerId),
      placement: index + 1,
      is_winner: p.playerId === winnerId,
      is_bankrupt: p.bankrupt,
    }));

    const turnCount = room.turnCount;
    this.write(room, 'endGame', () =>
      this.options.db.endGame({ roomId: room.id, winnerId, reason, results, turnCount }),
    );

    this.emitState(room);
    const over: GameOverView = {
      code: room.code,
      winnerId,
      reason,
      results,
      players: players.map((p) => ({ playerId: p.playerId, username: p.username, seat: p.seat, pawn: p.pawn })),
      game: game ? toView(game) : null,
      turns: game?.turn ?? turnCount,
      durationSeconds: room.startedAt ? Math.max(0, Math.round((this.now().getTime() - room.startedAt.getTime()) / 1000)) : 0,
      rentReceived: { ...room.rentReceived },
    };
    this.safely('onGameOver', () => this.options.onGameOver?.(over));
    this.close(room);
  }

  /** Applies an engine result: store the state, track bankruptcies, broadcast, end the game if over. */
  private commit(room: Room, result: EngineResult): void {
    if (!result.ok) {
      this.options.logger.warn('engine refused a system move', { roomId: room.id, error: result.error });
      return;
    }
    room.game = result.state;
    for (const event of result.events) {
      if (event.type === 'turn') room.turnCount += 1;
      if (event.type === 'paid' && event.to && event.reason.startsWith('Rent for')) {
        room.rentReceived[event.to] = (room.rentReceived[event.to] ?? 0) + event.amount;
      }
      if (event.type === 'bankrupt') {
        const player = room.players.get(event.playerId);
        if (player && !player.bankrupt) {
          player.bankrupt = true;
          room.bankruptOrder.push(event.playerId);
        }
      }
    }
    this.emitEvents(room, result.events);
    if (room.game.phase === 'over') {
      this.finish(room, 'last_player_standing');
      return;
    }
    this.armTurnTimer(room); // before the broadcast, so it carries the deadline
    this.emitState(room);
  }

  /** Fills in the player's username in the background; the room shows it once known. */
  private loadUsername(room: Room, playerId: string): void {
    const lookup = this.options.lookupUsername;
    if (!lookup) return;
    lookup(playerId).then(
      (username) => {
        const player = room.players.get(playerId);
        if (!player || !username) return;
        player.username = username;
        if (this.rooms.get(room.code) === room) this.emitState(room);
      },
      (error: unknown) =>
        this.options.logger.warn('username lookup failed', { playerId, error: error instanceof Error ? error.message : String(error) }),
    );
  }

  private emitEvents(room: Room, events: GameEvent[]): void {
    if (events.length === 0) return;
    this.safely('onGameEvents', () => this.options.onGameEvents?.(room.code, events));
  }

  /**
   * Every turn has two deadlines: 10 seconds to roll, then 40 seconds to play
   * the rest of the turn. A deadline is kept while the player acts within the
   * same stage, and set again when the stage or the player changes, or
   * (force) when the player connects or drops. A disconnected player gets the
   * shorter offline deadline.
   */
  private armTurnTimer(room: Room, force = false): void {
    const game = room.game;
    const turnOf = game?.current ?? null;
    const stage: 'roll' | 'play' = game?.phase === 'roll' ? 'roll' : 'play';
    if (!force && room.turnTimer && room.timerPlayer === turnOf && room.timerStage === stage && game?.phase !== 'over') return;
    room.timerPlayer = turnOf;
    room.timerStage = stage;
    if (room.turnTimer) clearTimeout(room.turnTimer);
    room.turnTimer = null;
    room.turnDeadline = null;
    if (room.status !== 'playing' || !game || game.phase === 'over') {
      room.timerStage = null;
      return;
    }
    const current = room.players.get(game.current);
    const online = (current?.sockets.size ?? 0) > 0;
    const stageMs = (stage === 'roll' ? ROLL_SECONDS : PLAY_SECONDS) * 1000;
    const ms = online ? stageMs : Math.min(stageMs, this.offlineTurnTimeoutMs);
    room.turnDeadline = Date.now() + ms;
    room.turnTimer = setTimeout(() => {
      room.turnTimer = null;
      room.turnDeadline = null;
      if (stage === 'roll') this.rollForAbsent(room);
      else this.playForAbsent(room);
    }, ms);
  }

  /** Out of time to roll: the dice are rolled for the player, who then has the 40 seconds to play. */
  private rollForAbsent(room: Room): void {
    const game = room.game;
    if (room.status !== 'playing' || !game || game.phase !== 'roll') return;
    const result = autoAct(game, this.rng);
    if (!result.ok) return;
    this.commit(room, result);
    // Still in the roll stage (e.g. stayed in PAUSE): start its clock again.
    if (room.status === 'playing' && room.game?.phase === 'roll' && room.game.current === game.current) this.armTurnTimer(room, true);
  }

  private playForAbsent(room: Room): void {
    const game = room.game;
    if (room.status !== 'playing' || !game) return;
    const who = game.current;
    // Finish this player's whole turn, but never loop forever.
    for (let step = 0; step < 30; step++) {
      const state = room.game;
      if (room.status !== 'playing' || !state || state.current !== who || state.phase === 'over') return;
      const result = autoAct(state, this.rng);
      if (!result.ok) return;
      this.commit(room, result);
    }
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
    return { playerId, seat, pawn, username: null, sockets: new Set(), bankrupt: false };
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
    if (room.turnTimer) clearTimeout(room.turnTimer);
    room.timeLimitTimer = null;
    room.abandonTimer = null;
    room.turnTimer = null;
  }

  private view(room: Room): RoomView {
    return {
      roomId: room.id,
      code: room.code,
      status: room.status,
      hostId: room.hostId,
      maxPlayers: room.maxPlayers,
      startedAt: room.startedAt?.toISOString() ?? null,
      game: room.game ? toView(room.game) : null,
      settings: room.settings,
      turnDeadline: room.turnDeadline,
      turnStage: room.turnDeadline ? room.timerStage : null,
      gameEndsAt: room.status === 'playing' ? room.gameEndsAt : null,
      players: [...room.players.values()]
        .sort((a, b) => a.seat - b.seat)
        .map((p) => ({
          playerId: p.playerId,
          seat: p.seat,
          pawn: p.pawn,
          username: p.username,
          connected: p.sockets.size > 0,
          bankrupt: p.bankrupt,
        })),
    };
  }
}
