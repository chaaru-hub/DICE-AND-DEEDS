/**
 * Live end-to-end check: plays real games through RoomManager and the real
 * db module against the Supabase project in apps/server/.env, then reads the
 * results back from the report views.
 *
 *   npx tsx --env-file=.env scripts/e2e-live.ts
 *
 * Uses two demo players from supabase/seed.sql (mira, tobias). Every room it
 * creates is deleted at the end, pass or fail. Prints no secrets.
 *
 * The game clock is simulated: the game "started" about an hour ago, so play
 * time can be checked in minutes without waiting an hour.
 */
import { loadConfig } from '../src/config';
import { createGameDb, createServiceClient } from '../src/db/gameDb';
import { WriteQueue } from '../src/db/writeQueue';
import { RoomManager } from '../src/game/roomManager';
import { consoleLogger } from '../src/logger';

const MIRA = '5eed0000-0000-4000-8000-000000000001';
const TOBIAS = '5eed0000-0000-4000-8000-000000000002';
const MIN = 60_000;
const TOLERANCE_S = 15; // database clock vs this machine's clock

const config = loadConfig();
const client = createServiceClient(config.supabaseUrl, config.serviceRoleKey);
const db = createGameDb(client, { logger: consoleLogger });
const queue = new WriteQueue(consoleLogger);

const realStart = Date.now();
const base = realStart - 60 * MIN;
let clock = base;
const createdRooms: string[] = [];

const rooms = new RoomManager({
  db,
  queue,
  logger: consoleLogger,
  now: () => new Date(clock),
});

