import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GameOverView } from '@dnd/shared';
import type { EndGameInput } from '../src/db/gameDb';
import { WriteQueue } from '../src/db/writeQueue';
import { RoomManager, type RoomManagerOptions } from '../src/game/roomManager';
import { codes, FakeGameDb, recordingLogger, sequence } from './fakes';

function setup(overrides: Partial<RoomManagerOptions> = {}) {
  const db = new FakeGameDb();
  const logger = recordingLogger();
  const queue = new WriteQueue(logger);
  let clock = new Date('2026-12-16T10:00:00.000Z').getTime();
  const gameOvers: GameOverView[] = [];
  const closed: string[] = [];
  const rooms = new RoomManager({
    db,
    queue,
    logger,
    now: () => new Date(clock),
    newId: sequence('room-'),
    newCode: codes('AAAAAA', 'BBBBBB', 'CCCCCC'),
    emptyWaitingRoomGraceMs: 1000,
    onGameOver: (r) => gameOvers.push(r),
    onRoomClosed: (c) => closed.push(c),
    ...overrides,
  });
  const tick = (ms: number) => {
    clock += ms;
  };
  return { db, logger, queue, rooms, gameOvers, closed, tick };
}

/** alice hosts AAAAAA, bob and carol join, and alice starts the game. */
async function startedGame(overrides: Partial<RoomManagerOptions> = {}) {
  const ctx = setup(overrides);
  await ctx.rooms.createRoom('alice', 's-alice', { pawn: 'hat' });
  ctx.rooms.joinRoom('bob', 's-bob', { code: 'AAAAAA' });
  ctx.rooms.joinRoom('carol', 's-carol', { code: 'aaaaaa' });
  const started = ctx.rooms.startGame('alice');
  expect(started.ok).toBe(true);
  return ctx;
}

afterEach(() => {
  vi.useRealTimers();
});

describe('RoomManager lobby', () => {
  it('createRoom saves the room and opens a session for the host', async () => {
    const { rooms, db, queue } = setup();
    const result = await rooms.createRoom('alice', 's1', { maxPlayers: 4, pawn: ' hat ' });
    await queue.drain();

    expect(result.ok && result.data).toMatchObject({ code: 'AAAAAA', hostId: 'alice', status: 'waiting', maxPlayers: 4 });
    expect(db.methods()).toEqual(['createRoom', 'openSession']);
    expect(db.callsTo('createRoom')[0]?.args[0]).toMatchObject({ roomId: 'room-1', hostId: 'alice', pawn: 'hat' });
  });

  it('uses the code the database stored', async () => {
    const { rooms, db } = setup();
    db.storedCode = 'QWERTY';
    const result = await rooms.createRoom('alice', 's1', {});
    expect(result.ok && result.data.code).toBe('QWERTY');
    expect(rooms.getRoom('QWERTY')).not.toBeNull();
  });

  it('rejects bad max players and a second room for the same user', async () => {
    const { rooms } = setup();
    expect((await rooms.createRoom('alice', 's1', { maxPlayers: 9 })).ok).toBe(false);
    expect((await rooms.createRoom('alice', 's1', {})).ok).toBe(true);
    expect((await rooms.createRoom('alice', 's1', {})).ok).toBe(false);
  });

  it('joinRoom adds the player then opens their session, in order', async () => {
    const { rooms, db, queue } = setup();
    await rooms.createRoom('alice', 's1', {});
    const joined = rooms.joinRoom('bob', 's2', { code: 'aaaaaa', pawn: 'dog' });
    await queue.drain();

    expect(joined.ok && joined.data.players.map((p) => [p.playerId, p.seat])).toEqual([
      ['alice', 0],
      ['bob', 1],
    ]);
    expect(db.methods()).toEqual(['createRoom', 'openSession', 'addPlayer', 'openSession']);
  });

  it('rejects unknown rooms, full rooms and started games', async () => {
    const { rooms } = setup();
    expect(rooms.joinRoom('bob', 's2', { code: 'NOPE' }).ok).toBe(false);
    await rooms.createRoom('alice', 's1', { maxPlayers: 2 });
    expect(rooms.joinRoom('bob', 's2', { code: 'AAAAAA' }).ok).toBe(true);
    expect(rooms.joinRoom('carol', 's3', { code: 'AAAAAA' })).toEqual({ ok: false, error: 'Room is full.' });
    rooms.startGame('alice');
    expect(rooms.joinRoom('dave', 's4', { code: 'AAAAAA' }).ok).toBe(false);
  });

  it('host leaving a waiting room with nobody else abandons it', async () => {
    const { rooms, db, queue, closed } = setup();
    await rooms.createRoom('alice', 's1', {});
    expect(rooms.leaveRoom('alice').ok).toBe(true);
    await queue.drain();

    expect(db.methods()).toEqual(['createRoom', 'openSession', 'markLeft', 'abandonRoom']);
    expect(rooms.getRoom('AAAAAA')).toBeNull();
    expect(rooms.roomCodeOf('alice')).toBeNull();
    expect(closed).toEqual(['AAAAAA']);
  });

  it('host leaving with others present hands the room over instead', async () => {
    const { rooms, db, queue } = setup();
    await rooms.createRoom('alice', 's1', {});
    rooms.joinRoom('bob', 's2', { code: 'AAAAAA' });
    rooms.leaveRoom('alice');
    await queue.drain();

    expect(rooms.getRoom('AAAAAA')?.hostId).toBe('bob');
    expect(db.methods()).not.toContain('abandonRoom');
  });

  it('a waiting room nobody is connected to is abandoned after the grace period', async () => {
    vi.useFakeTimers();
    const { rooms, db, queue } = setup();
    await rooms.createRoom('alice', 's1', {});
    rooms.disconnect('alice', 's1');
    vi.advanceTimersByTime(999);
    expect(rooms.getRoom('AAAAAA')).not.toBeNull();
    vi.advanceTimersByTime(1);
    await vi.runAllTimersAsync();
    await queue.drain();

    expect(rooms.getRoom('AAAAAA')).toBeNull();
    expect(db.methods()).toEqual(['createRoom', 'openSession', 'closeSession', 'abandonRoom']);
  });

  it('reconnecting inside the grace period keeps the room', async () => {
    vi.useFakeTimers();
    const { rooms } = setup();
    await rooms.createRoom('alice', 's1', {});
    rooms.disconnect('alice', 's1');
    vi.advanceTimersByTime(500);
    expect(rooms.connect('alice', 's1b')?.code).toBe('AAAAAA');
    vi.advanceTimersByTime(5000);
    expect(rooms.getRoom('AAAAAA')).not.toBeNull();
  });
});

