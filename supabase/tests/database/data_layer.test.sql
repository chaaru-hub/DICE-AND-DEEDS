-- =============================================================================
-- Dice and Deeds: database tests (pgTAP)
--
-- Run with `supabase test db`, or paste the whole file into the SQL editor.
-- Everything happens inside one transaction that is rolled back at the end,
-- so it never leaves data behind (pgTAP itself is only installed for the
-- duration of the run).
--
-- Each test_* function runs on fresh fixtures from setup_fixtures():
--   TSTFIN  finished an hour after it started; bob dropped for 20 minutes
--   TSTPLA  playing for 30 minutes; bob dropped for 10 minutes
--   TSTWAI  waiting room, carol only
--   users   alice_t, bob_t (TSTFIN, TSTPLA), carol_t (TSTWAI), admin_t (is_admin)
-- now() is fixed for the whole transaction, so time-based results are exact.
-- =============================================================================

begin;

create extension if not exists pgtap with schema extensions;
create schema dnd_tests;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create function dnd_tests.uid(name text) returns uuid language sql immutable as $$
  select case name
    when 'alice' then '7e570000-0000-4000-8000-00000000000a'
    when 'bob'   then '7e570000-0000-4000-8000-00000000000b'
    when 'carol' then '7e570000-0000-4000-8000-00000000000c'
    when 'admin' then '7e570000-0000-4000-8000-00000000000d'
  end::uuid;
$$;

create function dnd_tests.room(code text) returns uuid language sql stable as $$
  select id from public.rooms where rooms.code = room.code;
$$;

-- Runs p_sql as a client role (anon or authenticated, as user p_user) and
-- returns 'ok' or the SQLSTATE of the error it raised.
create function dnd_tests.try_as(p_role text, p_user text, p_sql text) returns text
language plpgsql as $$
declare
  v_result text := 'ok';
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', dnd_tests.uid(p_user), 'role', p_role)::text, true);
  execute format('set local role %I', p_role);
  begin
    execute p_sql;
  exception when others then
    v_result := sqlstate;
  end;
  execute 'reset role';
  return v_result;
end;
$$;

-- Counts the rows a client role can see from p_query.
create function dnd_tests.count_as(p_role text, p_user text, p_query text) returns bigint
language plpgsql as $$
declare
  v_count bigint;
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', dnd_tests.uid(p_user), 'role', p_role)::text, true);
  execute format('set local role %I', p_role);
  execute format('select count(*) from (%s) q', p_query) into v_count;
  execute 'reset role';
  return v_count;
end;
$$;

create function dnd_tests.setup_fixtures() returns setof text
language plpgsql as $$
declare
  t0 timestamptz := now() - interval '3 hours';  -- TSTFIN start
  sp timestamptz := now() - interval '30 minutes'; -- TSTPLA start
  a uuid := dnd_tests.uid('alice');
  b uuid := dnd_tests.uid('bob');
  c uuid := dnd_tests.uid('carol');
  d uuid := dnd_tests.uid('admin');
  fin uuid := gen_random_uuid();
  pla uuid := gen_random_uuid();
  wai uuid := gen_random_uuid();
