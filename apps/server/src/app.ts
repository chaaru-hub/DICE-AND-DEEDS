import { createServer, type Server as HttpServer } from 'node:http';
import type { TokenVerifier } from './auth';
import type { GameDb } from './db/gameDb';
import { WriteQueue } from './db/writeQueue';
import { RoomManager, type RoomManagerOptions } from './game/roomManager';
import { createHttpApp } from './http';
import type { Logger } from './logger';
import { attachSocketServer, broadcastTo, type GameServer } from './socket';

export interface GameServerOptions {
  db: GameDb;
  verifyToken: TokenVerifier;
  clientOrigin: string;
  logger: Logger;
  gameTimeLimitMs?: number;
  roomOptions?: Partial<
    Pick<RoomManagerOptions, 'now' | 'newId' | 'newCode' | 'emptyWaitingRoomGraceMs' | 'rng' | 'turnTimeoutMs' | 'offlineTurnTimeoutMs' | 'lookupUsername'>
  >;
}

export interface GameServerHandle {
  httpServer: HttpServer;
  io: GameServer;
  rooms: RoomManager;
  queue: WriteQueue;
  close(): Promise<void>;
}

export function createGameServer(options: GameServerOptions): GameServerHandle {
  const { db, verifyToken, clientOrigin, logger } = options;
  const queue = new WriteQueue(logger);
  const httpServer = createServer(createHttpApp({ db, verifyToken, clientOrigin, logger }));

  // RoomManager broadcasts through io, and io handlers call RoomManager.
  let broadcast: ReturnType<typeof broadcastTo> | null = null;
  const rooms = new RoomManager({
    db,
    queue,
    logger,
    ...options.roomOptions,
    ...(options.gameTimeLimitMs !== undefined ? { gameTimeLimitMs: options.gameTimeLimitMs } : {}),
    onRoomState: (room) => broadcast?.onRoomState(room),
    onGameOver: (result) => broadcast?.onGameOver(result),
    onGameEvents: (code, events) => broadcast?.onGameEvents(code, events),
    onRoomClosed: (code) => broadcast?.onRoomClosed(code),
  });
  const io = attachSocketServer(httpServer, { rooms, verifyToken, clientOrigin, logger });
  broadcast = broadcastTo(io);

  return {
    httpServer,
    io,
    rooms,
    queue,
    async close() {
      rooms.shutdown();
      await new Promise<void>((resolve) => io.close(() => resolve()));
      await queue.drain();
    },
  };
}
