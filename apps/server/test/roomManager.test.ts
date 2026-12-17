import { afterEach, describe, expect, it, vi } from 'vitest';
import { deckCards, type GameEvent, type GameOverView } from '@dnd/shared';
import type { EndGameInput } from '../src/db/gameDb';
import { WriteQueue } from '../src/db/writeQueue';
import type { Rng } from '../src/game/engine';
import { RoomManager, type RoomManagerOptions } from '../src/game/roomManager';
import { codes, FakeGameDb, recordingLogger, sequence } from './fakes';

/**
 * Rolls these dice in order, then 1s. Starting a game first shuffles both
 * decks (14 + 15 draws), so those draws are answered with 0.
 */
function dice(...rolls: [number, number][]): Rng {
  let shuffleDraws = deckCards('luck').length - 1 + deckCards('fund').length - 1;
  const values = rolls.flat().map((d) => (d - 1) / 6 + 0.01);
  return () => (shuffleDraws-- > 0 ? 0 : (values.shift() ?? 0));
}

function setup(overrides: Partial<RoomManagerOptions> = {}) {
  const db = new FakeGameDb();
  const logger = recordingLogger();
  const queue = new WriteQueue(logger);
  let clock = new Date('2026-12-16T10:00:00.000Z').getTime();
  const gameOvers: GameOverView[] = [];
  const closed: string[] = [];
  const events: GameEvent[][] = [];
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
    onGameEvents: (_code, e) => events.push(e),
    rng: () => 0,
    ...overrides,
  });
  const tick = (ms: number) => {
    clock += ms;
  };
  return { db, logger, queue, rooms, gameOvers, closed, tick, events };
}

