# Dice and Deeds

Multiplayer board game. Node, Express, Socket.io and TypeScript on the server;
React, Vite, Tailwind and TypeScript on the web; Supabase for accounts and
game records.

```
apps/server        game server: rooms, sessions, results -> Supabase (service role)
apps/web           web app: sign in (anon key + Row Level Security)
packages/shared    generated Supabase types, domain values, Socket.io contract
supabase/
  migrations/      schema, RLS, end_game(), report views
  seed.sql         5 demo players, 4 rooms (safe to re-run)
  seed_cleanup.sql removes only the demo data
  tests/database/  pgTAP tests
  queries/         reports for the SQL editor: profiles, rooms, play time
```

## Set up

```sh
npm install
cp apps/server/.env.example apps/server/.env      # add SUPABASE_SERVICE_ROLE_KEY
cp apps/web/.env.example apps/web/.env.local      # add the publishable (anon) key
npm run dev:server
npm run dev:web                                   # http://localhost:5173
```

The service role key goes **only** in `apps/server/.env`. It bypasses Row Level
Security and must never be in the web app or any `VITE_` variable.

### Supabase Auth settings

In the dashboard, under Authentication > URL Configuration, set the Site URL
to where the web app runs (e.g. `http://localhost:5173`) and add
`http://localhost:5173/login` to the redirect URLs, so the confirmation email
link comes back to the app.

### Playing

Sign in, start a room, share its 6-letter code, and the host starts the game.
The rules run only on the game server (`apps/server/src/game/engine.ts`):
₹15,000 to start, ₹2,000 for passing START, doubles roll again (three send you
to PAUSE), rent from the title deeds (doubled for a full colour group), Metro
and utility rent, taxes, Lucky Draw and City Fund cards, even building, half-
price selling, mortgages (+10% to repay), a ₹500 PAUSE fine, and bankruptcy.
A player who takes too long (2 minutes, or 20 seconds if disconnected) has
their turn played for them. Not yet included: auctions and trading.

### Local testing with several players

`apps/server/.env.development.local` (`DEV_FAKE_AUTH=1`) and
`apps/web/.env.development.local` (`VITE_DEV_FAKE_AUTH=1`) let each browser tab
play as a demo player from the seed. Development only; delete both files to
turn it off. `/dev/board` shows the 3D board with sample buildings.

### Seeing the game records

There is no admin page. Paste the queries in `supabase/queries/report.sql`
into the Supabase SQL editor to list profiles, rooms with winner and duration,
and each player's play time.

## Tests

```sh
npm test                               # server and web unit/integration tests
npm run typecheck
LIVE_SUPABASE=1 npm test -w @dnd/web   # also check the live project with the anon key
npm run e2e:live -w @dnd/server        # play real games against the live project, then delete them
supabase test db                       # pgTAP (or paste the test file into the SQL editor)
```

## Restarts

Running games live in the game server's memory. When the server starts, it
marks any room still waiting or playing in the database as abandoned and closes
its open sessions, because no running server can finish it. This keeps play
time from growing forever after a crash or restart. It assumes one game server
process.

The pgTAP file runs inside one transaction that is rolled back, so it leaves
nothing behind.
