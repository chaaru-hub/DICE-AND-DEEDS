import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type {
  Ack,
  ClientToServerEvents,
  CreateRoomPayload,
  GameAction,
  GameEvent,
  GameOverView,
  RoomView,
  ServerToClientEvents,
} from '@dnd/shared';
import { gameServerUrl } from '../lib/supabase';

type GameSocket = Socket<ServerToClientEvents, ClientToServerEvents>;
export type Connection = 'connecting' | 'online' | 'offline' | 'unauthorized';

export interface LoggedEvent {
  id: number;
  event: GameEvent;
}

export interface GameClient {
  connection: Connection;
  /** True once the server has said which room (if any) we are in. */
  ready: boolean;
  room: RoomView | null;
  /** Every event this session, newest last (capped). */
  log: LoggedEvent[];
  /** The latest batch, for animation. */
  latest: LoggedEvent[];
  gameOver: GameOverView | null;
  createRoom: (payload: CreateRoomPayload) => Promise<Ack<RoomView>>;
  joinRoom: (code: string, pawn?: string) => Promise<Ack<RoomView>>;
  leaveRoom: () => Promise<Ack<null>>;
  startGame: () => Promise<Ack<RoomView>>;
  resign: () => Promise<Ack<null>>;
  act: (action: GameAction) => Promise<Ack<null>>;
  clearGameOver: () => void;
}

const LOG_LIMIT = 300;
const offline = <T>(): Ack<T> => ({ ok: false, error: 'Not connected to the game server.' });

/** One Socket.io connection to the game server, for the signed-in player. */
export function useGame(token: string | null): GameClient {
  const socketRef = useRef<GameSocket | null>(null);
  const tokenRef = useRef(token);
  tokenRef.current = token;
  const nextId = useRef(1);
  const [connection, setConnection] = useState<Connection>('connecting');
  const [room, setRoom] = useState<RoomView | null>(null);
  const [ready, setReady] = useState(false);
  const [log, setLog] = useState<LoggedEvent[]>([]);
  const [latest, setLatest] = useState<LoggedEvent[]>([]);
  const [gameOver, setGameOver] = useState<GameOverView | null>(null);

  useEffect(() => {
    if (!token) return;
    const socket: GameSocket = io(gameServerUrl, {
      // A function, so reconnects use the latest (refreshed) token.
      auth: (cb) => cb({ token: tokenRef.current ?? '' }),
      transports: ['websocket'],
    });
    socketRef.current = socket;
    setConnection('connecting');

    socket.on('connect', () => setConnection('online'));
    socket.on('disconnect', () => setConnection('offline'));
    socket.on('connect_error', (error) => setConnection(error.message === 'unauthorized' ? 'unauthorized' : 'offline'));
    socket.on('room:current', (current) => {
      setRoom(current && current.status !== 'abandoned' ? current : null);
      setReady(true);
    });
    socket.on('room:state', (next) => {
      setRoom(next);
      if (next.status === 'abandoned') setRoom(null);
    });
    socket.on('game:events', ({ events }) => {
      const batch = events.map((event) => ({ id: nextId.current++, event }));
      setLatest(batch);
      setLog((prev) => [...prev, ...batch].slice(-LOG_LIMIT));
    });
    socket.on('game:over', (result) => {
      setGameOver(result);
      setRoom((r) => (r && r.code === result.code ? { ...r, status: 'finished' } : r));
    });

    return () => {
      socket.removeAllListeners();
      socket.disconnect();
      socketRef.current = null;
    };
  }, [token]);

  const call = useCallback(async <T,>(fn: (s: GameSocket) => Promise<Ack<T>>): Promise<Ack<T>> => {
    const socket = socketRef.current;
    if (!socket?.connected) return offline<T>();
    try {
      return await fn(socket.timeout(10_000));
    } catch {
      return { ok: false, error: 'The game server did not answer. Try again.' };
    }
  }, []);

  const adopt = (res: Ack<RoomView>) => {
    if (res.ok) {
      setRoom(res.data);
      setLog([]);
      setLatest([]);
      setGameOver(null);
    }
    return res;
  };

  return {
    connection,
    ready,
    room,
    log,
    latest,
    gameOver,
    createRoom: async (payload) => adopt(await call((s) => s.emitWithAck('room:create', payload))),
    joinRoom: async (code, pawn) => adopt(await call((s) => s.emitWithAck('room:join', pawn ? { code, pawn } : { code }))),
    leaveRoom: async () => {
      const res = await call((s) => s.emitWithAck('room:leave'));
      // If leaving ended the game, keep the room so the results can show names;
      // "Back to the lobby" clears it.
      if (res.ok) setRoom((r) => (r?.status === 'finished' ? r : null));
      return res;
    },
    startGame: () => call((s) => s.emitWithAck('game:start')),
    resign: () => call((s) => s.emitWithAck('game:resign')),
    act: (action) => call((s) => s.emitWithAck('game:action', action)),
    clearGameOver: () => {
      setGameOver(null);
      setRoom(null);
    },
  };
}
