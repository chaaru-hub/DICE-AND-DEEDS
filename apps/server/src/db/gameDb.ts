import { randomInt } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { AppDatabase, EndReason, PlayerResult } from '@dnd/shared';
import type { Logger } from '../logger';
import { DbOperationError, withRetry, type DbResult } from './retry';

export type ServiceClient = SupabaseClient<AppDatabase>;

/** Server-only client. Uses the service role key, which bypasses RLS. */
export function createServiceClient(
  url: string,
  serviceRoleKey: string,
  fetchImpl?: typeof fetch,
): ServiceClient {
  return createClient<AppDatabase>(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    ...(fetchImpl ? { global: { fetch: fetchImpl } } : {}),
  });
}

export function randomRoomCode(): string {
  let code = '';
  for (let i = 0; i < 6; i++) code += String.fromCharCode(65 + randomInt(26));
  return code;
}

export interface CreateRoomInput {
  roomId: string;
  code: string;
  hostId: string;
  maxPlayers: number;
  pawn: string | null;
  at: Date;
}

export interface EndGameInput {
  roomId: string;
  winnerId: string | null;
  reason: EndReason;
  results: PlayerResult[];
  turnCount: number;
}

/**
 * Every method is idempotent, retries once, logs failures and never throws.
 */
export interface GameDb {
  recordLogin(userId: string, at: Date): Promise<DbResult<void>>;
  /** Returns the code actually stored (it changes if the proposed one was taken). */
  createRoom(input: CreateRoomInput): Promise<DbResult<{ code: string }>>;
  addPlayer(roomId: string, playerId: string, seat: number, pawn: string | null, at: Date): Promise<DbResult<void>>;
  openSession(roomId: string, playerId: string, at: Date): Promise<DbResult<void>>;
  closeSession(roomId: string, playerId: string, at: Date): Promise<DbResult<void>>;
  markLeft(roomId: string, playerId: string, at: Date): Promise<DbResult<void>>;
  startGame(roomId: string, at: Date): Promise<DbResult<void>>;
  endGame(input: EndGameInput): Promise<DbResult<void>>;
  abandonRoom(roomId: string, at: Date): Promise<DbResult<void>>;
  /**
   * Run once at startup. Rooms still waiting or playing in the database were
   * left behind by a previous run (rooms live in memory), so nobody can play
   * them: mark them abandoned and close their open sessions, so play time
   * stops counting. Assumes a single game server.
   */
  abandonOrphanedRooms(at: Date): Promise<DbResult<{ roomIds: string[] }>>;
}

interface PostgrestLikeError {
  message: string;
  code?: string;
}

const UNIQUE_VIOLATION = '23505';
const MAX_CODE_ATTEMPTS = 8;
/** Keeps `in (...)` filters well inside URL length limits. */
const ID_CHUNK = 100;

function fail(error: PostgrestLikeError): never {
  throw new DbOperationError(error.message, error.code);
}

function isUniqueViolation(error: PostgrestLikeError, constraint: string): boolean {
  return error.code === UNIQUE_VIOLATION && error.message.includes(constraint);
}

export interface GameDbOptions {
  logger: Logger;
  retryDelayMs?: number;
  newCode?: () => string;
}

