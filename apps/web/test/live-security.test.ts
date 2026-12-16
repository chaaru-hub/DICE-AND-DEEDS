/**
 * Live checks against the real Supabase project with the public anon key, the
 * same key the browser has. Skipped unless LIVE_SUPABASE=1:
 *
 *   LIVE_SUPABASE=1 npm test -w @dnd/web
 *
 * Read-only: every request here is expected to be refused.
 */
import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import type { AppDatabase } from '@dnd/shared';

const url = import.meta.env.VITE_SUPABASE_URL;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
const live = process.env.LIVE_SUPABASE === '1' && Boolean(url && anonKey);

describe.skipIf(!live)('anon key against the live project', () => {
  const anon = createClient<AppDatabase>(url ?? '', anonKey ?? '', { auth: { persistSession: false } });

  it('cannot call end_game', async () => {
    const { error } = await anon.rpc('end_game', {
      p_room_id: '5eed0000-0000-4000-8000-000000000103',
      p_winner_id: null,
      p_reason: 'abandoned',
      p_results: [],
    });
    expect(error).not.toBeNull();
    // 42501: permission denied (PostgREST may also hide the function entirely)
    expect(['42501', 'PGRST202']).toContain(error?.code);
  });

  it('cannot read rooms, sessions, profiles or the report views', async () => {
    const probes = {
      rooms: () => anon.from('rooms').select('*').limit(1),
      room_players: () => anon.from('room_players').select('*').limit(1),
      player_sessions: () => anon.from('player_sessions').select('*').limit(1),
      profiles: () => anon.from('profiles').select('id, username').limit(1),
      room_summary: () => anon.from('room_summary').select('*').limit(1),
      player_stats: () => anon.from('player_stats').select('*').limit(1),
    };
    for (const [table, probe] of Object.entries(probes)) {
      const { data, error } = await probe();
      expect({ table, rows: data?.length ?? 0 }).toEqual({ table, rows: 0 });
      expect(error?.code, table).toBe('42501');
    }
  });

  it('cannot write rooms', async () => {
    const { error } = await anon.from('rooms').insert({ code: 'ANONXX' });
    expect(error?.code).toBe('42501');
  });

  it('cannot use the admin report function', async () => {
    const { error } = await anon.rpc('admin_profiles');
    expect(error).not.toBeNull();
  });
});
