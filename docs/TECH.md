# Tech

## Stack (basics)

| Part | Choice |
|---|---|
| Frontend | React + TypeScript (Vite), mobile-first |
| Backend | Node.js + TypeScript (Express 5), Socket.IO for real-time chat |
| Database | PostgreSQL (Redis for rate limits, sessions and real-time; NoSQL only if a real need appears) |
| Shared | Zod schemas and types shared by frontend and backend |

Libraries (backend): `jose` (verify Microsoft id tokens), `pg` (Postgres, plain SQL, no ORM),
`ioredis`, `helmet`, `cookie-parser`, `pino` (logs with redaction), `tsx` (run TS in dev),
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
    `container.ts` builds the real ones. Everything is mounted under `/api`.
  - `http/`: middleware and helpers: `validate`, `errors`, `errorHandler`, `originCheck`,
    `rateLimit`, `requestLog`, `params`.
  - `modules/auth`: `routes`, `service`, `microsoft`, `sessions`, `flowStore`, `requireUser`,
    `devRoutes` (Ansh: Microsoft sign-in, sessions, dev header).
  - `modules/accounts`: `accountMachine`, `enrollment`, `repository`, `service` (Ansh: identity schema).
  - `modules/market` and `modules/chat`: `routes`, `service`, `repository` (Nitesh: Buy & Sell
    listings and DMs). Each repository has a Postgres and an in-memory version.
- **Frontend and the real API:** `createApi` uses HTTP (`api/http.ts`) for `auth`, `market` and
  `messages` when `VITE_API_URL` is set, and the mock for everything else.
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
| `GET /api/auth/microsoft/start` | Begin sign-in, redirect to Microsoft |
| `GET /api/auth/microsoft/callback` | Check the id token, create the session |
| `GET /api/auth/session` | `signed_out`, `pending` or `active` |
| `POST /api/auth/confirm` | Confirm details (pending → active) |
| `POST /api/auth/signout` | End this session |
| `POST /api/auth/signout-all` | End every session ("Sign out from all devices") |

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
- **Security:** Origin check on every non-GET request (against `PUBLIC_ORIGIN`), helmet, rate
  limits (20/min/IP on start and callback, `INCR` + `EXPIRE NX` in one transaction), 10kb JSON
  limit, one central error handler. Every `/api/auth` response is `Cache-Control: no-store`.
- **Identity data stays separate from content** (see Privacy in `PRODUCT.md`).
  - Postgres schema `identity` can be read only by role `circle_identity`. Schema `content` uses
    role `circle_content`, which cannot read `identity`.
  - `circle_identity` can update only `status`, `full_name`, `visibility` and `updated_at` on
    `identity.accounts` (column grants in `001_identity.sql`); `ms_oid`, `enrollment`, `kind` etc. are fixed at sign-up.
  - Content uses a random `author_id` from `identity.author_links`, created at confirm. Market and
    chat store only author ids (`seller_author_id` etc., no foreign keys into identity) and get
    first names and enrollment numbers only through the accounts service
    (`accounts.getPublicProfile(s)`).
  - A CHECK stops raw emails being stored. Logs redact identity fields, and request logs drop
    query strings.
  - TODO: audited lookups of the author link (nothing reads it yet).
- **Dev app registration:** "Bennett Circle (dev)" in Ansh's own Azure directory (multi-tenant,
  client id `7b80daad-a71f-4180-b871-40c0f340da08`, redirect
  `http://localhost:5173/api/auth/microsoft/callback`). Bennett students can consent themselves
  (tested). The consent screen shows "unverified": before launch, verify the publisher or register
  the app in Bennett's directory. The client secret lives only in `apps/api/.env`.
- **Local dev:** Postgres 16 and Redis: `brew install postgresql@16 redis`, `brew services start
  postgresql@16 redis`, then `createdb circle && createdb circle_test`. Setup and env vars are in
  `apps/api/README.md`.
- **Dev login:** `AUTH_MODE=dev` (refused in production) accepts `X-Dev-User: <enrollment>`, used only
  when there is no live session. `/api/auth/session` then returns that student as active.
  `AUTH_MODE=off` disables it. Without `MICROSOFT_CLIENT_ID`/`SECRET`, `/api/auth/microsoft/start`
  answers 503.
