-- =============================================================================
-- Dice and Deeds: data layer
--   tables     : profiles, rooms, room_players, player_sessions
--   trigger    : auth.users insert -> profiles row
--   function   : end_game (service role only)
--   views      : room_summary, player_room_playtime, player_stats (security_invoker)
--   admin RPCs : is_admin(), admin_profiles()
--   security   : RLS on every table; clients may only read; server writes with
--                the service role key.
-- =============================================================================

-- Private schema for helper functions. It is NOT exposed through the Data API,
-- so SECURITY DEFINER helpers here cannot be called directly over REST.
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;


-- -----------------------------------------------------------------------------
-- 1. Tables
-- -----------------------------------------------------------------------------

create table public.profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  username      text not null unique
                check (char_length(username) between 3 and 20),
  display_name  text,
  is_admin      boolean not null default false,
  created_at    timestamptz not null default now(),
  last_login_at timestamptz
);
-- "Alice" and "alice" count as the same username.
create unique index profiles_username_lower_key on public.profiles (lower(username));

create table public.rooms (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique check (code ~ '^[A-Z]{6}$'),
  host_id     uuid references public.profiles (id),
  status      text not null default 'waiting'
              check (status in ('waiting', 'playing', 'finished', 'abandoned')),
  max_players int not null default 8 check (max_players between 2 and 8),
  created_at  timestamptz not null default now(),
  started_at  timestamptz,
  ended_at    timestamptz,
  winner_id   uuid references public.profiles (id),
  end_reason  text check (end_reason in ('last_player_standing', 'time_limit', 'abandoned')),
  turn_count  int not null default 0 check (turn_count >= 0),
  -- A waiting room that is abandoned has ended_at but no started_at, so the
  -- ordering check only applies when both are set.
  constraint rooms_ended_after_started
    check (ended_at is null or started_at is null or ended_at >= started_at)
);

create table public.room_players (
  room_id         uuid not null references public.rooms (id) on delete cascade,
  player_id       uuid not null references public.profiles (id),
  seat            int,
  pawn            text,
  joined_at       timestamptz not null default now(),
  left_at         timestamptz,
  final_cash      int,
  final_net_worth int,
  placement       int check (placement is null or placement >= 1),
  is_winner       boolean not null default false,
  is_bankrupt     boolean not null default false,
  primary key (room_id, player_id)
);

-- One row per connection. Play time only counts time a player was connected.
create table public.player_sessions (
  id              uuid primary key default gen_random_uuid(),
  room_id         uuid not null,
  player_id       uuid not null,
  connected_at    timestamptz not null default now(),
  disconnected_at timestamptz,
  constraint player_sessions_room_player_fkey
    foreign key (room_id, player_id)
    references public.room_players (room_id, player_id) on delete cascade,
  constraint player_sessions_disconnect_after_connect
    check (disconnected_at is null or disconnected_at >= connected_at)
);


-- -----------------------------------------------------------------------------
-- 2. Indexes
-- -----------------------------------------------------------------------------

create index rooms_status_created_at_idx      on public.rooms (status, created_at);
create index room_players_player_id_idx       on public.room_players (player_id);
create index player_sessions_room_player_idx  on public.player_sessions (room_id, player_id);
-- Foreign-key indexes (the performance advisor flags these otherwise).
create index rooms_host_id_idx                on public.rooms (host_id);
create index rooms_winner_id_idx              on public.rooms (winner_id);
-- At most one open session per player per room. This keeps play time from
-- being counted twice and makes "open a session" idempotent on the server.
create unique index player_sessions_one_open_idx
  on public.player_sessions (room_id, player_id)
  where disconnected_at is null;


-- -----------------------------------------------------------------------------
-- 3. Helper functions used by RLS (private schema)
-- -----------------------------------------------------------------------------

create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select p.is_admin from public.profiles p where p.id = (select auth.uid())),
    false
  );
$$;

