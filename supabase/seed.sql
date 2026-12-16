-- =============================================================================
-- Dice and Deeds: demo data
--
-- 5 fake players and 4 rooms (one waiting, one playing, two finished with
-- different winners), with connection sessions including players who drop and
-- reconnect. Paste into the Supabase SQL editor, or run `supabase db reset`
-- locally.
--
-- Safe to run more than once: every row has a fixed id and is skipped if it
-- already exists. It never changes or deletes other data.
--
-- The fake accounts get random passwords that are not stored anywhere, so
-- nobody can sign in as them. None of them is an admin.
-- All fake emails end in @seed.diceanddeeds.test (see seed_cleanup.sql).
-- =============================================================================

begin;

do $seed$
declare
  n timestamptz := date_trunc('second', now());

  mira   constant uuid := '5eed0000-0000-4000-8000-000000000001';
  tobias constant uuid := '5eed0000-0000-4000-8000-000000000002';
  priya  constant uuid := '5eed0000-0000-4000-8000-000000000003';
  kofi   constant uuid := '5eed0000-0000-4000-8000-000000000004';
  lena   constant uuid := '5eed0000-0000-4000-8000-000000000005';

  r_finished_1 constant uuid := '5eed0000-0000-4000-8000-000000000101';
  r_finished_2 constant uuid := '5eed0000-0000-4000-8000-000000000102';
  r_playing    constant uuid := '5eed0000-0000-4000-8000-000000000103';
  r_waiting    constant uuid := '5eed0000-0000-4000-8000-000000000104';

  -- room timelines
  c1 timestamptz := n - interval '3 days';           -- LUCKYD created
  s1 timestamptz := c1 + interval '5 minutes';       -- started
  e1 timestamptz := s1 + interval '72 minutes';      -- ended
  c2 timestamptz := n - interval '1 day';            -- DEEDSX created
  s2 timestamptz := c2 + interval '3 minutes';
  e2 timestamptz := s2 + interval '90 minutes';      -- time limit
  c3 timestamptz := n - interval '40 minutes';       -- ROLLIN created
  s3 timestamptz := n - interval '35 minutes';
  c4 timestamptz := n - interval '5 minutes';        -- WAITUP created
