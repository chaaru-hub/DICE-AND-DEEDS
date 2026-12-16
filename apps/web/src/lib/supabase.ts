import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { AppDatabase } from '@dnd/shared';

export type BrowserClient = SupabaseClient<AppDatabase>;

const url = import.meta.env.VITE_SUPABASE_URL;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const configError: string | null =
  !url || !anonKey
    ? 'VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are missing. Copy apps/web/.env.example to apps/web/.env.local and fill them in.'
    : null;

/**
 * Public client: anon/publishable key only, so Row Level Security applies to
 * every query. The service role key must never appear in this app.
 */
export const supabase: BrowserClient = createClient<AppDatabase>(
  url ?? 'http://localhost:54321',
  anonKey ?? 'missing-anon-key',
);

export const gameServerUrl = import.meta.env.VITE_GAME_SERVER_URL ?? 'http://localhost:3001';
