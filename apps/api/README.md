# @circle/api

Express 5 backend: Microsoft sign-in (accounts, sessions), Buy & Sell (listings), Sports (matches +
join requests), Rides (rides + seat requests), Lost & Found (posts + photos) and their DMs. Spec: `docs/TECH.md` (Auth, Buy & Sell API, Sports API, State machines). Privacy rules: `docs/PRODUCT.md`.

## Local setup

Needs Node 22 and PostgreSQL 16+ (no Redis: sessions, sign-in flows and rate limits are Postgres tables).

```bash
brew install postgresql@16
brew services start postgresql@16
createdb circle && createdb circle_test      # circle_test is for `npm test`
```

1. `cp apps/api/.env.example apps/api/.env`. `.env` is git-ignored; never commit it.
2. From the repo root:

```bash
npm install
npm run db:migrate   # applies apps/api/migrations/*.sql (tracked in public.schema_migrations)
npm run db:seed      # 6 test students, a few listings, matches, rides, lost & found posts and feed posts (dev only, safe to re-run)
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
  the same way, pointing at `circle_test` (defaults: `test/env.ts`).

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

### Rides

`/api/rides*` (`GET /` and `POST /`, `GET /:id`, `POST /:id/requests` for "Ask for a seat",
`requests/:id/accept|decline|withdraw`, `POST /:id/leave`, `mine`) needs migration `004_rides.sql`. `seatsTotal`
counts the owner; accepting the last seat makes the ride `full` and auto-declines everyone still
waiting (`declinedBecauseFull`), all under one row lock. Ride DMs then only accept messages from
accepted riders and the owner with them (`canReply`; otherwise `POST /api/messages/:id/messages`
answers 409). Leaving: an accepted rider can give the seat back before departure
(`POST /api/rides/:id/leave` → 204; the request becomes `left` and a `full` ride reopens, under the
same row lock; 403 for the owner, 409 unless accepted or once departed/closed). First names only, so staff can offer and ask for rides. As with Sports, run
`npm run db:migrate && npm run db:seed`: the seed adds four rides (one full, with an auto-declined
request) and skips any whose owner already has an upcoming ride to that destination. Try it:
`curl -H "X-Dev-User: E23BBAU0107" http://localhost:3000/api/rides`.

### Lost & Found

`/api/lost/items*` (list, get, create, `PUT /:id/photo` with an `image/jpeg` body, `GET /:id/photo`,
`POST /:id/resolve`, `POST /:id/conversation` with `{ answer }` for the check question) needs
migration `005_lost_found.sql`. Run `npm run db:migrate && npm run db:seed` (the seed adds four
posts, two anonymous). Photos are stored in Postgres without metadata. Try:
`curl -H "X-Dev-User: E23BBAU0107" http://localhost:3000/api/lost/items`.

### Feed posts

`/api/feed/*` (posts with Hot/New paging, upvote, save, delete, Saved, Your posts; see
`docs/TECH.md` → Community feed) needs migration `006_feed.sql`. Run `npm run db:migrate &&
npm run db:seed` (the seed adds five posts, four anonymous). Try:
`curl -H "X-Dev-User: E23BBAU0107" "http://localhost:3000/api/feed/posts?sort=new"`.

### Feed replies and polls

Replies (`/api/feed/posts/:id/replies`, Top/Newest, always "Anonymous" when anonymous, OP, reply upvotes, delete)
and polls (`POST /api/feed/posts/:id/vote`; create one with `pollOptions` and `pollDays` on a new
post) need migrations `007_threads.sql`, `008_polls.sql` and `011_drop_thread_labels.sql`. Run `npm run db:migrate && npm run
db:seed` (the seed adds a thread under the library question and a mess-day poll). Try:
`curl -H "X-Dev-User: E24BBAU0332" "http://localhost:3000/api/feed/posts/<id>/replies?sort=top"`.

### Notifications and New posts ↑

The bell (`GET /api/notifications` → newest 50, `POST /api/notifications/read` → 204 marks all
mine read) needs migrations `009_notifications.sql` and `016_notifications_v2.sql`. 13 kinds:
replies to your post or reply, upvotes on them, DM messages, ride and game requests and answers,
Lost & Found claims, and "Your poll ended" (created when you open the bell, once per poll). Never
says who, never for your own action, deleted 7 days after creation. Switches:
`GET` / `PUT /api/me/notification-settings` (`{ "upvotes": false }` turns one group off).
"Plan members see": `PUT /api/me/visibility` with any of `course`, `year`, `interests`. `GET /api/feed/posts/new-count?since=<ISO>&flair=` → `{ count }`
of newer published posts; every feed page carries `asOf` to use as `since`. After `npm run
db:migrate && npm run db:seed`, Kabir has two: `curl -H "X-Dev-User: E23BBAU0107"
http://localhost:3000/api/notifications`.

### Removing a harmful post or reply (admin)

```bash
npm run admin:remove -- post <postId>
npm run admin:remove -- reply <postId> <replyId>
```

Uses the `.env` database URLs (the app roles). `published → removed` through the feed and threads
services; it never looks up or prints who wrote it, only "Removed post <id>." or why not.

### Moving Lost & Found photos into media (once, after migration 017)

```bash
npm run db:migrate
npm run lost:move-photos
```

