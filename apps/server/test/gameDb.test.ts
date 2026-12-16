import { describe, expect, it } from 'vitest';
import { createGameDb, createServiceClient } from '../src/db/gameDb';
import { codes, recordingLogger } from './fakes';

interface RecordedRequest {
  method: string;
  path: string;
  query: URLSearchParams;
  prefer: string;
  body: unknown;
}

type Reply = { status: number; json?: unknown } | 'network-error';

/**
 * A fake fetch that answers in order and records what supabase-js sent,
 * so these tests check the real PostgREST requests.
 */
function fakeFetch(replies: Reply[]) {
  const requests: RecordedRequest[] = [];
  const impl: typeof fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const headers = new Headers(init?.headers);
    const rawBody = init?.body;
    requests.push({
      method: init?.method ?? 'GET',
      path: url.pathname,
      query: url.searchParams,
      prefer: headers.get('prefer') ?? '',
      body: typeof rawBody === 'string' ? JSON.parse(rawBody) : null,
    });
    const reply = replies.shift() ?? { status: 204 };
    if (reply === 'network-error') throw new TypeError('fetch failed');
    if (reply.json === undefined) return new Response(null, { status: reply.status });
    return new Response(JSON.stringify(reply.json), {
      status: reply.status,
      headers: { 'content-type': 'application/json' },
    });
  };
  return { impl, requests };
}

function setup(replies: Reply[], newCode = codes('NEWONE')) {
  const fetcher = fakeFetch(replies);
  const logger = recordingLogger();
  const client = createServiceClient('http://db.test', 'service-role-key', fetcher.impl);
  const db = createGameDb(client, { logger, retryDelayMs: 0, newCode });
  return { db, logger, requests: fetcher.requests };
}

const at = new Date('2026-12-16T10:00:00.000Z');
const uniqueViolation = (constraint: string) => ({
  status: 409,
  json: {
    code: '23505',
    message: `duplicate key value violates unique constraint "${constraint}"`,
    details: null,
    hint: null,
  },
});