begin
  insert into auth.users (instance_id, id, aud, role, email, raw_user_meta_data, created_at, updated_at)
  values
    ('00000000-0000-0000-0000-000000000000', a, 'authenticated', 'authenticated', 'alice@tests.invalid', '{"username":"alice_t"}', now(), now()),
    ('00000000-0000-0000-0000-000000000000', b, 'authenticated', 'authenticated', 'bob@tests.invalid',   '{"username":"bob_t"}',   now(), now()),
    ('00000000-0000-0000-0000-000000000000', c, 'authenticated', 'authenticated', 'carol@tests.invalid', '{"username":"carol_t"}', now(), now()),
    ('00000000-0000-0000-0000-000000000000', d, 'authenticated', 'authenticated', 'admin@tests.invalid', '{"username":"admin_t"}', now(), now());
  update public.profiles set is_admin = true where id = d;

  insert into public.rooms (id, code, host_id, status, created_at, started_at, ended_at, winner_id, end_reason)
  values
    (fin, 'TSTFIN', a, 'finished', t0 - interval '15 minutes', t0, t0 + interval '60 minutes', a, 'last_player_standing'),
    (pla, 'TSTPLA', a, 'playing',  sp - interval '10 minutes', sp, null, null, null),
    (wai, 'TSTWAI', c, 'waiting',  now() - interval '5 minutes', null, null, null, null);

  insert into public.room_players (room_id, player_id, seat, joined_at, placement, is_winner)
  values
    (fin, a, 0, t0 - interval '15 minutes', 1, true),
    (fin, b, 1, t0 - interval '12 minutes', 2, false),
    (pla, a, 0, sp - interval '10 minutes', null, false),
    (pla, b, 1, sp - interval '8 minutes',  null, false),
    (wai, c, 0, now() - interval '5 minutes', null, false);

  insert into public.player_sessions (room_id, player_id, connected_at, disconnected_at)
  values
    -- TSTFIN: alice connected 10 min before the start; bob away 20..40 min
    (fin, a, t0 - interval '10 minutes', t0 + interval '60 minutes'),
    (fin, b, t0,                         t0 + interval '20 minutes'),
    (fin, b, t0 + interval '40 minutes', t0 + interval '60 minutes'),
    -- TSTPLA: alice connected throughout; bob away from 20 to 10 minutes ago
    (pla, a, sp,                         null),
    (pla, b, sp - interval '5 minutes',  now() - interval '20 minutes'),
    (pla, b, now() - interval '10 minutes', null),
    -- TSTWAI: game not started, so none of this is play time
    (wai, c, now() - interval '5 minutes', null);
  return;
end;
$$;

-- ---------------------------------------------------------------------------
-- Play time
-- ---------------------------------------------------------------------------

create function dnd_tests.test_play_time_excludes_disconnected_gaps() returns setof text
language plpgsql as $$
begin
  return next is(
    (select play_seconds from public.player_room_playtime where room_code = 'TSTFIN' and username = 'bob_t'),
    2400::bigint,
    'bob was away 20 of the 60 minutes, so only 40 minutes count');
  return next is(
    (select play_seconds from public.player_room_playtime where room_code = 'TSTFIN' and username = 'alice_t'),
    3600::bigint,
    'time connected before the game started does not count');
end;
$$;

create function dnd_tests.test_play_time_of_a_running_game() returns setof text
language plpgsql as $$
begin
  return next is(
    (select play_seconds from public.player_room_playtime where room_code = 'TSTPLA' and username = 'alice_t'),
    1800::bigint,
    'an open session counts up to now');
  return next is(
    (select play_seconds from public.player_room_playtime where room_code = 'TSTPLA' and username = 'bob_t'),
    1200::bigint,
    'a reconnect in a running game: 10 + 10 minutes, the gap excluded');
  return next is(
    (select play_seconds from public.player_room_playtime where room_code = 'TSTWAI' and username = 'carol_t'),
    0::bigint,
    'a waiting room has no play time');
end;
$$;

create function dnd_tests.test_player_stats_totals() returns setof text
language plpgsql as $$
begin
  return next results_eq(
    $q$ select games_played, wins, total_play_seconds, average_seconds_per_game
        from public.player_stats where username = 'bob_t' $q$,
    $q$ values (1, 0, 3600::bigint, 2400::bigint) $q$,
    'bob: 1 finished game, 0 wins, 40 + 20 minutes in total, 40 minutes per finished game');
  return next is(
    (select win_rate from public.player_stats where username = 'alice_t'),
    1::numeric,
    'alice won her only finished game');
end;
$$;

-- ---------------------------------------------------------------------------
-- end_game and room_summary
-- ---------------------------------------------------------------------------