let failures = 0;
function check(label: string, ok: boolean, detail?: unknown): void {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok || detail === undefined ? '' : `  -> got ${JSON.stringify(detail)}`}`);
}
const near = (actual: number | null | undefined, expected: number) =>
  typeof actual === 'number' && Math.abs(actual - expected) <= TOLERANCE_S;

async function playFullGame(): Promise<void> {
  console.log('\n-- Game 1: create, join, start, disconnect, reconnect, last player standing');
  const created = await rooms.createRoom(MIRA, 'mira-tab', { maxPlayers: 4, pawn: 'top hat' });
  if (!created.ok) throw new Error(`createRoom failed: ${created.error}`);
  const { roomId, code } = created.data;
  createdRooms.push(roomId);
  check(`room ${code} created and saved`, created.ok);

  clock = base + 1 * MIN;
  check('tobias joins', rooms.joinRoom(TOBIAS, 'tobias-tab', { code, pawn: 'anchor' }).ok);

  clock = base + 2 * MIN; // game starts: play time counts from here
  check('mira starts the game', rooms.startGame(MIRA).ok);

  clock = base + 20 * MIN;
  rooms.disconnect(TOBIAS, 'tobias-tab'); // away for 10 minutes
  clock = base + 30 * MIN;
  check('tobias reconnects', rooms.connect(TOBIAS, 'tobias-tab-2') !== null);

  // Mira plays one real turn through the rules engine.
  check('mira rolls', rooms.gameAction(MIRA, { type: 'roll' }).ok);
  for (let guard = 0; guard < 10 && rooms.getRoom(code)?.game?.current === MIRA; guard++) {
    const phase = rooms.getRoom(code)?.game?.phase;
    if (phase === 'buy') rooms.gameAction(MIRA, { type: 'buy' });
    else if (phase === 'draw') rooms.gameAction(MIRA, { type: 'draw_card' }); // landed on Lucky Draw / City Fund
    else if (phase === 'rent') rooms.gameAction(MIRA, { type: 'pay_rent' });
    else if (phase === 'roll') rooms.gameAction(MIRA, { type: 'roll' });
    else if (phase === 'end') rooms.gameAction(MIRA, { type: 'end_turn' });
    else break;
  }
  const beforeEnd = rooms.getRoom(code)?.game;
  const miraCash = beforeEnd?.players.find((p) => p.id === MIRA)?.cash ?? -1;
  check('turn passed to tobias', beforeEnd?.current === TOBIAS, beforeEnd?.current);

  clock = Date.now(); // the game ends now
  check('tobias resigns, ending the game', rooms.resign(TOBIAS).ok);
  await queue.drain();

  const { data: summary } = await client.from('room_summary').select('*').eq('room_id', roomId).single();
  const startedToEnd = (Date.now() - (base + 2 * MIN)) / 1000;
  check('room is finished', summary?.status === 'finished', summary?.status);
  check('winner in room_summary is mira', summary?.winner_username === 'mira', summary?.winner_username);
  check('end reason is last_player_standing', summary?.end_reason === 'last_player_standing', summary?.end_reason);
  check('turn count saved (1)', summary?.turn_count === 1, summary?.turn_count);
  check('player count is 2', summary?.player_count === 2, summary?.player_count);
  check(`duration ~${Math.round(startedToEnd / 60)} min`, near(summary?.duration_seconds, startedToEnd), summary?.duration_seconds);

  const { data: playtime } = await client.from('player_room_playtime').select('*').eq('room_id', roomId);
  const mira = playtime?.find((p) => p.username === 'mira');
  const tobias = playtime?.find((p) => p.username === 'tobias');
  check('mira play time = whole game (time before start excluded)', near(mira?.play_seconds, startedToEnd), mira?.play_seconds);
  check('tobias play time excludes his 10 minutes away', near(tobias?.play_seconds, startedToEnd - 10 * 60), tobias?.play_seconds);

  const { data: players } = await client
    .from('room_players')
    .select('player_id, placement, is_winner, is_bankrupt, final_cash, final_net_worth, left_at')
    .eq('room_id', roomId)
    .order('placement');
  check(
    'results saved: mira 1st with her real cash, tobias 2nd bankrupt',
    players?.[0]?.player_id === MIRA && players[0].final_cash === miraCash && (players[0].final_net_worth ?? 0) >= miraCash &&
      players[0].is_winner && !players[0].is_bankrupt &&
      players?.[1]?.player_id === TOBIAS && players[1].is_bankrupt && !players[1].is_winner,
    players,
  );
  check('left_at set for both players', players?.every((p) => p.left_at !== null) === true, players);

  const { data: sessions } = await client.from('player_sessions').select('player_id, disconnected_at').eq('room_id', roomId);
  check('3 sessions recorded (tobias reconnected once)', sessions?.length === 3, sessions?.length);
  check('no session left open', sessions?.every((s) => s.disconnected_at !== null) === true, sessions);

  // Idempotency: repeating writes changes nothing.
  const again = await db.endGame({ roomId, winnerId: TOBIAS, reason: 'time_limit', results: [], turnCount: 99 });
  const { data: after } = await client.from('room_summary').select('winner_username, end_reason, turn_count').eq('room_id', roomId).single();
  check(
    'calling end_game again changes nothing',
    again.ok && after?.winner_username === 'mira' && after.end_reason === 'last_player_standing' && after.turn_count === 1,
    after,
  );
  const recreate = await db.createRoom({ roomId, code: 'ZZZZZZ', hostId: MIRA, maxPlayers: 4, pawn: null, at: new Date(base) });
  check('repeating createRoom keeps the original code', recreate.ok && recreate.value.code === code, recreate);
}

async function abandonWaitingRoom(): Promise<void> {
  console.log('\n-- Game 2: host leaves a waiting room with nobody else');
  clock = Date.now();
  const created = await rooms.createRoom(TOBIAS, 'tobias-tab-3', {});
  if (!created.ok) throw new Error(`createRoom failed: ${created.error}`);
  createdRooms.push(created.data.roomId);
  check('tobias leaves his empty room', rooms.leaveRoom(TOBIAS).ok);
  await queue.drain();

  const { data: room } = await client.from('rooms').select('status, end_reason, ended_at').eq('id', created.data.roomId).single();
  check('room is abandoned', room?.status === 'abandoned' && room.end_reason === 'abandoned' && room.ended_at !== null, room);
  const { count } = await client
    .from('player_sessions')
    .select('id', { count: 'exact', head: true })
    .eq('room_id', created.data.roomId)
    .is('disconnected_at', null);
  check('no session left open', count === 0, count);
}

async function cleanUp(): Promise<void> {
  if (createdRooms.length === 0) return;
  const { error } = await client.from('rooms').delete().in('id', createdRooms);
  const { count } = await client.from('rooms').select('id', { count: 'exact', head: true }).in('id', createdRooms);
  console.log(`\nCleanup: deleted ${createdRooms.length} test room(s)${error ? ` (error: ${error.message})` : ''}; left behind: ${count ?? '?'}`);
  if (error || count !== 0) failures++;
}

try {
  await playFullGame();
  await abandonWaitingRoom();
} catch (error) {
  failures++;
  console.log(`FAIL  ${error instanceof Error ? error.message : String(error)}`);
} finally {
  rooms.shutdown();
  await queue.drain();
  await cleanUp();
}

console.log(failures === 0 ? '\nALL LIVE CHECKS PASSED' : `\n${failures} LIVE CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
