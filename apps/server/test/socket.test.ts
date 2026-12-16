import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { io as connectClient, type Socket } from 'socket.io-client';
import type { Ack, ClientToServerEvents, GameOverView, RoomView, ServerToClientEvents } from '@dnd/shared';
import { createGameServer, type GameServerHandle } from '../src/app';
import { FakeGameDb, recordingLogger } from './fakes';

type ClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

const tokens: Record<string, string> = { 'token-alice': 'alice', 'token-bob': 'bob' };

let server: GameServerHandle;
let db: FakeGameDb;
let baseUrl: string;
const clients: ClientSocket[] = [];

beforeEach(async () => {
  db = new FakeGameDb();
  server = createGameServer({
    db,
    verifyToken: (token) => Promise.resolve(tokens[token] ?? null),
    clientOrigin: 'http://localhost:5173',
    logger: recordingLogger(),
    roomOptions: { newCode: () => 'ROOMAB' },
  });
  await new Promise<void>((resolve) => server.httpServer.listen(0, resolve));
  baseUrl = `http://localhost:${(server.httpServer.address() as AddressInfo).port}`;
});

afterEach(async () => {
  for (const c of clients.splice(0)) c.disconnect();
  await server.close();
});

function connect(token: string): Promise<ClientSocket> {
  const socket: ClientSocket = connectClient(baseUrl, {
    auth: { token },
    transports: ['websocket'],
    reconnection: false,
    forceNew: true,
  });
  clients.push(socket);
  return new Promise((resolve, reject) => {
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', reject);
  });
}

function next<E extends keyof ServerToClientEvents>(
  socket: ClientSocket,
  event: E,
  match: (payload: Parameters<ServerToClientEvents[E]>[0]) => boolean = () => true,
): Promise<Parameters<ServerToClientEvents[E]>[0]> {
  return new Promise((resolve) => {
    const handler = (payload: Parameters<ServerToClientEvents[E]>[0]) => {
      if (!match(payload)) return;
      socket.off(event, handler as never);
      resolve(payload);
    };
    socket.on(event, handler as never);
  });
}

const until = async (check: () => boolean) => {
  for (let i = 0; i < 100 && !check(); i++) await new Promise((r) => setTimeout(r, 10));
  expect(check()).toBe(true);
};

