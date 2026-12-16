import { DEV_PLAYERS } from '@dnd/shared';
import type { ServiceClient } from './db/gameDb';
import type { Logger } from './logger';

/** Returns the user id for a Supabase access token, or null if it is invalid. */
export type TokenVerifier = (accessToken: string) => Promise<string | null>;

/**
 * LOCAL DEVELOPMENT ONLY. With DEV_FAKE_AUTH=1 (and NODE_ENV not
 * "production"), the token "dev:<name>" signs in as one of the demo players
 * from supabase/seed.sql, so a multiplayer game can be tested in several
 * browser tabs without real accounts. Off by default.
 */
export { DEV_PLAYERS };

export function devAuthAllowed(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.DEV_FAKE_AUTH === '1' && env.NODE_ENV !== 'production';
}

export function createTokenVerifier(client: ServiceClient, logger: Logger, devAuth = false): TokenVerifier {
  return async (accessToken) => {
    if (!accessToken) return null;
    if (accessToken.startsWith('dev:')) {
      return devAuth ? (DEV_PLAYERS[accessToken.slice(4)] ?? null) : null;
    }
    try {
      const { data, error } = await client.auth.getUser(accessToken);
      if (error || !data.user) return null;
      return data.user.id;
    } catch (error) {
      logger.warn('token verification failed', {
        error: error instanceof Error ? error.message : String(error),
      });
      return null;
    }
  };
}

export function bearerToken(header: string | undefined): string | null {
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1] ?? null;
}