create function dnd_tests.test_winner_appears_in_room_summary() returns setof text
language plpgsql as $$
begin
  return next is(
    (select winner_username from public.room_summary where code = 'TSTFIN'),
    'alice_t',
    'room_summary shows the winner of a finished room');
  return next is(
    (select duration_seconds from public.room_summary where code = 'TSTFIN'),
    3600::bigint,
    'duration is ended_at minus started_at');
  return next is(
    (select duration_seconds from public.room_summary where code = 'TSTPLA'),
    1800::bigint,
    'a running game counts up to now');
  return next is(
    (select duration_seconds from public.room_summary where code = 'TSTWAI'),
    null::bigint,
    'a room that has not started has no duration');
end;
$$;

create function dnd_tests.test_end_game_records_results() returns setof text
language plpgsql as $$
declare
  r uuid := dnd_tests.room('TSTPLA');
  first_end timestamptz;
begin
  perform public.end_game(r, dnd_tests.uid('bob'), 'time_limit', jsonb_build_array(
    jsonb_build_object('player_id', dnd_tests.uid('bob'),   'final_cash', 900, 'final_net_worth', 4000, 'placement', 1, 'is_winner', true,  'is_bankrupt', false),
    jsonb_build_object('player_id', dnd_tests.uid('alice'), 'final_cash', 0,   'final_net_worth', 0,    'placement', 2, 'is_winner', false, 'is_bankrupt', true)));

  return next results_eq(
    format($q$ select status, winner_username, end_reason, duration_seconds from public.room_summary where room_id = %L $q$, r),
    $q$ values ('finished'::text, 'bob_t'::text, 'time_limit'::text, 1800::bigint) $q$,
    'end_game finishes the room and the winner shows in room_summary');
  return next results_eq(
    format($q$ select placement, final_net_worth, is_winner, is_bankrupt, left_at is not null
               from public.room_players where room_id = %L order by placement $q$, r),
    $q$ values (1, 4000, true, false, true), (2, 0, false, true, true) $q$,
    'end_game writes each player''s result and left_at');
  return next is(
    (select count(*) from public.player_sessions where room_id = r and disconnected_at is null),
    0::bigint,
    'end_game closes open sessions');

  select ended_at into first_end from public.rooms where id = r;
  perform public.end_game(r, dnd_tests.uid('alice'), 'last_player_standing', '[]');
  return next results_eq(
    format($q$ select winner_username, end_reason from public.room_summary where room_id = %L $q$, r),
    $q$ values ('bob_t'::text, 'time_limit'::text) $q$,
    'calling end_game again changes nothing');
  return next is((select ended_at from public.rooms where id = r), first_end, 'ended_at is kept');
end;
$$;

create function dnd_tests.test_end_game_rejects_bad_input() returns setof text
language plpgsql as $$
begin
  return next throws_ok(
    format('select public.end_game(%L, %L, %L, %L)', dnd_tests.room('TSTPLA'), dnd_tests.uid('carol'), 'time_limit', '[]'),
    '22023', null, 'the winner must be in the room');
  return next throws_ok(
    format('select public.end_game(%L, null, %L, %L)', dnd_tests.room('TSTPLA'), 'rage_quit', '[]'),
    '22023', null, 'the reason must be a known one');
  return next throws_ok(
    format('select public.end_game(%L, null, %L, %L)', dnd_tests.room('TSTWAI'), 'abandoned', '[]'),
    '22023', null, 'a room that never started cannot be ended');
end;
$$;

-- ---------------------------------------------------------------------------
-- Row Level Security: reading
-- ---------------------------------------------------------------------------