export function createGameDb(client: ServiceClient, options: GameDbOptions): GameDb {
  const { logger } = options;
  const newCode = options.newCode ?? randomRoomCode;
  const run = <T>(label: string, op: () => Promise<T>) =>
    withRetry(label, op, {
      logger,
      ...(options.retryDelayMs !== undefined ? { delayMs: options.retryDelayMs } : {}),
    });

  const closeOpenSessions = async (roomId: string, at: Date, playerId?: string) => {
    let query = client
      .from('player_sessions')
      .update({ disconnected_at: at.toISOString() })
      .eq('room_id', roomId)
      .is('disconnected_at', null);
    if (playerId) query = query.eq('player_id', playerId);
    const { error } = await query;
    if (error) fail(error);
  };

  const setLeft = async (roomId: string, at: Date, playerId?: string) => {
    let query = client
      .from('room_players')
      .update({ left_at: at.toISOString() })
      .eq('room_id', roomId)
      .is('left_at', null);
    if (playerId) query = query.eq('player_id', playerId);
    const { error } = await query;
    if (error) fail(error);
  };

  const upsertPlayer = async (
    roomId: string,
    playerId: string,
    seat: number,
    pawn: string | null,
    at: Date,
  ) => {
    const { error } = await client
      .from('room_players')
      .upsert(
        { room_id: roomId, player_id: playerId, seat, pawn, joined_at: at.toISOString() },
        { onConflict: 'room_id,player_id', ignoreDuplicates: true },
      );
    if (error) fail(error);
    // Rejoining after leaving a waiting room: they are back in.
    const { error: rejoinError } = await client
      .from('room_players')
      .update({ left_at: null, seat, pawn })
      .eq('room_id', roomId)
      .eq('player_id', playerId)
      .not('left_at', 'is', null);
    if (rejoinError) fail(rejoinError);
  };

  return {
    recordLogin: (userId, at) =>
      run('recordLogin', async () => {
        const { error } = await client
          .from('profiles')
          .update({ last_login_at: at.toISOString() })
          .eq('id', userId);
        if (error) fail(error);
      }),

    createRoom: (input) =>
      run('createRoom', async () => {
        let code = input.code;
        let inserted = false;
        for (let attempt = 0; attempt < MAX_CODE_ATTEMPTS && !inserted; attempt++) {
          // Upsert on id, so a retry after a lost response does not duplicate.
          const { error } = await client.from('rooms').upsert(
            {
              id: input.roomId,
              code,
              host_id: input.hostId,
              max_players: input.maxPlayers,
              status: 'waiting',
              created_at: input.at.toISOString(),
            },
            { onConflict: 'id', ignoreDuplicates: true },
          );
          if (!error) inserted = true;
          else if (isUniqueViolation(error, 'rooms_code_key')) code = newCode();
          else fail(error);
        }
        if (!inserted) throw new DbOperationError('could not find a free room code');

        // Read back the stored code: an earlier attempt may have won.
        const { data, error } = await client
          .from('rooms')
          .select('code')
          .eq('id', input.roomId)
          .single();
        if (error) fail(error);

        await upsertPlayer(input.roomId, input.hostId, 0, input.pawn, input.at);
        return { code: data.code };
      }),

    addPlayer: (roomId, playerId, seat, pawn, at) =>
      run('addPlayer', () => upsertPlayer(roomId, playerId, seat, pawn, at)),

    openSession: (roomId, playerId, at) =>
      run('openSession', async () => {
        const { error } = await client
          .from('player_sessions')
          .insert({ room_id: roomId, player_id: playerId, connected_at: at.toISOString() });
        // Already has an open session: nothing to do.
        if (error && !isUniqueViolation(error, 'player_sessions_one_open_idx')) fail(error);
      }),

    closeSession: (roomId, playerId, at) =>
      run('closeSession', () => closeOpenSessions(roomId, at, playerId)),

    markLeft: (roomId, playerId, at) =>
      run('markLeft', async () => {
        await closeOpenSessions(roomId, at, playerId);
        await setLeft(roomId, at, playerId);
      }),

    startGame: (roomId, at) =>
      run('startGame', async () => {
        const { error } = await client
          .from('rooms')
          .update({ status: 'playing', started_at: at.toISOString() })
          .eq('id', roomId)
          .eq('status', 'waiting');
        if (error) fail(error);
      }),

    endGame: (input) =>
      run('endGame', async () => {
        const { error: turnError } = await client
          .from('rooms')
          .update({ turn_count: input.turnCount })
          .eq('id', input.roomId)
          .eq('status', 'playing');
        if (turnError) fail(turnError);

        // end_game() is a no-op for a room that is already finished.
        const { error } = await client.rpc('end_game', {
          p_room_id: input.roomId,
          p_winner_id: input.winnerId,
          p_reason: input.reason,
          p_results: input.results.map((r) => ({ ...r })),
        });
        if (error) fail(error);
      }),

    abandonRoom: (roomId, at) =>
      run('abandonRoom', async () => {
        const { error } = await client
          .from('rooms')
          .update({ status: 'abandoned', ended_at: at.toISOString(), end_reason: 'abandoned' })
          .eq('id', roomId)
          .eq('status', 'waiting');
        if (error) fail(error);
        await closeOpenSessions(roomId, at);
        await setLeft(roomId, at);
      }),

    abandonOrphanedRooms: (at) =>
      run('abandonOrphanedRooms', async () => {
        const { data, error } = await client.from('rooms').select('id').in('status', ['waiting', 'playing']);
        if (error) fail(error);
        const roomIds = data.map((r) => r.id);
        const stamp = at.toISOString();

        for (let i = 0; i < roomIds.length; i += ID_CHUNK) {
          const ids = roomIds.slice(i, i + ID_CHUNK);
          // Sessions and players first, the room status last: if this fails
          // half way, the retry still finds the room and finishes the job.
          const sessions = await client
            .from('player_sessions')
            .update({ disconnected_at: stamp })
            .in('room_id', ids)
            .is('disconnected_at', null);
          if (sessions.error) fail(sessions.error);
          const players = await client
            .from('room_players')
            .update({ left_at: stamp })
            .in('room_id', ids)
            .is('left_at', null);
          if (players.error) fail(players.error);
          const rooms = await client
            .from('rooms')
            .update({ status: 'abandoned', ended_at: stamp, end_reason: 'abandoned' })
            .in('id', ids)
            .in('status', ['waiting', 'playing']);
          if (rooms.error) fail(rooms.error);
        }
        return { roomIds };
      }),
  };
}
