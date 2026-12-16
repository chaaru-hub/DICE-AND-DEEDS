import type { Server as HttpServer } from 'node:http';
import { Server, type Socket } from 'socket.io';
import type {
  Ack,
  ClientToServerEvents,
  CreateRoomPayload,
  GameOverView,
  JoinRoomPayload,
  RoomView,
  ServerToClientEvents,
} from '@dnd/shared';
import type { TokenVerifier } from './auth';
import type { RoomManager } from './game/roomManager';
import type { Logger } from './logger';

type InterServerEvents = Record<string, never>;
interface SocketData {
  userId: string;
}

export type GameServer = Server<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData>;
type GameSocket = Socket<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData>;

export interface SocketOptions {
  rooms: RoomManager;
  verifyToken: TokenVerifier;
  clientOrigin: string;
  logger: Logger;
}

const channel = (code: string) => `room:${code}`;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function toCreatePayload(value: unknown): CreateRoomPayload {
  if (!isRecord(value)) return {};
  const payload: CreateRoomPayload = {};
  if (typeof value.maxPlayers === 'number') payload.maxPlayers = value.maxPlayers;
  if (typeof value.pawn === 'string') payload.pawn = value.pawn;
  return payload;
}

function toJoinPayload(value: unknown): JoinRoomPayload {
  if (!isRecord(value)) return { code: '' };
  const payload: JoinRoomPayload = { code: typeof value.code === 'string' ? value.code : '' };
  if (typeof value.pawn === 'string') payload.pawn = value.pawn;
  return payload;
}

/** Clients are untrusted: the ack may be missing or not a function. */
function reply<T>(ack: unknown, response: Ack<T>): void {
  if (typeof ack === 'function') (ack as (res: Ack<T>) => void)(response);
}

export function attachSocketServer(httpServer: HttpServer, options: SocketOptions): GameServer {
  const { rooms, verifyToken, logger } = options;
  const io: GameServer = new Server(httpServer, {
    cors: { origin: options.clientOrigin, credentials: true },
  });

  io.use((socket, next) => {
    const auth: unknown = socket.handshake.auth;
    const token = isRecord(auth) && typeof auth.token === 'string' ? auth.token : '';
    verifyToken(token)
      .then((userId) => {
        if (!userId) {
          next(new Error('unauthorized'));
          return;
        }
        socket.data.userId = userId;
        next();
      })
      .catch(() => next(new Error('unauthorized')));
  });

  io.on('connection', (socket: GameSocket) => {
    const { userId } = socket.data;

    const guard = (event: string, handler: () => void | Promise<void>, ack?: unknown) => {
      Promise.resolve()
        .then(handler)
        .catch((error: unknown) => {
          logger.error(`socket handler ${event} threw`, {
            userId,
            error: error instanceof Error ? error.message : String(error),
          });
          reply(ack, { ok: false, error: 'Something went wrong.' });
        });
    };

    guard('connect', () => {
      const current = rooms.connect(userId, socket.id);
      if (current) void socket.join(channel(current.code));
    });

    socket.on('room:create', (payload: unknown, ack: unknown) =>
      guard('room:create', async () => {
        const result = await rooms.createRoom(userId, socket.id, toCreatePayload(payload));
        if (result.ok) await socket.join(channel(result.data.code));
        reply(ack, result);
      }, ack),
    );

    socket.on('room:join', (payload: unknown, ack: unknown) =>
      guard('room:join', async () => {
        const result = rooms.joinRoom(userId, socket.id, toJoinPayload(payload));
        if (result.ok) await socket.join(channel(result.data.code));
        reply(ack, result);
      }, ack),
    );

    socket.on('room:leave', (ack: unknown) =>
      guard('room:leave', async () => {
        const code = rooms.roomCodeOf(userId);
        const result = rooms.leaveRoom(userId);
        if (code) {
          // Every tab of this user leaves the channel.
          for (const s of await io.in(channel(code)).fetchSockets()) {
            if (s.data.userId === userId) s.leave(channel(code));
          }
        }
        reply(ack, result);
      }, ack),
    );

    socket.on('game:start', (ack: unknown) =>
      guard('game:start', () => reply(ack, rooms.startGame(userId)), ack),
    );

    socket.on('game:resign', (ack: unknown) =>
      guard('game:resign', () => reply(ack, rooms.resign(userId)), ack),
    );

    socket.on('disconnect', () => guard('disconnect', () => rooms.disconnect(userId, socket.id)));
  });

  return io;
}

/** Wires RoomManager callbacks to Socket.io broadcasts. */
export function broadcastTo(io: GameServer) {
  return {
    onRoomState: (room: RoomView) => {
      io.to(channel(room.code)).emit('room:state', room);
    },
    onGameOver: (result: GameOverView) => {
      io.to(channel(result.code)).emit('game:over', result);
    },
    onRoomClosed: (code: string) => {
      io.in(channel(code)).socketsLeave(channel(code));
    },
  };
}
