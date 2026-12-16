import { createGameServer } from './app';
import { createTokenVerifier, devAuthAllowed } from './auth';
import { loadConfig } from './config';
import { createGameDb, createServiceClient } from './db/gameDb';
import { consoleLogger as logger } from './logger';

const config = loadConfig();
const client = createServiceClient(config.supabaseUrl, config.serviceRoleKey);
const db = createGameDb(client, { logger });
const devAuth = devAuthAllowed();
if (devAuth) logger.warn('DEV_FAKE_AUTH is on: demo players can sign in without a password. Never use this in production.');

async function lookupUsername(playerId: string): Promise<string | null> {
  const { data } = await client.from('profiles').select('username').eq('id', playerId).maybeSingle();
  return data?.username ?? null;
}

const server = createGameServer({
  db,
  verifyToken: createTokenVerifier(client, logger, devAuth),
  clientOrigin: config.clientOrigin,
  logger,
  gameTimeLimitMs: config.gameTimeLimitMs,
  roomOptions: { lookupUsername },
});

// A stray error must never take down every running game.
process.on('unhandledRejection', (reason) => {
  logger.error('unhandled rejection', { reason: reason instanceof Error ? reason.message : String(reason) });
});
process.on('uncaughtException', (error) => {
  logger.error('uncaught exception', { error: error.message, stack: error.stack });
});

let stopping = false;
const stop = (signal: string) => {
  if (stopping) return;
  stopping = true;
  logger.info(`${signal} received, finishing pending database writes`);
  server
    .close()
    .catch((error: unknown) => logger.error('shutdown failed', { error: String(error) }))
    .finally(() => process.exit(0));
};
process.on('SIGINT', () => stop('SIGINT'));
process.on('SIGTERM', () => stop('SIGTERM'));

// Rooms live in memory, so any room still open in the database belongs to an
// earlier run of this server and can never finish. Close it before accepting
// players, so its play time stops counting.
const orphans = await db.abandonOrphanedRooms(new Date());
if (orphans.ok) {
  if (orphans.value.roomIds.length > 0) {
    logger.info(`closed ${orphans.value.roomIds.length} room(s) left open by an earlier run`, {
      roomIds: orphans.value.roomIds,
    });
  }
} else {
  logger.error('could not close rooms left open by an earlier run; starting anyway');
}

server.httpServer.listen(config.port, () => {
  logger.info(`Dice and Deeds server listening on :${config.port}`);
});
