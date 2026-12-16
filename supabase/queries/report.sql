-- =============================================================================
-- Dice and Deeds: reports to paste into the Supabase SQL editor.
-- The editor runs as the database owner, so these see every row.
-- Times are hh:mm:ss.
-- =============================================================================


-- 1. Every login profile ------------------------------------------------------
select
  username,
  display_name,
  created_at    as signed_up,
  last_login_at as last_login,
  is_admin
from public.profiles
order by created_at desc;


-- 2. Every room, with winner and duration --------------------------------------
select
  code,
  host_username                                                as host,
  status,
  created_at,
  started_at,
  ended_at,
  to_char(make_interval(secs => duration_seconds), 'HH24:MI:SS') as duration,
  player_count,
  winner_username                                              as winner,
  end_reason
from public.room_summary
order by created_at desc;


-- 3a. Each player's total play time across all rooms ----------------------------
select
  username,
  games_played,
  wins,
  round(win_rate * 100, 1) || '%'                                         as win_rate,
  to_char(make_interval(secs => total_play_seconds), 'HH24:MI:SS')       as total_play_time,
  to_char(make_interval(secs => average_seconds_per_game), 'HH24:MI:SS') as average_per_game,
  last_played_at
from public.player_stats
order by total_play_seconds desc, username;


-- 3b. Each player's play time in each room -------------------------------------
select
  room_code,
  room_status,
  username,
  joined_at,
  to_char(make_interval(secs => play_seconds), 'HH24:MI:SS') as play_time,
  placement,
  is_winner
from public.player_room_playtime
order by room_code, placement nulls last, username;


-- Make someone an admin (replace the username) ----------------------------------
-- update public.profiles set is_admin = true where username = 'YOUR_USERNAME';