/** alice hosts AAAAAA, bob and carol join, and alice starts the game. A custom ₹60,000 is shared: ₹20,000 each. */
async function startedGame(overrides: Partial<RoomManagerOptions> = {}) {
  const ctx = setup(overrides);
  await ctx.rooms.createRoom('alice', 's-alice', { pawn: 'hat', settings: { totalCash: 60_000 } });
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

  it('the game starts on the board: everyone on START, alice to roll', async () => {
    const { rooms, events } = await startedGame();
    const game = rooms.getRoom('AAAAAA')?.game;
    expect(game?.players.map((p) => [p.id, p.cash, p.position])).toEqual([
      ['alice', 20000, 0],
      ['bob', 20000, 0],
      ['carol', 20000, 0],
    ]);
    expect(game?.current).toBe('alice');
    expect(game && 'decks' in game).toBe(false); // the deck order stays secret
    expect(events.at(-1)).toEqual([{ type: 'turn', playerId: 'alice' }]);
  });

  it('moves go through the rules and are broadcast', async () => {
    const { rooms, events } = await startedGame({ rng: dice([2, 4]) });
    expect(rooms.gameAction('bob', { type: 'roll' })).toEqual({ ok: false, error: 'It is not your turn.' });
    expect(rooms.gameAction('alice', { type: 'roll' }).ok).toBe(true);
    expect(events.at(-1)?.map((e) => e.type)).toEqual(['rolled', 'moved']);
    expect(rooms.gameAction('alice', { type: 'buy' }).ok).toBe(true);
    expect(rooms.getRoom('AAAAAA')?.game?.properties[6]?.owner).toBe('alice');
    expect(rooms.gameAction('alice', { type: 'end_turn' }).ok).toBe(true);
    expect(rooms.getRoom('AAAAAA')?.game?.current).toBe('bob');
    expect(rooms.gameAction('dave', { type: 'roll' }).ok).toBe(false);
  });

  it('last player standing ends the game with placements and calls end_game', async () => {
    const { rooms, db, queue, gameOvers } = await startedGame({ rng: dice([2, 4]) });
    rooms.gameAction('alice', { type: 'roll' });
    rooms.gameAction('alice', { type: 'buy' }); // Agra for ₹1,000
    rooms.gameAction('alice', { type: 'end_turn' });
    expect(rooms.resign('carol').ok).toBe(true);
    expect(gameOvers).toHaveLength(0);
    expect(rooms.resign('bob').ok).toBe(true);
    await queue.drain();

    const end = db.callsTo('endGame')[0]?.args[0] as EndGameInput;
    expect(end).toMatchObject({ roomId: 'room-1', winnerId: 'alice', reason: 'last_player_standing', turnCount: 1 });
    expect(end.results).toEqual([
      { player_id: 'alice', final_cash: 19000, final_net_worth: 20000, placement: 1, is_winner: true, is_bankrupt: false },
      { player_id: 'bob', final_cash: 0, final_net_worth: 0, placement: 2, is_winner: false, is_bankrupt: true },
      { player_id: 'carol', final_cash: 0, final_net_worth: 0, placement: 3, is_winner: false, is_bankrupt: true },
    ]);
    expect(gameOvers[0]).toMatchObject({ code: 'AAAAAA', winnerId: 'alice' });
    expect(rooms.getRoom('AAAAAA')).toBeNull();
    // Everyone is free to play again.
    expect((await rooms.createRoom('bob', 's-bob', {})).ok).toBe(true);
  });

  it('game over carries what the winner screen needs: the final board, names, turns and rent collected', async () => {
    const { rooms, queue, gameOvers } = await startedGame({ rng: dice([2, 4], [2, 4]) });
    rooms.gameAction('alice', { type: 'roll' }); // 6: Agra
    rooms.gameAction('alice', { type: 'buy' });
    rooms.gameAction('alice', { type: 'end_turn' });
    rooms.gameAction('bob', { type: 'roll' }); // 6: Agra, alice's
    expect(rooms.gameAction('bob', { type: 'pay_rent' }).ok).toBe(true);
    rooms.resign('carol');
    rooms.resign('bob');
    await queue.drain();

    const over = gameOvers[0];
    expect(over?.winnerId).toBe('alice');
    expect(over?.rentReceived).toEqual({ alice: 30 });
    expect(over?.turns).toBe(2);
    expect(over?.durationSeconds).toBeGreaterThanOrEqual(0);
    expect(over?.players.map((p) => [p.playerId, p.seat])).toEqual([
      ['alice', 0],
      ['bob', 1],
      ['carol', 2],
    ]);
    expect(over?.game?.properties[6]).toMatchObject({ owner: 'alice' });
    expect(over?.game).not.toHaveProperty('decks'); // the card order stays secret
  });

  it('the time limit ends the game and the richest player wins', async () => {
    vi.useFakeTimers();
    const { rooms, db, queue } = await startedGame({ gameTimeLimitMs: 60_000, rng: dice([1, 2], [1, 2]) });
    rooms.gameAction('alice', { type: 'roll' }); // 3: Vadodara
    rooms.gameAction('alice', { type: 'buy' }); // ₹600
    rooms.gameAction('alice', { type: 'end_turn' });
    rooms.gameAction('bob', { type: 'roll' }); // 3: Vadodara, alice's
    rooms.gameAction('bob', { type: 'pay_rent' }); // ₹20 to alice
    vi.advanceTimersByTime(60_000);
    await vi.runAllTimersAsync();
    await queue.drain();

    const end = db.callsTo('endGame')[0]?.args[0] as EndGameInput;
    expect(end.reason).toBe('time_limit');
    expect(end.winnerId).toBe('alice');
    expect(end.results.map((r) => [r.player_id, r.placement, r.final_cash])).toEqual([
      ['alice', 1, 19420], // worth ₹20,020 with Vadodara
      ['carol', 2, 20000],
      ['bob', 3, 19980],
    ]);
  });

  it('plays the turn of a player who has dropped out, so the game never stalls', async () => {
    vi.useFakeTimers();
    const { rooms } = await startedGame({ rng: dice([1, 2]), offlineTurnTimeoutMs: 5_000 });
    rooms.disconnect('alice', 's-alice');
    vi.advanceTimersByTime(4_999);
    expect(rooms.getRoom('AAAAAA')?.game?.current).toBe('alice');
    vi.advanceTimersByTime(1);
    expect(rooms.getRoom('AAAAAA')?.game).toMatchObject({ current: 'alice', phase: 'buy' }); // rolled for her
    vi.advanceTimersByTime(5_000);
    const game = rooms.getRoom('AAAAAA')?.game;
    expect(game?.current).toBe('bob'); // declined Vadodara and ended the turn
    expect(game?.properties[3]?.owner).toBeNull();
  });

  it('uses the room settings: a custom total, the game length and the rules; 10 s to roll, then 40 s to play', async () => {
    vi.useFakeTimers();
    const ctx = setup({ rng: dice([1, 2]) });
    const created = await ctx.rooms.createRoom('alice', 's-alice', {
      settings: { name: "  Mira's   table ", totalCash: 24_000, gameMinutes: 120, mortgagesAllowed: false },
    });
    expect(created.ok && created.data.settings).toMatchObject({ name: "Mira's table", totalCash: 24_000, gameMinutes: 120, mortgagesAllowed: false, buildEvenly: true });
    ctx.rooms.joinRoom('bob', 's-bob', { code: 'AAAAAA' });
    ctx.rooms.startGame('alice');
    let room = ctx.rooms.getRoom('AAAAAA');
    // A custom ₹24,000 shared between two players.
    expect(room?.game?.players.map((p) => p.cash)).toEqual([12_000, 12_000]);
    expect(room?.game?.rules.mortgagesAllowed).toBe(false);
    expect(room?.gameEndsAt).toBe(Date.now() + 120 * 60_000);
    expect(room).toMatchObject({ turnStage: 'roll', turnDeadline: Date.now() + 10_000 });

    // No roll within 10 seconds: the dice are rolled for alice, who now has 40 seconds to play.
    vi.advanceTimersByTime(10_000);
    room = ctx.rooms.getRoom('AAAAAA');
    expect(room?.game).toMatchObject({ current: 'alice', phase: 'buy', dice: [1, 2] });
    expect(room).toMatchObject({ turnStage: 'play', turnDeadline: Date.now() + 40_000 });

    // Still nothing after 40 seconds: the turn is finished for her (no buying), and bob has 10 seconds to roll.
    vi.advanceTimersByTime(40_000);
    room = ctx.rooms.getRoom('AAAAAA');
    expect(room?.game?.current).toBe('bob');
    expect(room?.game?.properties[3]?.owner).toBeNull();
    expect(room).toMatchObject({ turnStage: 'roll', turnDeadline: Date.now() + 10_000 });
  });

  it('bad settings fall back to the defaults', async () => {
    const ctx = setup();
    const tooBig = await ctx.rooms.createRoom('alice', 's-alice', { settings: { totalCash: 999_999, gameMinutes: 45 as 60 } });
    expect(tooBig.ok && tooBig.data.settings).toMatchObject({ totalCash: 30_000, gameMinutes: 60 });
    const ctx2 = setup();
    const notRound = await ctx2.rooms.createRoom('alice', 's-alice', { settings: { totalCash: 12_345 } });
    expect(notRound.ok && notRound.data.settings.totalCash).toBe(30_000);
  });

  it('shares the total money between however many players are in when the game starts', async () => {
    const ctx = setup();
    await ctx.rooms.createRoom('alice', 's-alice', { maxPlayers: 6, settings: { totalCash: 100_000 } });
    ctx.rooms.joinRoom('bob', 's-bob', { code: 'AAAAAA' });
    ctx.rooms.joinRoom('carol', 's-carol', { code: 'AAAAAA' });
    expect(ctx.rooms.startGame('alice').ok).toBe(true);
    // ₹1,00,000 ÷ 3 = ₹33,333, rounded down to a whole ₹100; the rest stays in the bank.
    expect(ctx.rooms.getRoom('AAAAAA')?.game?.players.map((p) => p.cash)).toEqual([33_300, 33_300, 33_300]);
  });

  it('a 1-hour game by default; the clock is on the room for the countdown', async () => {
    const { rooms } = await startedGame();
    expect(rooms.getRoom('AAAAAA')?.gameEndsAt).toBeGreaterThan(Date.now() + 59 * 60_000);
    expect(rooms.getRoom('AAAAAA')?.gameEndsAt).toBeLessThanOrEqual(Date.now() + 60 * 60_000);
  });

  it('the 40 seconds to play are kept while the player acts, not restarted on every move', async () => {
    vi.useFakeTimers();
    const ctx = setup({ rng: dice([2, 4]) });
    await ctx.rooms.createRoom('alice', 's-alice', {});
    ctx.rooms.joinRoom('bob', 's-bob', { code: 'AAAAAA' });
    ctx.rooms.startGame('alice');
    vi.advanceTimersByTime(5_000);
    ctx.rooms.gameAction('alice', { type: 'roll' }); // lands on Agra: buy or not
    const deadline = ctx.rooms.getRoom('AAAAAA')?.turnDeadline;
    expect(deadline).toBe(Date.now() + 40_000);
    vi.advanceTimersByTime(15_000);
    ctx.rooms.gameAction('alice', { type: 'decline' });
    expect(ctx.rooms.getRoom('AAAAAA')?.turnDeadline).toBe(deadline);
    ctx.rooms.gameAction('alice', { type: 'end_turn' });
    expect(ctx.rooms.getRoom('AAAAAA')).toMatchObject({ turnStage: 'roll', turnDeadline: Date.now() + 10_000 }); // bob's 10 seconds
  });

  it('a connected player gets the full 10 + 40 seconds', async () => {
    vi.useFakeTimers();
    const { rooms } = await startedGame({ rng: dice([1, 2]), offlineTurnTimeoutMs: 5_000 });
    vi.advanceTimersByTime(9_000);
    expect(rooms.getRoom('AAAAAA')?.game).toMatchObject({ current: 'alice', phase: 'roll' });
    vi.advanceTimersByTime(1_000);
    expect(rooms.getRoom('AAAAAA')?.game?.current).toBe('alice'); // rolled for her; now 40 s to play
    vi.advanceTimersByTime(39_000);
    expect(rooms.getRoom('AAAAAA')?.game?.current).toBe('alice');
    vi.advanceTimersByTime(1_000);
    expect(rooms.getRoom('AAAAAA')?.game?.current).toBe('bob');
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
