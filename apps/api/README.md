# @circle/api

Express 5 backend. Modules so far: Buy & Sell (listings), Sports (matches + join requests) and DMs
about either. Spec: `docs/TECH.md` → Buy & Sell API (the table includes the `/api/sports/*` rows).

## Local setup

Needs a local PostgreSQL (13+; we use 18) and Node 22.

1. Create the database: `createdb -U postgres circle` (or `CREATE DATABASE circle;` in psql).
2. `cp apps/api/.env.example apps/api/.env` and replace `CHANGE_ME` with your Postgres password.
   `.env` is git-ignored; never commit it.
3. From the repo root:

```bash
npm install
npm run migrate -w @circle/api    # applies apps/api/migrations/*.sql (tracked in schema_migrations)
npm run seed:dev -w @circle/api   # 6 test students, a few listings and matches (safe to re-run)
npm run dev -w @circle/api        # http://localhost:3000/api (restarts on change)
```

After pulling new migrations (e.g. `002_sports.sql`), re-run `migrate` and then `seed:dev`. The seed
only adds what's missing; seeded games are relative to now, so re-seeding after they've passed adds
fresh ones.

Try it: `curl -H "X-Dev-User: E23BBAU0107" http://localhost:3000/api/market/listings` or
`.../api/sports/matches`.
`GET /api/dev/accounts` lists the test students (only with `AUTH_MODE=dev`).

## Environment

| Var | Default | |
|---|---|---|
| `DATABASE_URL` | — | Required by server, migrate and seed |
| `AUTH_MODE` | `off` | `dev` trusts the `X-Dev-User: <enrollment>` header; refused with `NODE_ENV=production`. `off` answers 401 until Microsoft sign-in exists |
| `PORT` | `3000` | |
| `NODE_ENV` | `development` | |

## Code map

- `src/app.ts`: `createApp({ services, authMode })`; everything under `/api`.
- `src/container.ts`: wires repositories → services (Postgres in `server.ts`, in-memory in tests).
- `src/http/`: `validate()`, `AppError`, the one error handler (`{ error: { code, message } }`).
- `src/auth/`: `requireUser` (sets `req.user`), dev-only routes.
- `src/modules/<module>/`: `routes` → `service` → `repository` (interface, Postgres, in-memory).
  Each module owns its tables; others import only its `index.ts`.
  - `accounts`: identity. Never returns an email; others get `{ name, enrollment }`.
  - `market`: listings and their state machine (`listingState.ts`).
  - `sports`: matches and join requests, two state machines (`matchState.ts`, `requestState.ts`).
    Routes: `GET|POST /sports/matches`, `POST /sports/matches/:id/requests` ("I'm in"),
    `POST /sports/matches/:id/conversation` ("Message organizer"),
    `POST /sports/requests/:id/accept|decline|withdraw` (204), `GET /sports/mine`. Accepting locks
    the match row (`withLockedMatch`, `SELECT … FOR UPDATE`) so the last spot can't be overfilled.
    Shows the organizer's display name only.
  - `chat`: DMs about a subject (listing or match), read cursors. Market and sports open DMs
    through chat's `DmDirectory` (`openFor` get-or-create; they own the "may a new DM open?" rules,
    chat owns one-per-(subject, starter) and never-with-yourself). Chat reads subjects through its
    own ports (`ListingSubjects`, `MatchSubjects`), wired in `container.ts`, so it imports neither
    market nor sports. Listing DMs show name + enrollment; match DMs the name only.
- `migrations/`: plain SQL, applied in name order.

## Tests

`npm test -w @circle/api` runs everything on in-memory repositories (no database). Set
`TEST_DATABASE_URL` to also run the Postgres test (uses a throwaway schema).