- **Origins:** in dev the web app calls the API through the Vite proxy (`VITE_API_URL=/api` →
  `http://localhost:3000`), so everything is same-origin and there is no CORS. `PUBLIC_ORIGIN`
  (default `http://localhost:5173`) is the browser origin, used for the Microsoft redirect URI, the
  redirects and the Origin check.
- **Migrations:** `001_identity.sql` (identity schema, author_links, column grants),
  `002_market_dm.sql` (listings and DM tables in `content`), `003_sports.sql` (matches, join
  requests; DMs get a subject), `004_rides.sql` (rides, seat requests, ride DMs) and
  `005_lost_found.sql` (Lost & Found posts, their photos, Lost & Found DMs).
- **Photos (Lost & Found):** one JPEG per post, stored in Postgres (`content.lost_item_photos`,
  max 600 kB) until hosting and object storage are decided. The web app re-encodes the picked image
  on a canvas (max 1280 px), which drops EXIF/GPS; the API strips every APP1–APP15 and comment
  segment again before storing (`lostfound/photo.ts`). Served only to signed-in users.

## State machines

Each one changes only through its owning module. Store the state as a single `status` value.

| Entity | States → transitions |
|---|---|
| Account | `unverified → active ⇄ suspended`; any → `deactivated` (terminal). Owner: `apps/api/src/modules/accounts/accountMachine.ts`. No `reverify_due`: the fixed 30-day session forces a fresh Microsoft sign-in |
| Post | `published ⇄ reported → hidden ⇄ published`; any → `removed` |
| Poll / vote | poll `open → closed` · per student `not_voted → voted` (once; results shown after voting) |
| Ride | `open ⇄ full`, `open/full ⇄ closed`, → `cancelled` (owner), → `completed` (time passed). `full` when the owner + accepted riders fill `seatsTotal` (which counts the owner). Taking the last seat auto-declines every waiting request (`declinedBecauseFull`). Rides more than 2 h past departure drop out of the list. Owner: `apps/api/src/modules/rides` |
| Seat request | One per (ride, rider): `requested → accepted / declined / withdrawn`; `accepted → left` (the rider leaves before departure; frees the seat, a `full` ride goes back to `open`); `declined / withdrawn / left → requested` while the ride is `open`. Owner accepts or declines; rider withdraws or leaves. Accept and leave run under a row lock on the ride. Owner: `apps/api/src/modules/rides` |
| Listing | `active → sold / withdrawn / expired`; `expired → active` (relist). Only the seller marks it sold (sets `soldAt`). Shown while `isListingVisible()`: active, or sold for 3 days after `soldAt`; hidden after that, never deleted. Owner: `apps/api/src/modules/market` |
| DM conversation | One-to-one, about one subject: a listing (one per listing and buyer), a match (one per match and player) or a ride (one per ride and rider) or a Lost & Found post (one per post and replier). Created get-or-create by "Message seller" (market), "I'm in" or "Message organizer" (sports), "Ask for a seat" (rides), "This is mine" / "I found it" (lostfound) through chat's `DmDirectory`; never with yourself. Listing DMs: new ones only while the listing is `active`. Match DMs: while the match is upcoming (recruiting or full; messaging only when full). Ride DMs: new ones only while the ride is `open`; once it isn't, only DMs with accepted riders can still be written in (`canReply`), the rest are read-only. Other existing DMs stay open. Per participant: `unread ⇄ read` (read cursor). Owner: `apps/api/src/modules/chat` |
| Lost item | `open → resolved` (poster: "Got it back" / "Returned to owner"); `open → expired` is derived 30 days after posting, never stored. Resolved posts show 3 days (`isLostItemVisible`), then are hidden; closed posts take no new replies, existing DMs stay. Owner: `apps/api/src/modules/lostfound` (`itemState.ts`) |
| Found item | `open → claim_pending (check question) → returned`, or back to `open`; → `expired` |
| Match | `recruiting ⇄ full → played`; → `cancelled`. `full` when accepted players fill `playersTotal`. Matches more than 2 h past their start drop out of the list. Staff and faculty may organize and join (nothing in Sports needs an enrollment). Owner: `apps/api/src/modules/sports` |
| Join request | One per (match, player): `requested → accepted / declined / withdrawn`; `declined / withdrawn → requested` (ask again). Organizer accepts or declines; player withdraws. Accept is refused unless the match is `recruiting`; it fills one spot under a row lock (`SELECT … FOR UPDATE`). Owner: `apps/api/src/modules/sports` |
| Plan membership | No group chats any more: Plans lists the upcoming rides and matches I own or was accepted into (`rides.mine`, `sports.mine`); each opens its DM(s) |
| Report | `filed → in_review → actioned / dismissed` (moderators never see identity) |
| Create flow (UI) | `closed → menu_open → sheet_open → submitting → done / error`; error → sheet_open (retry); can't close while submitting. Owner: `apps/web/src/app/create/createFlow.ts` |
| Sign-in (UI) | `welcome(notice?) → ms_picking → ms_checking → personal_rejected / confirm_details` (simulated picker, mock only) · `welcome → confirm_details` (RESUME: account pending after the redirect back) · `confirm_details → entering → done`. Owner: `apps/web/src/features/auth/signInMachine.ts` |
| Session (UI) | `loading → signed_out ⇄ signed_in`, derived from GET me. Owner: `apps/web/src/features/session/hooks.ts` |
| Ride / Match (UI view) | Derived, never stored: `rideAction()` maps status + joined to `join / open_chat / full / closed / cancelled / completed`; `matchAction()` likewise. Owner: `apps/web/src/features/explore/{rideView,matchView}.ts` |