describe('socket server', () => {
  it('tells a newly connected player they are in no room', async () => {
    const socket: ClientSocket = connectClient(baseUrl, { auth: { token: 'token-alice' }, transports: ['websocket'], reconnection: false, forceNew: true });
    clients.push(socket);
    expect(await new Promise((resolve) => socket.once('room:current', resolve))).toBeNull();
  });

  it('rejects a connection without a valid token', async () => {
    await expect(connect('wrong')).rejects.toThrow('unauthorized');
  });

  it('runs create → join → start → disconnect → reconnect → game over', async () => {
    const alice = await connect('token-alice');
    const bob = await connect('token-bob');

    const created: Ack<RoomView> = await alice.emitWithAck('room:create', { maxPlayers: 4 });
    expect(created.ok && created.data.code).toBe('ROOMAB');

    const aliceSeesBob = next(alice, 'room:state', (r) => r.players.length === 2);
    const joined = await bob.emitWithAck('room:join', { code: 'roomab' });
    expect(joined.ok).toBe(true);
    await aliceSeesBob;

    expect((await bob.emitWithAck('game:start')).ok).toBe(false);
    const started = await alice.emitWithAck('game:start');
    expect(started.ok && started.data.status).toBe('playing');

    // Bob drops and comes back.
    const aliceSeesBobOffline = next(alice, 'room:state', (r) => r.players.some((p) => p.playerId === 'bob' && !p.connected));
    bob.disconnect();
    await aliceSeesBobOffline;
    const bobAgainSocket = connectClient(baseUrl, { auth: { token: 'token-bob' }, transports: ['websocket'], reconnection: false, forceNew: true }) as ClientSocket;
    clients.push(bobAgainSocket);
    // The reconnecting player is sent the running game straight away.
    const bobGetsGame = new Promise<RoomView | null>((resolve) => bobAgainSocket.once('room:current', resolve));
    const back = await next(alice, 'room:state', (r) => r.players.every((p) => p.connected));
    expect(back.status).toBe('playing');
    expect(await bobGetsGame).toMatchObject({ code: 'ROOMAB', status: 'playing' });
    const bobAgain = bobAgainSocket;

    const overForAlice = next(alice, 'game:over');
    const overForBob = next(bobAgain, 'game:over');
    expect((await bobAgain.emitWithAck('game:resign')).ok).toBe(true);
    const [result]: GameOverView[] = await Promise.all([overForAlice, overForBob]);
    expect(result).toMatchObject({ code: 'ROOMAB', winnerId: 'alice', reason: 'last_player_standing' });

    await server.queue.drain();
    await until(() => db.methods().includes('endGame'));
    const bobSessions = db.calls.filter((c) => c.args[1] === 'bob').map((c) => c.method);
    expect(bobSessions).toEqual(['addPlayer', 'openSession', 'closeSession', 'openSession']);
    expect(db.methods()).toEqual(expect.arrayContaining(['createRoom', 'startGame', 'endGame']));
  });

  it('plays a move over the socket and broadcasts the board and events', async () => {
    const alice = await connect('token-alice');
    const bob = await connect('token-bob');
    await alice.emitWithAck('room:create', {});
    await bob.emitWithAck('room:join', { code: 'ROOMAB' });
    await alice.emitWithAck('game:start');

    const notYours: Ack<null> = await bob.emitWithAck('game:action', { type: 'roll' });
    expect(notYours).toEqual({ ok: false, error: 'It is not your turn.' });
    const junk: Ack<null> = await alice.emitWithAck('game:action', { type: 'win_game' } as never);
    expect(junk).toEqual({ ok: false, error: 'Unknown move.' });

    const bobSees = next(bob, 'game:events', (p) => p.events.some((e) => e.type === 'rolled'));
    const bobBoard = next(bob, 'room:state', (r) => r.game?.dice !== null);
    expect((await alice.emitWithAck('game:action', { type: 'roll' })).ok).toBe(true);
    const { events } = await bobSees;
    expect(events[0]).toMatchObject({ type: 'rolled', playerId: 'alice' });
    const board = await bobBoard;
    expect(board.game?.players.find((p) => p.id === 'alice')?.position).toBeGreaterThan(0);
  });

  it('creates a room with the settings sent from the browser', async () => {
    const alice = await connect('token-alice');
    const res: Ack<RoomView> = await alice.emitWithAck('room:create', {
      maxPlayers: 3,
      settings: { name: "Alice's table", startingCash: 20000, turnTimerSec: 90, doubleSalaryOnStart: true },
    });
    expect(res.ok && res.data.settings).toMatchObject({ name: "Alice's table", startingCash: 20000, turnTimerSec: 90, doubleSalaryOnStart: true });
    expect(res.ok && res.data.maxPlayers).toBe(3);
  });

  it('survives garbage payloads and missing acks', async () => {
    const alice = await connect('token-alice');
    const raw = alice as unknown as { emit: (event: string, ...args: unknown[]) => void };
    raw.emit('room:join', 'not-an-object');
    raw.emit('room:create', null);
    const res: Ack<RoomView> = await alice.emitWithAck('room:join', { code: 'NOROOM' });
    expect(res).toEqual({ ok: false, error: 'Room not found.' });
  });
});

describe('POST /api/login', () => {
  it('records the login for a valid token', async () => {
    const res = await fetch(`${baseUrl}/api/login`, {
      method: 'POST',
      headers: { authorization: 'Bearer token-alice' },
    });
    expect(res.status).toBe(204);
    expect(db.callsTo('recordLogin')[0]?.args[0]).toBe('alice');
  });

  it('refuses a request without a valid token', async () => {
    const res = await fetch(`${baseUrl}/api/login`, { method: 'POST' });
    expect(res.status).toBe(401);
    expect(db.callsTo('recordLogin')).toHaveLength(0);
  });
});
