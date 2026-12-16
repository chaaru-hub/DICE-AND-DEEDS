import type { CreateRoomInput, EndGameInput, GameDb } from '../src/db/gameDb';
import type { DbResult } from '../src/db/retry';
import type { Logger } from '../src/logger';

export type DbMethod = keyof GameDb;
export interface DbCall {
  method: DbMethod;
  args: readonly unknown[];
}

/** Records every call. Methods listed in `failing` report failure; in `throwing` they reject. */
export class FakeGameDb implements GameDb {
  readonly calls: DbCall[] = [];
  readonly failing = new Set<DbMethod>();
  readonly throwing = new Set<DbMethod>();
  /** Code the "database" stores; defaults to the proposed one. */
  storedCode: string | null = null;

  private result<T>(method: DbMethod, args: readonly unknown[], value: T): Promise<DbResult<T>> {
    this.calls.push({ method, args });
    if (this.throwing.has(method)) return Promise.reject(new Error(`${method} exploded`));
    if (this.failing.has(method)) return Promise.resolve({ ok: false, error: { message: `${method} failed` } });
    return Promise.resolve({ ok: true, value });
  }

  methods(): DbMethod[] {
    return this.calls.map((c) => c.method);
  }

  callsTo(method: DbMethod): DbCall[] {
    return this.calls.filter((c) => c.method === method);
  }

  recordLogin(userId: string, at: Date) {
    return this.result('recordLogin', [userId, at], undefined);
  }
  createRoom(input: CreateRoomInput) {
    return this.result('createRoom', [input], { code: this.storedCode ?? input.code });
  }
  addPlayer(roomId: string, playerId: string, seat: number, pawn: string | null, at: Date) {
    return this.result('addPlayer', [roomId, playerId, seat, pawn, at], undefined);
  }
  openSession(roomId: string, playerId: string, at: Date) {
    return this.result('openSession', [roomId, playerId, at], undefined);
  }
  closeSession(roomId: string, playerId: string, at: Date) {
    return this.result('closeSession', [roomId, playerId, at], undefined);
  }
  markLeft(roomId: string, playerId: string, at: Date) {
    return this.result('markLeft', [roomId, playerId, at], undefined);
  }
  startGame(roomId: string, at: Date) {
    return this.result('startGame', [roomId, at], undefined);
  }
  endGame(input: EndGameInput) {
    return this.result('endGame', [input], undefined);
  }
  abandonRoom(roomId: string, at: Date) {
    return this.result('abandonRoom', [roomId, at], undefined);
  }
  abandonOrphanedRooms(at: Date) {
    return this.result('abandonOrphanedRooms', [at], { roomIds: [] as string[] });
  }
}

export interface LogEntry {
  level: 'info' | 'warn' | 'error';
  message: string;
}

export function recordingLogger(): Logger & { entries: LogEntry[] } {
  const entries: LogEntry[] = [];
  return {
    entries,
    info: (message) => entries.push({ level: 'info', message }),
    warn: (message) => entries.push({ level: 'warn', message }),
    error: (message) => entries.push({ level: 'error', message }),
  };
}

export function sequence(prefix: string): () => string {
  let n = 0;
  return () => `${prefix}${++n}`;
}

export function codes(...values: string[]): () => string {
  let i = 0;
  return () => values[Math.min(i++, values.length - 1)] ?? 'ZZZZZZ';
}
