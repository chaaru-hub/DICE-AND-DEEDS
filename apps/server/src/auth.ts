import type { ServiceClient } from './db/gameDb';
import type { Logger } from './logger';

/** Returns the user id for a Supabase access token, or null if it is invalid. */
export type TokenVerifier = (accessToken: string) => Promise<string | null>;

export function createTokenVerifier(client: ServiceClient, logger: Logger): TokenVerifier {
  return async (accessToken) => {
    if (!accessToken) return null;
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