describe('RoomManager sessions', () => {
  it('disconnect closes the session and reconnect opens a new one', async () => {
    const { rooms, db, queue, tick } = await startedGame();
    tick(60_000);
    rooms.disconnect('bob', 's-bob');
    tick(30_000);
    const view = rooms.connect('bob', 's-bob-2');
    await queue.drain();

    expect(view?.players.find((p) => p.playerId === 'bob')?.connected).toBe(true);
    const bobSessions = db.calls
      .filter((c) => (c.method === 'openSession' || c.method === 'closeSession') && c.args[1] === 'bob')
      .map((c) => [c.method, (c.args[2] as Date).toISOString()]);
    expect(bobSessions).toEqual([
      ['openSession', '2026-12-16T10:00:00.000Z'],
      ['closeSession', '2026-12-16T10:01:00.000Z'],
      ['openSession', '2026-12-16T10:01:30.000Z'],
    ]);
  });

  it('a second tab does not open or close extra sessions', async () => {
    const { rooms, db, queue } = await startedGame();
    rooms.connect('bob', 's-bob-tab2');
    rooms.disconnect('bob', 's-bob');
    await queue.drain();
    const bob = db.calls.filter((c) => c.args[1] === 'bob').map((c) => c.method);
    expect(bob).toEqual(['addPlayer', 'openSession']);
  });

  it('ignores disconnects of unknown sockets and users', async () => {
    const { rooms, db, queue } = await startedGame();
    rooms.disconnect('bob', 'not-a-socket');
    rooms.disconnect('stranger', 'x');
    await queue.drain();
    expect(db.methods()).not.toContain('closeSession');
  });
});

