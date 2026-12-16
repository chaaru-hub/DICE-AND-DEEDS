export interface ServerConfig {
  supabaseUrl: string;
  serviceRoleKey: string;
  port: number;
  clientOrigin: string;
  /** 0 disables the time limit. */
  gameTimeLimitMs: number;
}

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable ${name} (see apps/server/.env.example)`);
  }
  return value;
}

function integer(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const raw = env[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${name} must be a non-negative integer, got "${raw}"`);
  }
  return value;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  return {
    supabaseUrl: required(env, 'SUPABASE_URL'),
    serviceRoleKey: required(env, 'SUPABASE_SERVICE_ROLE_KEY'),
    port: integer(env, 'PORT', 3001),
    clientOrigin: env.CLIENT_ORIGIN?.trim() || 'http://localhost:5173',
    gameTimeLimitMs: integer(env, 'GAME_TIME_LIMIT_MINUTES', 90) * 60_000,
  };
}