-- SECURITY DEFINER so the room_players policy can call it without recursing
-- into its own RLS policy.
create or replace function private.is_room_member(p_room_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.room_players rp
    where rp.room_id = p_room_id
      and rp.player_id = (select auth.uid())
  );
$$;

revoke all on function private.is_admin()             from public, anon;
revoke all on function private.is_room_member(uuid)   from public, anon;
grant execute on function private.is_admin()           to authenticated, service_role;
grant execute on function private.is_room_member(uuid) to authenticated, service_role;


-- -----------------------------------------------------------------------------
-- 4. New user -> profile trigger
-- -----------------------------------------------------------------------------
-- Username comes from sign-up metadata ("username"), falling back to the email
-- prefix. Characters other than letters, digits and _ are removed, it is padded
-- to at least 3 characters, cut to 20, and given a numeric suffix if taken.

create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_base      text;
  v_candidate text;
  v_suffix    int := 0;
  v_display   text;
begin
  if exists (select 1 from public.profiles where id = new.id) then
    return new;
  end if;

  v_base := coalesce(
    nullif(btrim(new.raw_user_meta_data ->> 'username'), ''),
    split_part(coalesce(new.email, ''), '@', 1)
  );
  v_base := regexp_replace(coalesce(v_base, ''), '[^A-Za-z0-9_]', '', 'g');
  if char_length(v_base) < 3 then
    v_base := 'player' || v_base;
  end if;
  v_base := left(v_base, 20);

  v_display := nullif(btrim(new.raw_user_meta_data ->> 'display_name'), '');

  loop
    v_candidate := case
      when v_suffix = 0 then v_base
      else left(v_base, 20 - char_length(v_suffix::text)) || v_suffix::text
    end;

    if not exists (
      select 1 from public.profiles where lower(username) = lower(v_candidate)
    ) then
      begin
        insert into public.profiles (id, username, display_name)
        values (new.id, v_candidate, coalesce(v_display, v_candidate));
        return new;
      exception when unique_violation then
        -- Another sign-up took the same name at the same moment; try the next.
        null;
      end;
    end if;

    v_suffix := v_suffix + 1;
    if v_suffix > 99999 then
      raise exception 'handle_new_user: could not find a free username for %', v_base;
    end if;
  end loop;
end;
$$;

revoke all on function private.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();


-- -----------------------------------------------------------------------------
-- 5. end_game (service role only)
-- -----------------------------------------------------------------------------
-- p_results: JSON array, one object per player:
--   [{ "player_id": "...", "final_cash": 1200, "final_net_worth": 3400,
--      "placement": 1, "is_winner": true, "is_bankrupt": false }, ...]
-- Idempotent: calling it again for a room that is already finished does nothing.