Lost & Found photos used to live in Postgres (`content.lost_item_photos`). This copies each one
into the media storage the API uses (S3 with `MEDIA_BUCKET`, else the local `MEDIA_DIR` folder),
cleaned like any upload and attached to its item, as the content role only. Safe to re-run: items
that already have a photo are skipped. Prints counts ("Moved 3, already moved 1, failed 0.") and
the ids of items that failed, never who posted them. The old rows stay until a later migration
drops the table.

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
| `DATABASE_URL` | (unset) | Owner connection: migrations and the dev seed only (both refuse to run without it). Never given to the API in production |
| `IDENTITY_DATABASE_URL` | (required) | As `circle_identity` |
| `CONTENT_DATABASE_URL` | (required) | As `circle_content` |
| `DB_POOL_MAX` | `10` | Connections per pool (Lambda uses 2) |
| `ORIGIN_VERIFY_SECRET` | (unset) | Production only: CloudFront's secret header; requests without it get 403. Required with `NODE_ENV=production`, which also needs an https `PUBLIC_ORIGIN` |
| `MEDIA_BUCKET` | (unset) | S3 bucket for photos (required in production). Unset: files go to `MEDIA_DIR` and the API serves `/media/*` and a dev upload route |
| `MEDIA_DIR` | `apps/api/.media` | Local photo files (git-ignored) |
| `ADMIN_ACCOUNT_IDS` | (unset) | Comma-separated account ids that may open `/admin`; empty = nobody |
| `STATS_DISTRIBUTION_ID` / `STATS_ALARM_PREFIX` | (unset) | AWS only (set by the stack): which CloudFront numbers and alarms the System tab reads |
| `AUTH_MODE` | `off` | `dev` also accepts `X-Dev-User` (no live session only) and enables `/api/dev/*`. Refused with `NODE_ENV=production` |
| `MICROSOFT_CLIENT_ID` / `MICROSOFT_CLIENT_SECRET` | (unset) | Both needed for real sign-in; otherwise it answers 503 |

Config errors name the bad variables, never their values.

## Code map

- `src/runtime.ts`: builds the app with its real connections (identity and content pools; the auth stores use the identity pool).
- `src/server.ts`: localhost entry, a long-running server. `src/lambda.ts`: the AWS entry (secrets from SSM, see `infra/README.md`).
- `src/app.ts`: `createApp({ config, services, … })`. Middleware (helmet, cookies, 10kb
  JSON, request log, Origin check on non-GET), `/api/auth`, then `/api/*`.
- `src/container.ts`: wires repositories → services (Postgres in the server, memory or Postgres in tests).
- `src/http/`: `validate({ body, params, query })`, `AppError`, the one error handler
  (`{ error: { code, message } }`), `originCheck`, `cloudFrontOnly`, `rateLimit`, `requestLog`.
- `src/modules/<module>/`: `routes` → `service` → `repository` (interface, Postgres, in-memory).
  Each module owns its tables; others import only its `index.ts`.
  - `auth`: Microsoft sign-in (PKCE), sessions and sign-in flows in `identity.*` (migration `010`), `requireUser` (session, else dev header), `/api/dev`.
  - `accounts`: identity (`identity` schema). Account state machine (`accountMachine.ts`).
    Others get an `AccountRef` (viewer) or a `PublicProfile` (first name + enrollment), keyed by author id.
  - `market`: listings and their state machine (`listingState.ts`). Staff can't list (403).
  - `sports`: matches and join requests, their state machines (`matchState.ts`, `requestState.ts`).
    Shows first names only, so staff can organize and join.
  - `rides`: rides and seat requests, `rideState.ts` and `requestState.ts` (seat requests have
    their own machine: sports' join request plus `accepted → left → requested`). First names only. Exposes `getSummary` / `getRequestOf` / `canReply` for chat.
  - `lostfound`: Lost & Found posts, photos (`photo.ts` strips JPEG metadata) and `itemState.ts`
    (`open → resolved`, derived `expired`). Opens DMs through `DmDirectory`; exposes `getSummary` for chat.
  - `stats`: activity counters (`StatsCounter`, never throws), registry in `packages/shared/src/stats.ts`.
  - `admin`: `/api/admin/*` behind `requireAdmin` (exact 404 for non-admins), overview, people (identity only), activity (counters only), system (AWS numbers, cached).
  - `jobs/` (in `src`): `healthCheck` (every 5 minutes) and `dailyReport` (09:00 IST email) Lambdas.
  - `media`: photo uploads (`mediaState.ts`: requested → ready → attached), `jpeg.ts` (strip metadata, read size), `ObjectStore` (S3 or local disk). Feed and market attach photos through its `MediaAttacher` port.
  - `chat`: DMs about a subject (listing, match, ride or lost & found post), read cursors, `canReply`. Owns
    `DmDirectory`, which market, sports, rides and lostfound use to open DMs; reads subjects through its own
    `ListingSubjects` / `MatchSubjects` / `RideSubjects` / `LostItemSubjects` ports (wired in `container.ts`), so it
    imports none of them.
- Content tables store **author ids** only, never account ids, and have no foreign keys into identity.
- `migrations/`: plain SQL, applied in name order by `src/db/migrate.ts` (advisory lock).

## Tests

`npm test -w @circle/api` (needs local Postgres):

- `src/**/*.test.ts`: unit tests on in-memory repositories (market, sports, rides, chat, accounts, dev login, config, seed).
- `test/**/*.test.ts`: integration tests on `circle_test` (sign-in flow, rejections,
  sessions, HTTP security, roles and privacy, Buy & Sell, Sports and Rides on Postgres).
