-- Removes ONLY the demo data created by seed.sql (fixed ids starting 5eed0000
-- and emails ending @seed.diceanddeeds.test). Real players are not touched.
-- Run it by hand in the SQL editor when you no longer want the demo data.

begin;

-- Rooms first: their room_players and player_sessions go with them.
delete from public.rooms
where id in (
  '5eed0000-0000-4000-8000-000000000101',
  '5eed0000-0000-4000-8000-000000000102',
  '5eed0000-0000-4000-8000-000000000103',
  '5eed0000-0000-4000-8000-000000000104'
);

-- Then the fake accounts; their profiles are deleted by the cascade.
delete from auth.users
where id::text like '5eed0000-0000-4000-8000-%'
  and email like '%@seed.diceanddeeds.test';

commit;