## Buy & Sell API

`apps/api` (Express 5, port 3000). Every route is under `/api`, JSON in and out. Errors are
`{ "error": { "code", "message" } }` with `code` one of `invalid` (400), `unauthorized` (401),
`forbidden` (403), `not_found` (404), `conflict` (409), `too_large` (413), `rate_limited` (429),
`unavailable` (503), `internal` (500). Shapes come from `packages/shared`
(`listing`, `conversation`, `dmMessage`, `createListingInput`, `sendDmInput`).

| Method · path | Body → reply | Rules |
|---|---|---|
| `GET /api/market/listings` | → `Listing[]`, newest first | Visible only (`isListingVisible`) |
| `POST /api/market/listings` | `CreateListingInput` → 201 `Listing` | Seller = me (enrollment number); staff get 403 |
| `POST /api/market/listings/:id/sold` | → `Listing` | Seller only (403); must be active (409) |
| `POST /api/market/listings/:id/conversation` | → `{ conversationId }` | Not my own (403); staff get 403; listing active unless a DM already exists (409) |
| `GET /api/messages` | → `Conversation[]`, latest activity first | Mine only |
| `GET /api/messages/:id` | → `Conversation` | Participants only (404 for anyone else) |
| `GET /api/messages/:id/messages` | → `DmMessage[]`, oldest first | Participants only; marks it read for me |
| `POST /api/messages/:id/messages` | `SendDmInput` → 201 `DmMessage` | Participants only |
| `GET /api/rides` | → `Ride[]`, soonest first | Upcoming only; full rides included (shown as full) |
| `GET /api/rides/:id` | → `Ride` | |
| `POST /api/rides` | `CreateRideInput` → 201 `Ride` | Owner = me |
| `POST /api/rides/:id/requests` | → `{ conversationId }` | "Ask for a seat": DM + seat request. Not my own (403); `open` only (409, no new DM); idempotent while requested/accepted |
| `POST /api/rides/requests/:id/accept` · `/decline` | → 204 | Owner only (404 for others); must be `requested`; accept needs `open` (409); the last seat auto-declines the rest |
| `POST /api/rides/requests/:id/withdraw` | → 204 | The rider only; must be `requested` |
| `POST /api/rides/:id/leave` | → 204 | An accepted rider leaves before departure (409 if not accepted or departed; 404 unknown). Frees the seat; full → open |
| `GET /api/rides/mine` | → `Ride[]`, soonest first | Upcoming rides I own or was accepted into (Plans) |
| `GET /api/lost/items` | → `LostItem[]`, newest first | Open (≤ 30 days) and resolved for 3 days. `author` is `anonymous` or the enrollment number; anonymous posters are never looked up |
| `GET /api/lost/items/:id` | → `LostItem` | 404 when hidden, unless it's mine or I have a DM about it |
| `POST /api/lost/items` | `CreateLostItemInput` → 201 `LostItem` | Poster = me; staff always anonymous; `when` not in the future; check question kept for found items only |
| `PUT /api/lost/items/:id/photo` | `image/jpeg` body (≤ 600 kB) → 204 | Poster only (403), open only (409); not a JPEG → 400; metadata stripped |
| `GET /api/lost/items/:id/photo` | → `image/jpeg` | Signed in; 404 without a photo |
| `POST /api/lost/items/:id/resolve` | → `LostItem` | Poster only (403); open → resolved (409 otherwise) |
| `POST /api/lost/items/:id/conversation` | `{ answer? }` → `{ conversationId }` | "This is mine" / "I found it". Not my own (403); open only (409, unless the DM exists); a check question needs `answer` (400), sent as the first message "Check answer: …". Replier sees the poster as "Anonymous" or first name + enrollment; the poster sees the replier's first name |
| `POST /api/messages/:id/messages` | `SendDmInput` → 201 | 409 when `canReply` is false (ride DM after the ride filled, rider not accepted) |
| `GET /api/sports/matches` | → `Match[]` | Upcoming only; recruiting first, full last (`compareMatches`) |
| `POST /api/sports/matches` | `CreateMatchInput` → 201 `Match` | Organizer = me |
| `POST /api/sports/matches/:id/requests` | → `{ conversationId }` | "I'm in": DM + join request. Not my own (403); recruiting only (409); idempotent while requested/accepted |
| `POST /api/sports/matches/:id/conversation` | → `{ conversationId }` | DM without a request. Not my own (403); upcoming only (409) |
| `POST /api/sports/requests/:id/accept` · `/decline` | → 204 | Organizer only (404 for others); must be `requested`; accept needs `recruiting` (409) |
| `POST /api/sports/requests/:id/withdraw` | → 204 | The player only; must be `requested` |
| `GET /api/sports/mine` | → `Match[]`, soonest first | Upcoming matches I organize or was accepted into (Plans) |
| `GET /api/dev/accounts` | → `{ enrollment, name }[]` | Only when `AUTH_MODE=dev` |
| `GET /api/health` | → `{ ok: true }` | |

