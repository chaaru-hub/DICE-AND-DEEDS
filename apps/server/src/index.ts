import { createGameServer } from './app';
import { createTokenVerifier } from './auth';
import { loadConfig } from './config';
import { createGameDb, createServiceClient } from './db/gameDb';
import { consoleLogger as logger } from './logger';

const config = loadConfig();
const client = createServiceClient(config.supabaseUrl, config.serviceRoleKey);
const db = createGameDb(client, { logger });

const server = createGameServer({
  db,
  verifyToken: createTokenVerifier(client, logger),
  clientOrigin: config.clientOrigin,
  logger,
  gameTimeLimitMs: config.gameTimeLimitMs,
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
