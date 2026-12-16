import type { Database } from './database.types';

/**
 * The generated types are slightly stricter than the database in one place.
 * AppDatabase corrects it so the server never needs a cast:
 *  - end_game(p_winner_id) accepts null (e.g. an abandoned game has no winner)
 */

type PublicSchema = Database['public'];
type EndGameArgs = PublicSchema['Functions']['end_game']['Args'];

export type AppDatabase = Omit<Database, 'public'> & {
  public: Omit<PublicSchema, 'Functions'> & {
    Functions: Omit<PublicSchema['Functions'], 'end_game'> & {
      end_game: {
        Args: Omit<EndGameArgs, 'p_winner_id'> & { p_winner_id: string | null };
        Returns: undefined;
      };
    };
  };
};

export type RoomSummaryRow = PublicSchema['Views']['room_summary']['Row'];
export type PlayerRoomPlaytimeRow = PublicSchema['Views']['player_room_playtime']['Row'];
export type PlayerStatsRow = PublicSchema['Views']['player_stats']['Row'];
