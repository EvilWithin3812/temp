# @circle/api

Express 5 backend: Microsoft sign-in (accounts, sessions), Buy & Sell (listings), Sports (matches +
join requests) and their DMs. Spec: `docs/TECH.md` (Auth, Buy & Sell API, Sports API, State machines). Privacy rules: `docs/PRODUCT.md`.

## Local setup

Needs Node 22, PostgreSQL 16+ and Redis.

```bash
brew install postgresql@16 redis
brew services start postgresql@16 redis
createdb circle && createdb circle_test      # circle_test is for `npm test`
```

1. `cp apps/api/.env.example apps/api/.env`. `.env` is git-ignored; never commit it.
2. From the repo root:

```bash
npm install
npm run db:migrate   # applies apps/api/migrations/*.sql (tracked in public.schema_migrations)
npm run db:seed      # 6 test students, a few listings and matches (dev only, safe to re-run)
npm run dev:api      # http://localhost:3000/api (restarts on change)
npm run dev          # web app on http://localhost:5173; Vite proxies /api to the API
```

The browser always talks to `http://localhost:5173` (`PUBLIC_ORIGIN`), so there is one origin and
no CORS. Try the API directly: `curl -H "X-Dev-User: E23BBAU0107" http://localhost:3000/api/market/listings`.

### Database roles

The first migration creates two login roles with **no password**: `circle_identity` (the only
role that can read `identity.*`) and `circle_content` (`content.*` only). The API connects as
these, never as the owner.

- **Trust auth** (brew default): nothing to do. The URLs in `.env.example` work as they are.
- **Password auth** (e.g. you connect as `postgres` with a password): give the roles passwords
  and put them in the URLs.

  ```sql
  ALTER ROLE circle_identity PASSWORD 'pick-one';
  ALTER ROLE circle_content PASSWORD 'pick-another';
  ```

  ```
  DATABASE_URL=postgres://postgres:YOUR_PASSWORD@localhost:5432/circle
  IDENTITY_DATABASE_URL=postgres://circle_identity:pick-one@localhost:5432/circle
  CONTENT_DATABASE_URL=postgres://circle_content:pick-another@localhost:5432/circle
  ```

  For tests, set `TEST_DATABASE_URL`, `TEST_IDENTITY_DATABASE_URL`, `TEST_CONTENT_DATABASE_URL`
  (and `TEST_REDIS_URL`) the same way, pointing at `circle_test` (defaults: `test/env.ts`).

### Signing in

- **Without the Microsoft secret** (most of the time): set `AUTH_MODE=dev`. Pick a test student
  on You → "Testing as"; the web app sends `X-Dev-User: <enrollment>`. `/api/auth/microsoft/start`
  answers 503 until both Microsoft values are set.
- **Real Microsoft sign-in**: set `MICROSOFT_CLIENT_SECRET` (ask Ansh; it lives only in `.env`).
  The app registration must list the redirect URI `${PUBLIC_ORIGIN}/api/auth/microsoft/callback`
  (locally `http://localhost:5173/api/auth/microsoft/callback`). A real session always wins over
  `X-Dev-User`.

### Sports

`/api/sports/*` (`matches`, `matches/:id/requests` for "I'm in", `matches/:id/conversation`,
`requests/:id/accept|decline|withdraw`, `mine`) needs migration `003_sports.sql`. On an existing
local database, just run `npm run db:migrate && npm run db:seed` again: the seed adds four games
(times relative to now, in IST) and skips any its organizer already has upcoming. Try it:
`curl -H "X-Dev-User: E23BBAU0107" http://localhost:3000/api/sports/matches`.

### Resetting an existing local database

Nothing is deployed, so the migrations were rewritten into one fresh set. If your `circle`
database has older migrations applied (`001_market_dm.sql`, `002_drop_ride_name_style.sql`, …):

```bash
dropdb circle && createdb circle
npm run db:migrate && npm run db:seed
```

`circle_test` needs nothing: the test setup rebuilds it from the migrations on every run.

## Environment

| Var | Default | |
|---|---|---|
| `NODE_ENV` | `development` | `development`, `test` or `production` |
| `PORT` | `3000` | |
| `PUBLIC_ORIGIN` | `http://localhost:5173` | The origin the browser sees. Microsoft redirect URI, post-sign-in redirects, Origin check |
| `DATABASE_URL` | (required) | Owner connection: migrations and the dev seed only |
| `IDENTITY_DATABASE_URL` | (required) | As `circle_identity` |
| `CONTENT_DATABASE_URL` | (required) | As `circle_content` |
| `REDIS_URL` | `redis://localhost:6379` | Sessions, sign-in flows, rate limits |
| `AUTH_MODE` | `off` | `dev` also accepts `X-Dev-User` (no live session only) and enables `/api/dev/*`. Refused with `NODE_ENV=production` |
| `MICROSOFT_CLIENT_ID` / `MICROSOFT_CLIENT_SECRET` | (unset) | Both needed for real sign-in; otherwise it answers 503 |

Config errors name the bad variables, never their values.

## Code map

- `src/server.ts`: reads config, opens the identity and content pools and Redis, starts the app.
- `src/app.ts`: `createApp({ config, services, redis, log })`. Middleware (helmet, cookies, 10kb
  JSON, request log, Origin check on non-GET), `/api/auth`, then `/api/*`.
- `src/container.ts`: wires repositories → services (Postgres in the server, memory or Postgres in tests).
- `src/http/`: `validate({ body, params, query })`, `AppError`, the one error handler
  (`{ error: { code, message } }`), `originCheck`, `rateLimit`, `requestLog`.
- `src/modules/<module>/`: `routes` → `service` → `repository` (interface, Postgres, in-memory).
  Each module owns its tables; others import only its `index.ts`.
  - `auth`: Microsoft sign-in (PKCE), Redis sessions, `requireUser` (session, else dev header), `/api/dev`.
  - `accounts`: identity (`identity` schema). Account state machine (`accountMachine.ts`).
    Others get an `AccountRef` (viewer) or a `PublicProfile` (first name + enrollment), keyed by author id.
  - `market`: listings and their state machine (`listingState.ts`). Staff can't list (403).
  - `sports`: matches and join requests, their state machines (`matchState.ts`, `requestState.ts`).
    Shows first names only, so staff can organize and join.
  - `chat`: DMs about a subject (listing or match), read cursors. Owns `DmDirectory`, which market
    and sports use to open DMs; reads subjects through its own `ListingSubjects` / `MatchSubjects`
    ports (wired in `container.ts`), so it imports neither.
- Content tables store **author ids** only, never account ids, and have no foreign keys into identity.
- `migrations/`: plain SQL, applied in name order by `src/db/migrate.ts` (advisory lock).

## Tests

`npm test -w @circle/api` (needs local Postgres + Redis):

- `src/**/*.test.ts`: unit tests on in-memory repositories (market, sports, chat, accounts, dev login, config, seed).
- `test/**/*.test.ts`: integration tests on `circle_test` and Redis db 1 (sign-in flow, rejections,
  sessions, HTTP security, roles and privacy, Buy & Sell and Sports on Postgres).