create function dnd_tests.test_user_reads_only_their_rooms() returns setof text
language plpgsql as $$
begin
  return next is(dnd_tests.count_as('authenticated', 'carol', $q$ select 1 from public.rooms where code like 'TST%' $q$), 1::bigint,
    'carol sees only her own room');
  return next is(dnd_tests.count_as('authenticated', 'carol', $q$ select 1 from public.rooms where code in ('TSTFIN', 'TSTPLA') $q$), 0::bigint,
    'carol cannot read rooms she is not in');
  return next is(dnd_tests.count_as('authenticated', 'carol',
    format($q$ select 1 from public.room_players where room_id = %L $q$, dnd_tests.room('TSTPLA'))), 0::bigint,
    'carol cannot read the players of another room');
  return next is(dnd_tests.count_as('authenticated', 'carol',
    format($q$ select 1 from public.player_sessions where room_id = %L $q$, dnd_tests.room('TSTPLA'))), 0::bigint,
    'carol cannot read the sessions of another room');
  return next is(dnd_tests.count_as('authenticated', 'carol', $q$ select 1 from public.room_summary where code in ('TSTFIN', 'TSTPLA') $q$), 0::bigint,
    'the room_summary view applies the same rule');
  return next is(dnd_tests.count_as('authenticated', 'carol', $q$ select 1 from public.player_room_playtime where room_code in ('TSTFIN', 'TSTPLA') $q$), 0::bigint,
    'the player_room_playtime view applies the same rule');
  return next is(dnd_tests.count_as('authenticated', 'alice', $q$ select 1 from public.rooms where code like 'TST%' $q$), 2::bigint,
    'alice sees the two rooms she plays in');
  return next is(dnd_tests.count_as('authenticated', 'alice', $q$ select 1 from public.room_players where player_id <> auth.uid() and room_id in (select id from public.rooms where code like 'TST%') $q$), 2::bigint,
    'alice sees the other players in her rooms');
end;
$$;

create function dnd_tests.test_profiles_expose_only_public_columns() returns setof text
language plpgsql as $$
begin
  return next is(dnd_tests.count_as('authenticated', 'carol', $q$ select username, display_name from public.profiles where username like '%\_t' $q$), 4::bigint,
    'signed-in users can read every username and display name');
  return next is(dnd_tests.try_as('authenticated', 'carol', $q$ select last_login_at from public.profiles $q$), '42501',
    'but not last login');
  return next is(dnd_tests.try_as('authenticated', 'carol', $q$ select is_admin from public.profiles $q$), '42501',
    'or the admin flag');
  return next is(dnd_tests.try_as('authenticated', 'carol', $q$ select * from public.admin_profiles() $q$), '42501',
    'admin_profiles() refuses a normal user');
end;
$$;

create function dnd_tests.test_admin_reads_everything() returns setof text
language plpgsql as $$
begin
  return next is(dnd_tests.count_as('authenticated', 'admin', $q$ select 1 from public.rooms where code like 'TST%' $q$), 3::bigint,
    'the admin sees every room');
  return next is(dnd_tests.count_as('authenticated', 'admin', $q$ select 1 from public.player_sessions where room_id in (select id from public.rooms where code like 'TST%') $q$), 7::bigint,
    'the admin sees every session');
  return next is(dnd_tests.count_as('authenticated', 'admin', $q$ select 1 from public.admin_profiles() where username like '%\_t' $q$), 4::bigint,
    'admin_profiles() works for the admin');
end;
$$;

create function dnd_tests.test_anon_reads_nothing() returns setof text
language plpgsql as $$
begin
  return next is(dnd_tests.try_as('anon', 'alice', $q$ select 1 from public.rooms $q$), '42501', 'anon cannot read rooms');
  return next is(dnd_tests.try_as('anon', 'alice', $q$ select 1 from public.profiles $q$), '42501', 'anon cannot read profiles');
  return next is(dnd_tests.try_as('anon', 'alice', $q$ select 1 from public.room_summary $q$), '42501', 'anon cannot read room_summary');
  return next is(dnd_tests.try_as('anon', 'alice', $q$ select 1 from public.player_stats $q$), '42501', 'anon cannot read player_stats');
