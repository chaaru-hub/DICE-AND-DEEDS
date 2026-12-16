import express, { type Express } from 'express';
import { bearerToken, type TokenVerifier } from './auth';
import type { GameDb } from './db/gameDb';
import type { Logger } from './logger';

export interface HttpAppOptions {
  db: GameDb;
  verifyToken: TokenVerifier;
  clientOrigin: string;
  logger: Logger;
  now?: () => Date;
}

export function createHttpApp({ db, verifyToken, clientOrigin, logger, now = () => new Date() }: HttpAppOptions): Express {
  const app = express();
  app.disable('x-powered-by');

  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', clientOrigin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });

  app.get('/health', (_req, res) => {
    res.json({ ok: true });
  });

  /**
   * The web app calls this right after Supabase sign-in succeeds.
   * It records profiles.last_login_at for the signed-in user.
   */
  app.post('/api/login', async (req, res) => {
    const token = bearerToken(req.header('authorization'));
    const userId = token ? await verifyToken(token) : null;
    if (!userId) {
      res.status(401).json({ ok: false, error: 'Not signed in' });
      return;
    }
    const result = await db.recordLogin(userId, now());
    if (!result.ok) logger.warn('could not record login', { userId });
    // Signing in still succeeds if the timestamp could not be saved.
    res.status(204).end();
  });

  return app;
}
