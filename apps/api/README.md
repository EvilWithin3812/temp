# @circle/api

Express 5 backend. First module: Buy & Sell (listings + DMs). Spec: `docs/TECH.md` → Buy & Sell API.

## Local setup

Needs a local PostgreSQL (13+; we use 18) and Node 22.

1. Create the database: `createdb -U postgres circle` (or `CREATE DATABASE circle;` in psql).
2. `cp apps/api/.env.example apps/api/.env` and replace `CHANGE_ME` with your Postgres password.
   `.env` is git-ignored; never commit it.
3. From the repo root:

```bash
npm install
npm run migrate -w @circle/api    # applies apps/api/migrations/*.sql (tracked in schema_migrations)
npm run seed:dev -w @circle/api   # 6 test students + a few listings (safe to re-run)
npm run dev -w @circle/api        # http://localhost:3000/api (restarts on change)
```

Try it: `curl -H "X-Dev-User: E23BBAU0107" http://localhost:3000/api/market/listings`.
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
  - `chat`: Buy & Sell DMs, read cursors. Uses market's `getSummary` and accounts' `getPublicProfile`.
- `migrations/`: plain SQL, applied in name order.

## Tests

`npm test -w @circle/api` runs everything on in-memory repositories (no database). Set
`TEST_DATABASE_URL` to also run the Postgres test (uses a throwaway schema).