describe('GameDb', () => {
  it('createRoom picks a new code when the first is taken, then adds the host', async () => {
    const { db, requests } = setup([
      uniqueViolation('rooms_code_key'),
      { status: 201 },
      { status: 200, json: { code: 'NEWONE' } },
      { status: 201 },
      { status: 204 },
    ]);

    const result = await db.createRoom({ roomId: 'r1', code: 'ABCDEF', hostId: 'u1', maxPlayers: 4, pawn: 'car', at });

    expect(result).toEqual({ ok: true, value: { code: 'NEWONE' } });
    const [first, second, readBack, host] = requests;
    expect(first?.body).toMatchObject({ id: 'r1', code: 'ABCDEF', host_id: 'u1', max_players: 4 });
    expect(second?.body).toMatchObject({ id: 'r1', code: 'NEWONE' });
    expect(second?.query.get('on_conflict')).toBe('id');
    expect(second?.prefer).toContain('resolution=ignore-duplicates');
    expect(readBack?.method).toBe('GET');
    expect(host?.path).toBe('/rest/v1/room_players');
    expect(host?.body).toMatchObject({ room_id: 'r1', player_id: 'u1', seat: 0, pawn: 'car' });
    expect(host?.query.get('on_conflict')).toBe('room_id,player_id');
  });

  it('openSession treats an already-open session as success', async () => {
    const { db, requests, logger } = setup([uniqueViolation('player_sessions_one_open_idx')]);
    const result = await db.openSession('r1', 'u1', at);
    expect(result.ok).toBe(true);
    expect(requests).toHaveLength(1);
    expect(logger.entries).toEqual([]);
  });

  it('closeSession only touches the open session of that player', async () => {
    const { db, requests } = setup([{ status: 204 }]);
    await db.closeSession('r1', 'u1', at);
    const req = requests[0];
    expect(req?.method).toBe('PATCH');
    expect(req?.path).toBe('/rest/v1/player_sessions');
    expect(req?.query.get('room_id')).toBe('eq.r1');
    expect(req?.query.get('player_id')).toBe('eq.u1');
    expect(req?.query.get('disconnected_at')).toBe('is.null');
    expect(req?.body).toEqual({ disconnected_at: at.toISOString() });
  });

  it('startGame only moves a waiting room to playing', async () => {
    const { db, requests } = setup([{ status: 204 }]);
    await db.startGame('r1', at);
    expect(requests[0]?.query.get('status')).toBe('eq.waiting');
    expect(requests[0]?.body).toEqual({ status: 'playing', started_at: at.toISOString() });
  });

  it('endGame saves the turn count then calls end_game with the results', async () => {
    const { db, requests } = setup([{ status: 204 }, { status: 204 }]);
    const results = [
      { player_id: 'u1', final_cash: 900, final_net_worth: 2000, placement: 1, is_winner: true, is_bankrupt: false },
    ];
    const result = await db.endGame({ roomId: 'r1', winnerId: 'u1', reason: 'time_limit', results, turnCount: 37 });
    expect(result.ok).toBe(true);
    expect(requests[0]?.body).toEqual({ turn_count: 37 });
    expect(requests[1]?.path).toBe('/rest/v1/rpc/end_game');
    expect(requests[1]?.body).toEqual({
      p_room_id: 'r1',
      p_winner_id: 'u1',
      p_reason: 'time_limit',
      p_results: results,
    });
  });

  it('abandonRoom only abandons a waiting room and closes its sessions', async () => {
    const { db, requests } = setup([{ status: 204 }, { status: 204 }, { status: 204 }]);
    await db.abandonRoom('r1', at);
    expect(requests[0]?.query.get('status')).toBe('eq.waiting');
    expect(requests[0]?.body).toMatchObject({ status: 'abandoned', end_reason: 'abandoned' });
    expect(requests[1]?.path).toBe('/rest/v1/player_sessions');
    expect(requests[2]?.path).toBe('/rest/v1/room_players');
  });

  it('abandonOrphanedRooms closes sessions and players before marking rooms abandoned', async () => {
    const { db, requests } = setup([
      { status: 200, json: [{ id: 'r1' }, { id: 'r2' }] },
      { status: 204 },
      { status: 204 },
      { status: 204 },
    ]);
    const result = await db.abandonOrphanedRooms(at);

    expect(result).toEqual({ ok: true, value: { roomIds: ['r1', 'r2'] } });
    const [find, sessions, players, rooms] = requests;
    expect(find?.method).toBe('GET');
    expect(find?.query.get('status')).toBe('in.(waiting,playing)');
    expect(sessions?.path).toBe('/rest/v1/player_sessions');
    expect(sessions?.query.get('room_id')).toBe('in.(r1,r2)');
    expect(sessions?.query.get('disconnected_at')).toBe('is.null');
    expect(sessions?.body).toEqual({ disconnected_at: at.toISOString() });
    expect(players?.path).toBe('/rest/v1/room_players');
    expect(players?.query.get('left_at')).toBe('is.null');
    expect(rooms?.path).toBe('/rest/v1/rooms');
    expect(rooms?.query.get('status')).toBe('in.(waiting,playing)');
    expect(rooms?.body).toEqual({ status: 'abandoned', ended_at: at.toISOString(), end_reason: 'abandoned' });
  });

  it('abandonOrphanedRooms does nothing more when there is nothing left over', async () => {
    const { db, requests } = setup([{ status: 200, json: [] }]);
    expect(await db.abandonOrphanedRooms(at)).toEqual({ ok: true, value: { roomIds: [] } });
    expect(requests).toHaveLength(1);
  });

  it('abandonOrphanedRooms finishes the job on retry after failing half way', async () => {
    const { db, requests } = setup([
      { status: 200, json: [{ id: 'r1' }] },
      { status: 204 },
      { status: 500, json: { message: 'boom' } }, // room_players update fails
      { status: 200, json: [{ id: 'r1' }] }, // retry: the room is still found
      { status: 204 },
      { status: 204 },
      { status: 204 },
    ]);
    const result = await db.abandonOrphanedRooms(at);
    expect(result).toEqual({ ok: true, value: { roomIds: ['r1'] } });
    expect(requests.at(-1)?.body).toMatchObject({ status: 'abandoned' });
  });

  it('recordLogin retries once after a server error', async () => {
    const { db, requests, logger } = setup([{ status: 500, json: { message: 'boom' } }, { status: 204 }]);
    const result = await db.recordLogin('u1', at);
    expect(result.ok).toBe(true);
    expect(requests).toHaveLength(2);
    expect(requests[1]?.body).toEqual({ last_login_at: at.toISOString() });
    expect(logger.entries.filter((e) => e.level === 'warn')).toHaveLength(1);
  });

  it('reports failure instead of throwing when the network is down', async () => {
    const { db, requests, logger } = setup(['network-error', 'network-error']);
    const result = await db.markLeft('r1', 'u1', at);
    expect(result.ok).toBe(false);
    expect(requests).toHaveLength(2);
    expect(logger.entries.some((e) => e.level === 'error')).toBe(true);
  });
});
