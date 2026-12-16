import type { Database } from './database.types';

/**
 * The generated types are slightly stricter than the database in two places.
 * AppDatabase corrects them so the server and web app never need casts:
 *  - end_game(p_winner_id) accepts null (e.g. an abandoned game has no winner)
 *  - admin_profiles() returns nullable display_name / last_login_at
 */

export interface AdminProfileRow {
  id: string;
  username: string;
  display_name: string | null;
  is_admin: boolean;
  created_at: string;
  last_login_at: string | null;
}

type PublicSchema = Database['public'];
type EndGameArgs = PublicSchema['Functions']['end_game']['Args'];

export type AppDatabase = Omit<Database, 'public'> & {
  public: Omit<PublicSchema, 'Functions'> & {
    Functions: Omit<PublicSchema['Functions'], 'end_game' | 'admin_profiles'> & {
      end_game: {
        Args: Omit<EndGameArgs, 'p_winner_id'> & { p_winner_id: string | null };
        Returns: undefined;
      };
      admin_profiles: {
        Args: Record<PropertyKey, never>;
        Returns: AdminProfileRow[];
      };
    };
  };
};

export type RoomSummaryRow = PublicSchema['Views']['room_summary']['Row'];
export type PlayerRoomPlaytimeRow = PublicSchema['Views']['player_room_playtime']['Row'];
export type PlayerStatsRow = PublicSchema['Views']['player_stats']['Row'];
