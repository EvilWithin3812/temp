# Tech

## Stack (basics)

| Part | Choice |
|---|---|
| Frontend | React + TypeScript (Vite), mobile-first |
| Backend | Node.js + TypeScript (Express 5), Socket.IO for real-time chat |
| Database | PostgreSQL (Redis for rate limits, sessions and real-time; NoSQL only if a real need appears) |
| Shared | Zod schemas and types shared by frontend and backend |

Libraries (backend): `jose` (verify Microsoft id tokens), `pg` (Postgres, plain SQL, no ORM),
`ioredis`, `helmet`, `cors`, `cookie-parser`, `pino` (logs with redaction), `tsx` (run TS in dev),
`supertest` (API tests). Migrations: our own small runner (`apps/api/src/db/migrate.ts`, files in
`apps/api/migrations/`).

**Infrastructure and hosting: not decided yet.** Ansh will choose them. Don't add cloud-specific
code or config until that's written here.

## Code structure

- **One modular backend** (not microservices). Modules: `auth`, `accounts`, `feed`, `polls`,
  `threads`, `rides`, `market`, `sports`, `lostfound`, `plans`, `chat`, `notifications`,
  `moderation`, `media`.
- Each module owns its own tables and state machines. Other modules use its public interface
  only, never its tables.
- **Layers:** `routes` (validate input) → `service` (rules, state changes) → `repository`
  (database only). No business rules in routes, components or SQL.
- **Express conventions:**
  - Each module exports one `Router`, mounted under its own path (e.g. `/rides`).
  - Every route validates its input with a shared `validate(zodSchema)` middleware, using the
    Zod schemas from the shared package. No unvalidated `req.body`.
  - One central error handler turns errors into responses. Routes don't build error replies.
- **Frontend layers:** screens → feature components → design B building blocks (UI primitives).
  In `apps/web/src`: `screens/` (one per route) → `features/<area>/` (components, pure logic,
  data hooks) → `ui/` (primitives). `api/` holds the `CircleApi` contract, the HTTP client and
  the in-browser mock (`api/mock/`, on when `VITE_USE_MOCKS=true` or no `VITE_API_URL`). The mock
  keeps identity in its own table and projects content to a `PublicAuthor`, like the backend will.
  Data fetching lives in hooks.
- **Backend layout** (`apps/api/src`):
  - `config.ts`: reads and checks env.
  - `app.ts`: `createApp` with injected deps (db, Redis, Microsoft client), so tests use fakes.
  - `http/`: middleware: `validate`, `errorHandler`, `originCheck`, `rateLimit`, `requestLog`.
  - `modules/auth`: `routes`, `service`, `microsoft`, `sessions`, `flowStore`.
  - `modules/accounts`: `accountMachine`, `enrollment`, `repository`, `service`.
- **Frontend and the real API:** `api/http.ts` is now real for `auth`. `VITE_API_MODULES` (e.g.
  `auth`) makes only the listed modules use the real API; the rest use the signed-in mock.
- TypeScript in strict mode. Tests for every service and state machine, plus privacy tests.

## Auth

- **Only method:** Continue with Microsoft, locked to Bennett's Microsoft directory
  (tenant ID `2c5bdaf4-8ff2-4bd9-bd54-7c50ab219590`). Students, staff and faculty can join.
  - Reject everything else (personal Microsoft accounts, other tenants, other domains).
- **No other sign-in method.** No email codes, no passwords.
- **Flow:** server-side authorization-code flow with PKCE (confidential client) against Bennett's
  tenant endpoints.
  - `state` is kept in Redis (10 minutes, one-time use) and bound to the browser by a
    `circle_oauth` cookie. Nothing in the callback (including `?error=`) is acted on unless its
    `state` matches that cookie; on a mismatch the flow and its cookie are left alone.
  - **Id token checks:** signature (Microsoft JWKS, RS256), issuer, audience, `tid`, `nonce`,
    expiry, and `preferred_username` ends with `@bennett.edu.in`.
  - Nothing from Microsoft is stored: no tokens, no `tid`, no `sub`, no raw email.
  - We keep: Microsoft `oid`, name, enrollment, programme code, batch year, masked email.
- **Endpoints:**

| Endpoint | Purpose |
|---|---|
| `GET /auth/microsoft/start` | Begin sign-in, redirect to Microsoft |
| `GET /auth/microsoft/callback` | Check the id token, create the session |
| `GET /auth/session` | `signed_out`, `pending` or `active` |
| `POST /auth/confirm` | Confirm details (pending → active) |
| `POST /auth/signout` | End this session |
| `POST /auth/signout-all` | End every session ("Sign out from all devices") |

- **Rejections** go back to the web app as `/sign-in?error=not_bennett|suspended|cancelled|failed`.
- **Sessions:** a random token in an httpOnly, SameSite=Lax cookie `circle_session`. Only its
  SHA-256 hash is stored in Redis. Fixed 30 days, then sign in with Microsoft again.
  - Suspending or deactivating an account ends all its sessions at once (accounts calls its
    `onRevoked` hook; auth wires it to `sessions.destroyAll`, an atomic Lua script).
  - Signed-in routes use `auth.requireActiveAccount`: 401 unless the account is `active`;
    suspended, deactivated or missing accounts also lose every session. Only `confirm` (needs
    `unverified`) and `signout-all` use a plain session.
  - A cookie that isn't a non-empty string (e.g. cookie-parser's `j:` JSON) counts as absent.
