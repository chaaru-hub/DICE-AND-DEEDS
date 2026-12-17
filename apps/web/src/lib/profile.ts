import { supabase } from './supabase';

/** Same rule as sign-up: 3 to 20 letters, numbers or _. */
export const USERNAME_PATTERN = /^[A-Za-z0-9_]{3,20}$/;

export type SaveResult = { ok: true; username: string } | { ok: false; error: string };

/**
 * Changes the signed-in player's username. Row Level Security only lets a
 * player update their own profile; the database keeps usernames unique
 * (ignoring capitals) and 3 to 20 characters long.
 */
export async function saveUsername(userId: string, raw: string): Promise<SaveResult> {
  const username = raw.trim();
  if (!USERNAME_PATTERN.test(username)) return { ok: false, error: 'Use 3 to 20 letters, numbers or _.' };
  const { data, error } = await supabase.from('profiles').update({ username }).eq('id', userId).select('username').maybeSingle();
  if (error) {
    if (error.code === '23505') return { ok: false, error: `"${username}" is taken. Try another name.` };
    if (error.code === '23514') return { ok: false, error: 'Use 3 to 20 letters, numbers or _.' };
    return { ok: false, error: 'Could not save your name. Check your connection and try again.' };
  }
  if (!data) return { ok: false, error: 'Could not save your name. Sign out and sign in again, then retry.' };
  return { ok: true, username: data.username };
}

export interface PlayerStats {
  gamesPlayed: number;
  wins: number;
  totalPlaySeconds: number;
}

export type RoomStatus = 'waiting' | 'playing' | 'finished' | 'abandoned';

export interface GameRecord {
  roomId: string;
  code: string;
  status: RoomStatus;
  /** When the game started, or when the room was made if it never started. */
  at: string | null;
  players: number;
  /** Whole game length, for games that started. */
  durationSeconds: number | null;
  /** Your time connected while it was being played. */
  playSeconds: number;
  placement: number | null;
  won: boolean;
  winner: string | null;
  endReason: string | null;
}

const isStatus = (s: string | null): s is RoomStatus => s === 'waiting' || s === 'playing' || s === 'finished' || s === 'abandoned';

export async function loadStats(userId: string): Promise<PlayerStats> {
  const { data, error } = await supabase.from('player_stats').select('games_played, wins, total_play_seconds').eq('player_id', userId).maybeSingle();
  if (error) throw new Error(error.message);
  return { gamesPlayed: data?.games_played ?? 0, wins: data?.wins ?? 0, totalPlaySeconds: data?.total_play_seconds ?? 0 };
}

/** Your rooms, newest first (the database only shows rooms you were in). */
export async function loadHistory(userId: string, limit = 50): Promise<GameRecord[]> {
  const mine = await supabase
    .from('player_room_playtime')
    .select('room_id, room_code, room_status, joined_at, play_seconds, placement, is_winner')
    .eq('player_id', userId)
    .order('joined_at', { ascending: false })
    .limit(limit);
  if (mine.error) throw new Error(mine.error.message);
  const rows = mine.data.filter((r): r is typeof r & { room_id: string } => r.room_id !== null);
  if (rows.length === 0) return [];
  const rooms = await supabase
    .from('room_summary')
    .select('room_id, code, status, created_at, started_at, player_count, duration_seconds, winner_username, end_reason')
    .in(
      'room_id',
      rows.map((r) => r.room_id),
    );
  if (rooms.error) throw new Error(rooms.error.message);
  const byId = new Map(rooms.data.map((r) => [r.room_id, r]));
  return rows.map((r) => {
    const room = byId.get(r.room_id);
    const status = room?.status ?? r.room_status;
    return {
      roomId: r.room_id,
      code: room?.code ?? r.room_code ?? '',
      status: isStatus(status) ? status : 'abandoned',
      at: room?.started_at ?? room?.created_at ?? r.joined_at,
      players: room?.player_count ?? 0,
      durationSeconds: room?.duration_seconds ?? null,
      playSeconds: r.play_seconds ?? 0,
      placement: r.placement,
      won: r.is_winner === true,
      winner: room?.winner_username ?? null,
      endReason: room?.end_reason ?? null,
    };
  });
}