end;
$$;

-- ---------------------------------------------------------------------------
-- Row Level Security: writing
-- ---------------------------------------------------------------------------

create function dnd_tests.test_user_cannot_write_any_table() returns setof text
language plpgsql as $$
declare
  stmt text;
  stmts text[] := array[
    $q$ insert into public.rooms (code) values ('HACKED') $q$,
    $q$ update public.rooms set status = 'abandoned' where code = 'TSTPLA' $q$,
    $q$ delete from public.rooms where code = 'TSTPLA' $q$,
    format($q$ insert into public.room_players (room_id, player_id) values (%L, %L) $q$, dnd_tests.room('TSTPLA'), dnd_tests.uid('carol')),
    $q$ update public.room_players set is_winner = true $q$,
    $q$ delete from public.room_players $q$,
    format($q$ insert into public.player_sessions (room_id, player_id) values (%L, %L) $q$, dnd_tests.room('TSTPLA'), dnd_tests.uid('alice')),
    $q$ update public.player_sessions set disconnected_at = null $q$,
    $q$ delete from public.player_sessions $q$,
    $q$ insert into public.profiles (id, username) values (gen_random_uuid(), 'sneaky') $q$,
    $q$ delete from public.profiles $q$,
    $q$ update public.profiles set is_admin = true where id = auth.uid() $q$,
    $q$ update public.profiles set last_login_at = now() where id = auth.uid() $q$
  ];
begin
  foreach stmt in array stmts loop
    return next is(dnd_tests.try_as('authenticated', 'alice', stmt), '42501', 'denied: ' || btrim(stmt));
  end loop;
  foreach stmt in array stmts loop
    return next is(dnd_tests.try_as('anon', 'alice', stmt), '42501', 'denied for anon: ' || btrim(stmt));
  end loop;
end;
$$;

create function dnd_tests.test_user_edits_only_own_profile() returns setof text
language plpgsql as $$
begin
  perform dnd_tests.try_as('authenticated', 'alice',
    format($q$ update public.profiles set display_name = 'hacked' where id = %L $q$, dnd_tests.uid('bob')));
  return next is((select display_name from public.profiles where id = dnd_tests.uid('bob')), 'bob_t',
    'alice cannot change bob''s profile');
  return next is(dnd_tests.try_as('authenticated', 'alice',
    $q$ update public.profiles set display_name = 'Alice T' where id = auth.uid() $q$), 'ok',
    'alice can change her own display name');
  return next is((select display_name from public.profiles where id = dnd_tests.uid('alice')), 'Alice T',
    'and the change is saved');
end;
$$;

-- ---------------------------------------------------------------------------
-- end_game is for the service role only
-- ---------------------------------------------------------------------------

create function dnd_tests.test_end_game_is_service_role_only() returns setof text
language plpgsql as $$
declare
  call text := format($q$ select public.end_game(%L, null, 'abandoned', '[]') $q$, dnd_tests.room('TSTPLA'));
begin
  return next is(dnd_tests.try_as('anon', 'alice', call), '42501', 'the anon key cannot call end_game');
  return next is(dnd_tests.try_as('authenticated', 'alice', call), '42501', 'a signed-in player cannot call end_game');
  return next is((select status from public.rooms where code = 'TSTPLA'), 'playing', 'the room is still playing');
  return next ok(not has_function_privilege('anon', 'public.end_game(uuid, uuid, text, jsonb)', 'execute'), 'anon has no EXECUTE');
  return next ok(not has_function_privilege('authenticated', 'public.end_game(uuid, uuid, text, jsonb)', 'execute'), 'authenticated has no EXECUTE');
  return next ok(has_function_privilege('service_role', 'public.end_game(uuid, uuid, text, jsonb)', 'execute'), 'service_role has EXECUTE');
end;
$$;

select * from runtests('dnd_tests'::name);

rollback;