- **Enrollment collision:** a second Microsoft account with an enrollment already taken is
  rejected as `failed` (log detail `enrollment_taken`, no values).
- **Security:** Origin check on every non-GET request, CORS only for the web origin, helmet, rate
  limits (20/min/IP on start and callback, `INCR` + `EXPIRE NX` in one transaction), 10kb JSON
  limit, one central error handler. Every `/auth` response is `Cache-Control: no-store`.
- **Identity data stays separate from content** (see Privacy in `PRODUCT.md`).
  - Postgres schema `identity` can be read only by role `circle_identity`. Schema `content` uses
    role `circle_content`, which cannot read `identity`.
  - `circle_identity` can update only `status`, `full_name`, `visibility` and `updated_at` on
    `identity.accounts` (migration 003); `ms_oid`, `enrollment`, `kind` etc. are fixed at sign-up.
  - Content uses a random `author_id` from `identity.author_links`, created at confirm.
  - A CHECK stops raw emails being stored. Logs redact identity fields, and request logs drop
    query strings.
  - TODO: audited lookups of the author link (nothing reads it yet).
- **Dev app registration:** "Bennett Circle (dev)" in Ansh's own Azure directory (multi-tenant,
  client id `7b80daad-a71f-4180-b871-40c0f340da08`, redirect
  `http://localhost:4000/auth/microsoft/callback`). Bennett students can consent themselves
  (tested). The consent screen shows "unverified": before launch, verify the publisher or register
  the app in Bennett's directory. The client secret lives only in `apps/api/.env`.
- **Local dev:** Postgres 16 and Redis: `brew install postgresql@16 redis`, `brew services start
  postgresql@16 redis`, then `createdb circle && createdb circle_test`.

## State machines

Each one changes only through its owning module. Store the state as a single `status` value.

| Entity | States → transitions |
|---|---|
| Account | `unverified → active ⇄ suspended`; any → `deactivated` (terminal). Owner: `apps/api/src/modules/accounts/accountMachine.ts`. No `reverify_due`: the fixed 30-day session forces a fresh Microsoft sign-in |
| Post | `published ⇄ reported → hidden ⇄ published`; any → `removed` |
| Poll / vote | poll `open → closed` · per student `not_voted → voted` (once; results shown after voting) |
| Ride | `open ⇄ full`, `open/full ⇄ closed`, → `cancelled` (organizer), → `completed` (time passed) |
| Listing | `active → sold / withdrawn / expired`; `expired → active` (relist) |
| Lost item | `open → resolved / expired` |
| Found item | `open → claim_pending (check question) → returned`, or back to `open`; → `expired` |
| Match | `recruiting ⇄ full → played`; → `cancelled` |
| Plan membership | `member → left / removed`; chat `active → archived` when the plan ends; mute never blocks plan-change alerts |
| Report | `filed → in_review → actioned / dismissed` (moderators never see identity) |
| Create flow (UI) | `closed → menu_open → sheet_open → submitting → done / error`; error → sheet_open (retry); can't close while submitting. Owner: `apps/web/src/app/create/createFlow.ts` |
| Sign-in (UI) | `welcome(notice?) → ms_picking → ms_checking → personal_rejected / confirm_details` (simulated picker, mock only) · `welcome → confirm_details` (RESUME: account pending after the redirect back) · `confirm_details → entering → done`. Owner: `apps/web/src/features/auth/signInMachine.ts` |
| Session (UI) | `loading → signed_out ⇄ signed_in`, derived from GET me. Owner: `apps/web/src/features/session/hooks.ts` |
| Ride / Match (UI view) | Derived, never stored: `rideAction()` maps status + joined to `join / open_chat / full / closed / cancelled / completed`; `matchAction()` likewise. Owner: `apps/web/src/features/explore/{rideView,matchView}.ts` |

## Decisions

| # | Decision |
|---|---|
| 1 | Design **B · Premium minimal** only |
| 2 | Node + TypeScript (Express 5) over Spring and Fastify (the team knows Express) |
| 3 | Postgres first; Redis for ephemeral data; NoSQL only if needed |
| 4 | Sign-in: Microsoft only; anyone in Bennett's directory with `@bennett.edu.in` (students and staff); email-code fallback dropped |
| 5 | Anonymous by default; identity separated from content |
| 6 | Buy & Sell is never anonymous (shows enrollment number) |
| 7 | Hangouts removed; Explore = Rides, Buy & Sell, Sports, Lost & Found |
| 8 | One repo (`evilwithin3812/temp`), no forks; branches `ansh` / `nitesh` (picked by `DEV_NAME`); owners merge to `main` |
| 9 | Opus orchestrator, max 2 Opus builders + 1 Sonnet helper |
| 10 | No hosted preview for now: both developers check changes on localhost (`npm run dev`, mock data) |
| 11 | Server-side PKCE sign-in; fixed 30-day sessions in Redis |
| 12 | Staff and faculty can join but always post anonymously (no enrollment, course or year) |