create or replace function public.end_game(
  p_room_id   uuid,
  p_winner_id uuid,
  p_reason    text,
  p_results   jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_room public.rooms%rowtype;
  v_now  timestamptz := now();
begin
  if p_reason is null
     or p_reason not in ('last_player_standing', 'time_limit', 'abandoned') then
    raise exception 'end_game: invalid reason %', p_reason using errcode = '22023';
  end if;

  if p_results is not null and jsonb_typeof(p_results) <> 'array' then
    raise exception 'end_game: p_results must be a JSON array' using errcode = '22023';
  end if;

  select * into v_room from public.rooms where id = p_room_id for update;
  if not found then
    raise exception 'end_game: room % not found', p_room_id using errcode = 'P0002';
  end if;

  if v_room.status = 'finished' then
    return;  -- already ended: idempotent no-op
  end if;

  if v_room.started_at is null then
    raise exception 'end_game: room % has not started', p_room_id using errcode = '22023';
  end if;

  if p_winner_id is not null and not exists (
    select 1 from public.room_players
    where room_id = p_room_id and player_id = p_winner_id
  ) then
    raise exception 'end_game: winner % is not in room %', p_winner_id, p_room_id
      using errcode = '22023';
  end if;

  update public.rooms
  set status     = 'finished',
      ended_at   = coalesce(ended_at, greatest(v_now, started_at)),
      winner_id  = p_winner_id,
      end_reason = p_reason
  where id = p_room_id;

  -- Default is_winner from p_winner_id, then apply per-player results.
  update public.room_players
  set is_winner = (player_id = p_winner_id)
  where room_id = p_room_id;

  update public.room_players rp
  set final_cash      = r.final_cash,
      final_net_worth = r.final_net_worth,
      placement       = r.placement,
      is_winner       = coalesce(r.is_winner, rp.player_id = p_winner_id),
      is_bankrupt     = coalesce(r.is_bankrupt, false)
  from jsonb_to_recordset(coalesce(p_results, '[]'::jsonb)) as r(
    player_id       uuid,
    final_cash      int,
    final_net_worth int,
    placement       int,
    is_winner       boolean,
    is_bankrupt     boolean
  )
  where rp.room_id = p_room_id
    and rp.player_id = r.player_id;

  update public.player_sessions
  set disconnected_at = greatest(v_now, connected_at)
  where room_id = p_room_id
    and disconnected_at is null;

  update public.room_players
  set left_at = v_now
  where room_id = p_room_id
    and left_at is null;
end;
$$;

revoke all on function public.end_game(uuid, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.end_game(uuid, uuid, text, jsonb) to service_role;


-- -----------------------------------------------------------------------------
-- 6. Reporting views (security_invoker: the caller's RLS applies)
-- -----------------------------------------------------------------------------

create view public.room_summary
with (security_invoker = true)
as
select
  r.id          as room_id,
  r.code,
  h.username    as host_username,
  r.status,
  r.created_at,
  r.started_at,
  r.ended_at,
  case
    when r.started_at is null     then null
    when r.ended_at is not null   then floor(extract(epoch from (r.ended_at - r.started_at)))::bigint
    when r.status = 'playing'     then floor(extract(epoch from (now() - r.started_at)))::bigint
  end           as duration_seconds,
  (select count(*) from public.room_players rp where rp.room_id = r.id)::int as player_count,
  w.username    as winner_username,
  r.end_reason,
  r.turn_count
from public.rooms r
left join public.profiles h on h.id = r.host_id
left join public.profiles w on w.id = r.winner_id;

-- Play time = connected time that falls inside [started_at, ended_at or now()].
create view public.player_room_playtime
with (security_invoker = true)
as
select
  rp.room_id,
  r.code        as room_code,
  r.status      as room_status,
  rp.player_id,
  p.username,
  rp.joined_at,
  case
    when r.started_at is null then 0::bigint
    else coalesce((
      select floor(sum(greatest(0, extract(epoch from (
               least(coalesce(s.disconnected_at, now()), coalesce(r.ended_at, now()))
               - greatest(s.connected_at, r.started_at)
             )))))::bigint
      from public.player_sessions s
      where s.room_id = rp.room_id
        and s.player_id = rp.player_id
    ), 0::bigint)
  end           as play_seconds,
  rp.placement,
  rp.is_winner
from public.room_players rp
join public.rooms    r on r.id = rp.room_id
join public.profiles p on p.id = rp.player_id;

-- games_played and wins count finished games. total_play_seconds counts every
-- room (including one in progress); the average uses finished games only.
create view public.player_stats
with (security_invoker = true)
as
select
  p.id       as player_id,
  p.username,
  count(*) filter (where r.status = 'finished')::int                  as games_played,
  count(*) filter (where r.status = 'finished' and rp.is_winner)::int as wins,
  case
    when count(*) filter (where r.status = 'finished') = 0 then 0::numeric
    else round(
      (count(*) filter (where r.status = 'finished' and rp.is_winner))::numeric
      / count(*) filter (where r.status = 'finished'), 4)
  end                                                                 as win_rate,
  coalesce(sum(pt.play_seconds), 0)::bigint                           as total_play_seconds,
  case
    when count(*) filter (where r.status = 'finished') = 0 then 0::bigint
    else (coalesce(sum(pt.play_seconds) filter (where r.status = 'finished'), 0)
          / count(*) filter (where r.status = 'finished'))::bigint
  end                                                                 as average_seconds_per_game,
  max(coalesce(r.ended_at, now())) filter (where r.started_at is not null) as last_played_at
from public.profiles p
left join public.room_players rp on rp.player_id = p.id
left join public.rooms r on r.id = rp.room_id
left join public.player_room_playtime pt
       on pt.room_id = rp.room_id and pt.player_id = rp.player_id
group by p.id, p.username;


-- -----------------------------------------------------------------------------
-- 7. Admin RPCs
-- -----------------------------------------------------------------------------
-- Normal users can only see id/username/display_name of profiles. The admin
-- report needs sign-up and last-login times, so it reads them through this
-- function, which refuses anyone whose profiles.is_admin is false.

create or replace function private.admin_profiles()
returns table (
  id            uuid,
  username      text,
  display_name  text,
  is_admin      boolean,
  created_at    timestamptz,
  last_login_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;
  return query
    select p.id, p.username, p.display_name, p.is_admin, p.created_at, p.last_login_at
    from public.profiles p
    order by p.created_at desc;
end;
$$;

revoke all on function private.admin_profiles() from public, anon;
grant execute on function private.admin_profiles() to authenticated, service_role;

-- Thin SECURITY INVOKER wrappers in public, callable over the Data API.
create or replace function public.admin_profiles()
returns table (
  id            uuid,
  username      text,
  display_name  text,
  is_admin      boolean,
  created_at    timestamptz,
  last_login_at timestamptz
)
language sql
stable
security invoker
set search_path = ''
as $$
  select * from private.admin_profiles();
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select private.is_admin();
$$;

revoke all on function public.admin_profiles() from public, anon;
revoke all on function public.is_admin()       from public, anon;
grant execute on function public.admin_profiles() to authenticated, service_role;
grant execute on function public.is_admin()       to authenticated, service_role;


-- -----------------------------------------------------------------------------
-- 8. Privileges and Row Level Security
-- -----------------------------------------------------------------------------

alter table public.profiles        enable row level security;
alter table public.rooms           enable row level security;
alter table public.room_players    enable row level security;
alter table public.player_sessions enable row level security;

-- Start from nothing for client roles, then grant only what is needed.
revoke all on table public.profiles, public.rooms, public.room_players, public.player_sessions
  from anon, authenticated;
revoke all on table public.room_summary, public.player_room_playtime, public.player_stats
  from anon, authenticated;

-- profiles: signed-in users read id/username/display_name of everyone, and may
-- change only their own username/display_name (never is_admin or timestamps).
grant select (id, username, display_name) on public.profiles to authenticated;
grant update (username, display_name)     on public.profiles to authenticated;

-- rooms / room_players / player_sessions: read-only for signed-in users.
grant select on public.rooms, public.room_players, public.player_sessions to authenticated;
grant select on public.room_summary, public.player_room_playtime, public.player_stats to authenticated;

-- The server (service role) writes everything. It bypasses RLS.
grant all on table public.profiles, public.rooms, public.room_players, public.player_sessions
  to service_role;
grant select on public.room_summary, public.player_room_playtime, public.player_stats
  to service_role;

create policy "profiles_select_signed_in"
  on public.profiles for select
  to authenticated
  using (true);

create policy "profiles_update_own"
  on public.profiles for update
  to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

create policy "rooms_select_member_or_admin"
  on public.rooms for select
  to authenticated
  using ((select private.is_admin()) or private.is_room_member(id));

create policy "room_players_select_member_or_admin"
  on public.room_players for select
  to authenticated
  using ((select private.is_admin()) or private.is_room_member(room_id));

create policy "player_sessions_select_member_or_admin"
  on public.player_sessions for select
  to authenticated
  using ((select private.is_admin()) or private.is_room_member(room_id));

-- No insert / update / delete policies on rooms, room_players or
-- player_sessions, and no insert / delete policies on profiles: with RLS on,
-- clients cannot write them.
