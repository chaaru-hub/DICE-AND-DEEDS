import type { Server as HttpServer } from 'node:http';
import { Server, type Socket } from 'socket.io';
import type {
  Ack,
  ClientToServerEvents,
  CreateRoomPayload,
  GameAction,
  GameEvent,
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
  // Checked and defaulted by cleanSettings() when the room is created.
  if (isRecord(value.settings)) payload.settings = value.settings;
  return payload;
}

function toJoinPayload(value: unknown): JoinRoomPayload {
  if (!isRecord(value)) return { code: '' };
  const payload: JoinRoomPayload = { code: typeof value.code === 'string' ? value.code : '' };
  if (typeof value.pawn === 'string') payload.pawn = value.pawn;
  return payload;
}

const SIMPLE_ACTIONS = ['roll', 'buy', 'decline', 'pay_rent', 'draw_card', 'end_turn', 'pay_fine', 'use_pass', 'bankrupt'] as const;
const SPACE_ACTIONS = ['build', 'sell_building', 'mortgage', 'unmortgage'] as const;

/** Turns whatever the browser sent into a known game action, or null. */
export function toGameAction(value: unknown): GameAction | null {
  if (!isRecord(value) || typeof value.type !== 'string') return null;
  const simple = SIMPLE_ACTIONS.find((t) => t === value.type);
  if (simple) return { type: simple };
  const withSpace = SPACE_ACTIONS.find((t) => t === value.type);
  if (withSpace && typeof value.space === 'number' && Number.isInteger(value.space) && value.space >= 0 && value.space < 40) {
    return { type: withSpace, space: value.space };
  }
  return null;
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

    guard('connect', async () => {
      const current = rooms.connect(userId, socket.id);
      if (!current) {
        socket.emit('room:current', null);
        return;
      }
      await socket.join(channel(current.code));
      // The broadcast inside connect() went out before this socket joined the
      // channel, so send the room (and game) to this socket directly.
      socket.emit('room:current', rooms.getRoom(current.code) ?? current);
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

    socket.on('game:action', (payload: unknown, ack: unknown) =>
      guard('game:action', () => {
        const action = toGameAction(payload);
        reply(ack, action ? rooms.gameAction(userId, action) : { ok: false, error: 'Unknown move.' });
      }, ack),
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
    onGameEvents: (code: string, events: GameEvent[]) => {
      io.to(channel(code)).emit('game:events', { code, events });
    },
    onRoomClosed: (code: string) => {
      io.in(channel(code)).socketsLeave(channel(code));
    },
  };
}