- **Auth:** routes use `requireUser` (live session, or the dev header in `AUTH_MODE=dev`; see Auth).
- **Staff** have no enrollment number, so they can't create listings or open Buy & Sell DMs (403).
  The web app shows a clear message. This is the answer for now to the PRODUCT open question.
- **Privacy:** account ids and emails never leave the server. A DM shows each side the other's
  first name and enrollment number.
- **Real-time:** the web app polls an open DM every few seconds for now; Socket.IO comes later.
- **Web app wiring:** with `VITE_API_URL` set (e.g. `/api`, proxied by Vite to `localhost:3000`),
  `market` and `messages` use the real API and the other modules stay on the mock. A dev-only
  "Testing as" picker on You sets `X-Dev-User` per browser tab (sessionStorage).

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
| 13 | Buy & Sell DMs are one-to-one (per listing and buyer), live under Plans → Messages, and show first name + enrollment number to both sides |
| 14 | Sold listings show as SOLD for 3 days, then are hidden (kept in the database) |
| 15 | One API (`apps/api`): auth and accounts (Ansh) plus market and chat (Nitesh); content stores author ids in the `content` schema |
| 16 | Sports has no group chat: joining is a request in a DM with the organizer, who accepts (Need −1) or declines; full matches sort last; Sports cards and DMs show the first name only |
| 18 | Lost & Found replies are private DMs with the poster, never public threads. Anonymous posters stay anonymous in the DM. Photos live in Postgres for now (decide object storage with hosting) |
| 17 | Rides have no group chat: a seat is requested in a DM with the owner, who accepts (seats left −1) or declines; when full, waiting requests are auto-declined, nobody new can contact the owner, and only accepted riders keep chatting |
