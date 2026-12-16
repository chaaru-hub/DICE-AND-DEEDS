-- =============================================================================
-- Remove the admin portal.
--
-- The game has no admin page any more. Reports are read in the Supabase SQL
-- editor instead (supabase/queries/report.sql), which needs no flag or policy.
--
-- Removes: profiles.is_admin, is_admin(), admin_profiles(), and the admin part
-- of the read policies. Players still read only the rooms they are in, and
-- clients still cannot write anything.
-- =============================================================================

-- 1. Read policies: members only (the admin branch is dropped).
drop policy "rooms_select_member_or_admin" on public.rooms;
create policy "rooms_select_member"
  on public.rooms for select
  to authenticated
  using (private.is_room_member(id));

drop policy "room_players_select_member_or_admin" on public.room_players;
create policy "room_players_select_member"
  on public.room_players for select
  to authenticated
  using (private.is_room_member(room_id));

drop policy "player_sessions_select_member_or_admin" on public.player_sessions;
create policy "player_sessions_select_member"
  on public.player_sessions for select
  to authenticated
  using (private.is_room_member(room_id));

-- 2. Admin functions (public wrappers first, they call the private ones).
drop function public.admin_profiles();
drop function public.is_admin();
drop function private.admin_profiles();
drop function private.is_admin();

-- 3. The flag itself. Every profile has it set to false, so no admin access
--    is lost; the column and its values are removed.
alter table public.profiles drop column is_admin;