describe('RoomManager game', () => {
  it('only the host can start, and only with two or more players', async () => {
    const { rooms } = setup();
    await rooms.createRoom('alice', 's1', {});
    expect(rooms.startGame('alice').ok).toBe(false);
    rooms.joinRoom('bob', 's2', { code: 'AAAAAA' });
    expect(rooms.startGame('bob').ok).toBe(false);
    expect(rooms.startGame('alice').ok).toBe(true);
    expect(rooms.startGame('alice').ok).toBe(false);
  });

  it('last player standing ends the game with placements and calls end_game', async () => {
    const { rooms, db, queue, gameOvers } = await startedGame();
    rooms.updateFinances('AAAAAA', 'alice', 2100, 3400);
    rooms.recordTurn('AAAAAA');
    rooms.recordTurn('AAAAAA');
    rooms.declareBankrupt('AAAAAA', 'carol');
    expect(gameOvers).toHaveLength(0);
    expect(rooms.resign('bob').ok).toBe(true);
    await queue.drain();

    const end = db.callsTo('endGame')[0]?.args[0] as EndGameInput;
    expect(end).toMatchObject({ roomId: 'room-1', winnerId: 'alice', reason: 'last_player_standing', turnCount: 2 });
    expect(end.results).toEqual([
      { player_id: 'alice', final_cash: 2100, final_net_worth: 3400, placement: 1, is_winner: true, is_bankrupt: false },
      { player_id: 'bob', final_cash: 0, final_net_worth: 0, placement: 2, is_winner: false, is_bankrupt: true },
      { player_id: 'carol', final_cash: 0, final_net_worth: 0, placement: 3, is_winner: false, is_bankrupt: true },
    ]);
    expect(gameOvers[0]).toMatchObject({ code: 'AAAAAA', winnerId: 'alice' });
    expect(rooms.getRoom('AAAAAA')).toBeNull();
    // Everyone is free to play again.
    expect((await rooms.createRoom('bob', 's-bob', {})).ok).toBe(true);
  });

  it('the time limit ends the game and the richest player wins', async () => {
    vi.useFakeTimers();
    const { rooms, db, queue } = await startedGame({ gameTimeLimitMs: 60_000 });
    rooms.updateFinances('AAAAAA', 'alice', 100, 1200);
    rooms.updateFinances('AAAAAA', 'bob', 500, 4100);
    rooms.updateFinances('AAAAAA', 'carol', 900, 2000);
    vi.advanceTimersByTime(60_000);
    await vi.runAllTimersAsync();
    await queue.drain();

    const end = db.callsTo('endGame')[0]?.args[0] as EndGameInput;
    expect(end.reason).toBe('time_limit');
    expect(end.winnerId).toBe('bob');
    expect(end.results.map((r) => [r.player_id, r.placement])).toEqual([
      ['bob', 1],
      ['carol', 2],
      ['alice', 3],
    ]);
  });

  it('leaving a running game counts as bankruptcy and closes the session', async () => {
    const { rooms, db, queue } = await startedGame();
    rooms.leaveRoom('carol');
    await queue.drain();
    expect(db.callsTo('markLeft').map((c) => c.args[1])).toEqual(['carol']);
    expect(rooms.getRoom('AAAAAA')?.players.find((p) => p.playerId === 'carol')?.bankrupt).toBe(true);
    expect(rooms.roomCodeOf('carol')).toBeNull();
  });
});

describe('RoomManager when the database misbehaves', () => {
  it('keeps the game running when every write fails', async () => {
    const ctx = setup();
    for (const m of ['openSession', 'addPlayer', 'startGame', 'closeSession', 'endGame', 'markLeft'] as const) {
      ctx.db.failing.add(m);
    }
    await ctx.rooms.createRoom('alice', 's1', {});
    ctx.rooms.joinRoom('bob', 's2', { code: 'AAAAAA' });
    expect(ctx.rooms.startGame('alice').ok).toBe(true);
    ctx.rooms.disconnect('bob', 's2');
    ctx.rooms.resign('bob');
    await ctx.queue.drain();
    expect(ctx.gameOvers[0]?.winnerId).toBe('alice');
  });

  it('keeps the game running when a write rejects outright', async () => {
    const ctx = setup();
    ctx.db.throwing.add('addPlayer');
    ctx.db.throwing.add('startGame');
    await ctx.rooms.createRoom('alice', 's1', {});
    ctx.rooms.joinRoom('bob', 's2', { code: 'AAAAAA' });
    expect(ctx.rooms.startGame('alice').ok).toBe(true);
    await ctx.queue.drain();
    expect(ctx.logger.entries.some((e) => e.level === 'error')).toBe(true);
    expect(ctx.db.methods()).toContain('openSession');
  });

  it('runs a room unsaved if it could not be created, skipping later writes', async () => {
    const ctx = setup();
    ctx.db.failing.add('createRoom');
    const created = await ctx.rooms.createRoom('alice', 's1', {});
    expect(created.ok).toBe(true);
    ctx.rooms.joinRoom('bob', 's2', { code: 'AAAAAA' });
    ctx.rooms.startGame('alice');
    ctx.rooms.resign('bob');
    await ctx.queue.drain();
    expect(ctx.db.methods()).toEqual(['createRoom']);
    expect(ctx.gameOvers).toHaveLength(1);
  });

  it('a throwing broadcast callback does not break the game', async () => {
    const ctx = setup({
      onRoomState: () => {
        throw new Error('socket gone');
      },
    });
    const created = await ctx.rooms.createRoom('alice', 's1', {});
    expect(created.ok).toBe(true);
    expect(ctx.rooms.joinRoom('bob', 's2', { code: 'AAAAAA' }).ok).toBe(true);
  });
});