begin
  -- ---------------------------------------------------------------------------
  -- Users. The on_auth_user_created trigger makes each profile.
  -- ---------------------------------------------------------------------------
  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change
  )
  select
    '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated',
    u.username || '@seed.diceanddeeds.test',
    extensions.crypt(gen_random_uuid()::text, extensions.gen_salt('bf')),
    n - u.age,
    '{"provider":"email","providers":["email"]}'::jsonb,
    jsonb_build_object('username', u.username, 'display_name', u.display_name),
    n - u.age, n - u.age, '', '', '', ''
  from (values
    (mira,   'mira',   'Mira Okafor',   interval '30 days'),
    (tobias, 'tobias', 'Tobias Lindqvist', interval '24 days'),
    (priya,  'priya',  'Priya Raman',   interval '18 days'),
    (kofi,   'kofi',   'Kofi Mensah',   interval '12 days'),
    (lena,   'lena',   'Lena Vogel',    interval '6 days')
  ) as u(id, username, display_name, age)
  on conflict (id) do nothing;

  -- Back-date sign-up and set a last login, only on the first run.
  update public.profiles p
  set created_at = n - v.age,
      last_login_at = n - v.last_login
  from (values
    (mira,   interval '30 days', interval '6 minutes'),
    (tobias, interval '24 days', interval '5 minutes'),
    (priya,  interval '18 days', interval '41 minutes'),
    (kofi,   interval '12 days', interval '41 minutes'),
    (lena,   interval '6 days',  interval '40 minutes')
  ) as v(id, age, last_login)
  where p.id = v.id
    and p.last_login_at is null;

  -- ---------------------------------------------------------------------------
  -- Rooms
  -- ---------------------------------------------------------------------------
  insert into public.rooms
    (id, code, host_id, status, max_players, created_at, started_at, ended_at, winner_id, end_reason, turn_count)
  values
    (r_finished_1, 'LUCKYD', mira,   'finished', 4, c1, s1,   e1,   priya, 'last_player_standing', 64),
    (r_finished_2, 'DEEDSX', tobias, 'finished', 6, c2, s2,   e2,   lena,  'time_limit',           88),
    (r_playing,    'ROLLIN', kofi,   'playing',  4, c3, s3,   null, null,  null,                   22),
    (r_waiting,    'WAITUP', mira,   'waiting',  8, c4, null, null, null,  null,                    0)
  on conflict (id) do nothing;

  insert into public.room_players
    (room_id, player_id, seat, pawn, joined_at, left_at, final_cash, final_net_worth, placement, is_winner, is_bankrupt)
  values
    -- LUCKYD: priya is the last player standing
    (r_finished_1, mira,   0, 'top hat',  c1,                        e1,                         0,    0,    2, false, true),
    (r_finished_1, tobias, 1, 'anchor',   c1 + interval '1 minute',  e1,                         0,    0,    3, false, true),
    (r_finished_1, priya,  2, 'lantern',  c1 + interval '2 minutes', e1,                         2450, 6120, 1, true,  false),
    (r_finished_1, kofi,   3, 'compass',  c1 + interval '3 minutes', s1 + interval '50 minutes', 0,    0,    4, false, true),
    -- DEEDSX: time limit, lena has the highest net worth
    (r_finished_2, tobias, 0, 'anchor',   c2,                        e2,                         300,  2650, 3, false, false),
    (r_finished_2, lena,   1, 'key',      c2 + interval '1 minute',  e2,                         1800, 7400, 1, true,  false),
    (r_finished_2, mira,   2, 'top hat',  c2 + interval '2 minutes', e2,                         900,  5100, 2, false, false),
    -- ROLLIN: in progress
    (r_playing,    kofi,   0, 'compass',  c3,                        null, null, null, null, false, false),
    (r_playing,    priya,  1, 'lantern',  c3 + interval '1 minute',  null, null, null, null, false, false),
    (r_playing,    lena,   2, 'key',      c3 + interval '2 minutes', null, null, null, null, false, false),
    -- WAITUP: lobby
    (r_waiting,    mira,   0, 'top hat',  c4,                        null, null, null, null, false, false),
    (r_waiting,    tobias, 1, 'anchor',   c4 + interval '2 minutes', null, null, null, null, false, false)
  on conflict (room_id, player_id) do nothing;

  -- ---------------------------------------------------------------------------
  -- Connection sessions. Gaps are time a player was disconnected.
  -- ---------------------------------------------------------------------------
  insert into public.player_sessions (id, room_id, player_id, connected_at, disconnected_at)
  values
    -- LUCKYD (game runs s1 .. s1+72m)
    ('5eed0000-0000-4000-8000-000000000201', r_finished_1, mira,   c1,                         e1),
    -- tobias drops at +20m and reconnects at +27m: 65 minutes counted
    ('5eed0000-0000-4000-8000-000000000202', r_finished_1, tobias, c1 + interval '1 minute',   s1 + interval '20 minutes'),
    ('5eed0000-0000-4000-8000-000000000203', r_finished_1, tobias, s1 + interval '27 minutes', e1),
    ('5eed0000-0000-4000-8000-000000000204', r_finished_1, priya,  c1 + interval '2 minutes',  e1),
    -- kofi goes bankrupt at +50m and leaves
    ('5eed0000-0000-4000-8000-000000000205', r_finished_1, kofi,   c1 + interval '3 minutes',  s1 + interval '50 minutes'),

    -- DEEDSX (game runs s2 .. s2+90m)
    ('5eed0000-0000-4000-8000-000000000211', r_finished_2, tobias, c2,                         e2),
    -- lena drops twice: 84 minutes counted
    ('5eed0000-0000-4000-8000-000000000212', r_finished_2, lena,   c2 + interval '1 minute',   s2 + interval '30 minutes'),
    ('5eed0000-0000-4000-8000-000000000213', r_finished_2, lena,   s2 + interval '31 minutes', s2 + interval '61 minutes'),
    ('5eed0000-0000-4000-8000-000000000214', r_finished_2, lena,   s2 + interval '66 minutes', e2),
    ('5eed0000-0000-4000-8000-000000000215', r_finished_2, mira,   c2 + interval '2 minutes',  e2),

    -- ROLLIN (in progress since s3)
    ('5eed0000-0000-4000-8000-000000000221', r_playing,    kofi,   c3,                         null),
    -- priya dropped 10 minutes ago and came back 5 minutes ago
    ('5eed0000-0000-4000-8000-000000000222', r_playing,    priya,  c3 + interval '1 minute',   n - interval '10 minutes'),
    ('5eed0000-0000-4000-8000-000000000223', r_playing,    priya,  n - interval '5 minutes',   null),
    ('5eed0000-0000-4000-8000-000000000224', r_playing,    lena,   c3 + interval '2 minutes',  null),

    -- WAITUP (not started: none of this counts as play time)
    ('5eed0000-0000-4000-8000-000000000231', r_waiting,    mira,   c4,                         null),
    ('5eed0000-0000-4000-8000-000000000232', r_waiting,    tobias, c4 + interval '2 minutes',  null)
  on conflict (id) do nothing;
end
$seed$;

commit;

-- What was seeded
select code, status, host_username, winner_username, duration_seconds, player_count
from public.room_summary
where code in ('LUCKYD', 'DEEDSX', 'ROLLIN', 'WAITUP')
order by created_at;
