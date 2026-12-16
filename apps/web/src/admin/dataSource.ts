import type {
  AdminProfileRow,
  PlayerRoomPlaytimeRow,
  PlayerStatsRow,
  RoomSummaryRow,
} from '@dnd/shared';
import type { BrowserClient } from '../lib/supabase';

export interface SessionRow {
  id: string;
  player_id: string;
  connected_at: string;
  disconnected_at: string | null;
}

/** Everything the admin report reads. All of it is read-only. */
export interface AdminData {
  isAdmin(): Promise<boolean>;
  profiles(): Promise<AdminProfileRow[]>;
  rooms(): Promise<RoomSummaryRow[]>;
  roomPlaytime(roomId: string): Promise<PlayerRoomPlaytimeRow[]>;
  roomSessions(roomId: string): Promise<SessionRow[]>;
  playerStats(): Promise<PlayerStatsRow[]>;
}

interface PageResult<T> {
  data: T[] | null;
  error: { message: string } | null;
}

const PAGE = 1000; // PostgREST's default row cap

/** Reads every page, so the report is never silently cut at 1000 rows. */
async function fetchAll<T>(page: (from: number, to: number) => PromiseLike<PageResult<T>>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    const chunk = data ?? [];
    rows.push(...chunk);
    if (chunk.length < PAGE) return rows;
  }
}

export function supabaseAdminData(client: BrowserClient): AdminData {
  return {
    async isAdmin() {
      const { data, error } = await client.rpc('is_admin');
      if (error) throw new Error(error.message);
      return data === true;
    },
    profiles: () => fetchAll((from, to) => client.rpc('admin_profiles').range(from, to)),
    rooms: () =>
      fetchAll((from, to) =>
        client.from('room_summary').select('*').order('created_at', { ascending: false }).range(from, to),
      ),
    roomPlaytime: (roomId) =>
      fetchAll((from, to) =>
        client.from('player_room_playtime').select('*').eq('room_id', roomId).order('placement').range(from, to),
      ),
    roomSessions: (roomId) =>
      fetchAll((from, to) =>
        client
          .from('player_sessions')
          .select('id, player_id, connected_at, disconnected_at')
          .eq('room_id', roomId)
          .order('connected_at')
          .range(from, to),
      ),
    playerStats: () =>
      fetchAll((from, to) =>
        client.from('player_stats').select('*').order('username').range(from, to),
      ),
  };
}
