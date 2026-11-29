# Tech

## Stack (basics)

| Part | Choice |
|---|---|
| Frontend | React + TypeScript (Vite), mobile-first |
| Backend | Node.js + TypeScript (Express 5), Socket.IO for real-time chat |
| Database | PostgreSQL (Redis for rate limits, sessions and real-time; NoSQL only if a real need appears) |
| Shared | Zod schemas and types shared by frontend and backend |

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
- TypeScript in strict mode. Tests for every service and state machine, plus privacy tests.

## Auth

- **Only method:** Continue with Microsoft, locked to Bennett's Microsoft directory
  (tenant ID `2c5bdaf4-8ff2-4bd9-bd54-7c50ab219590`).
  - **Accept a token only if:** the signature is valid, `iss` =
    `https://login.microsoftonline.com/2c5bdaf4-8ff2-4bd9-bd54-7c50ab219590/v2.0`, `tid` = the
    tenant ID above, and `preferred_username` ends in `@bennett.edu.in`.
  - Reject everything else (personal Microsoft accounts, other tenants, other domains).
- **No other sign-in method.** No email codes, no passwords.
- Rate-limit sign-in attempts.
- **Identity data stays separate from content** (see Privacy in `PRODUCT.md`).

## State machines

Each one changes only through its owning module. Store the state as a single `status` value.

| Entity | States → transitions |
|---|---|
| Account | `unverified → active ⇄ reverify_due → suspended`; any → `deactivated` |
| Post | `published ⇄ reported → hidden ⇄ published`; any → `removed` |
| Poll / vote | poll `open → closed` · per student `not_voted → voted` (once; results shown after voting) |
| Ride | `open ⇄ full`, `open/full ⇄ closed`, → `cancelled` (organizer), → `completed` (time passed) |
| Listing | `active → sold / withdrawn / expired`; `expired → active` (relist). Only the seller marks it sold (sets `soldAt`). Shown while `isListingVisible()`: active, or sold for 3 days after `soldAt`; hidden after that, never deleted. Owner: `apps/api/src/modules/market` |
| DM conversation | One-to-one, about one subject: a listing (one per listing and buyer) or a match (one per match and player). Created get-or-create by "Message seller", "I'm in" or "Message organizer"; never with yourself. Listing DMs: new ones only while the listing is `active`. Match DMs: allowed while the match is upcoming (recruiting or full), messaging only when full. Existing ones stay open. Per participant: `unread ⇄ read` (read cursor). Owner: `apps/api/src/modules/chat` |
| Lost item | `open → resolved / expired` |
| Found item | `open → claim_pending (check question) → returned`, or back to `open`; → `expired` |
| Match | `recruiting ⇄ full → played`; → `cancelled`. `full` when accepted players fill `playersTotal`. Matches more than 2 h past their start drop out of the list. Owner: `apps/api/src/modules/sports` |
| Join request | One per (match, player): `requested → accepted / declined / withdrawn`; `declined / withdrawn → requested` (ask again). Organizer accepts or declines; player withdraws. Accept is refused unless the match is `recruiting`; it fills one spot. Owner: `apps/api/src/modules/sports` |
| Plan membership | `member → left / removed`; chat `active → archived` when the plan ends; mute never blocks plan-change alerts |
| Report | `filed → in_review → actioned / dismissed` (moderators never see identity) |
| Create flow (UI) | `closed → menu_open → sheet_open → submitting → done / error`; error → sheet_open (retry); can't close while submitting. Owner: `apps/web/src/app/create/createFlow.ts` |
| Sign-in (UI) | `welcome → ms_picking → ms_checking → personal_rejected / confirm_details` · `confirm_details → entering → done`. Owner: `apps/web/src/features/auth/signInMachine.ts` |
| Session (UI) | `loading → signed_out ⇄ signed_in`, derived from GET me. Owner: `apps/web/src/features/session/hooks.ts` |
| Ride / Match (UI view) | Derived, never stored: `rideAction()` maps status + joined to `join / open_chat / full / closed / cancelled / completed`; `matchAction()` likewise. Owner: `apps/web/src/features/explore/{rideView,matchView}.ts` |

## Buy & Sell API (first backend module)

`apps/api` (Express 5). Every route is under `/api`, JSON in and out. Errors are
`{ "error": { "code", "message" } }` with `code` one of `invalid` (400), `unauthorized` (401),
`forbidden` (403), `not_found` (404), `conflict` (409). Shapes come from `packages/shared`
(`listing`, `conversation`, `dmMessage`, `createListingInput`, `sendDmInput`).

| Method · path | Body → reply | Rules |
|---|---|---|
| `GET /api/market/listings` | → `Listing[]`, newest first | Visible only (`isListingVisible`) |
| `POST /api/market/listings` | `CreateListingInput` → 201 `Listing` | Seller = me (enrollment number) |
| `POST /api/market/listings/:id/sold` | → `Listing` | Seller only (403); must be active (409) |
| `POST /api/market/listings/:id/conversation` | → `{ conversationId }` | Not my own (403); listing active unless a DM already exists (409) |
| `GET /api/messages` | → `Conversation[]`, latest activity first | Mine only |
| `GET /api/messages/:id` | → `Conversation` | Participants only (404 for anyone else) |
| `GET /api/messages/:id/messages` | → `DmMessage[]`, oldest first | Participants only; marks it read for me |
| `POST /api/messages/:id/messages` | `SendDmInput` → 201 `DmMessage` | Participants only |
| `GET /api/sports/matches` | → `Match[]` | Upcoming only; recruiting first, full last (`compareMatches`) |
| `POST /api/sports/matches` | `CreateMatchInput` → 201 `Match` | Organizer = me |
| `POST /api/sports/matches/:id/requests` | → `{ conversationId }` | "I'm in": DM + join request. Not my own (403); recruiting only (409); idempotent while requested/accepted |
| `POST /api/sports/matches/:id/conversation` | → `{ conversationId }` | DM without a request. Not my own (403); upcoming only (409) |
| `POST /api/sports/requests/:id/accept` · `/decline` | → 204 | Organizer only (404 for others); must be `requested`; accept needs `recruiting` (409) |
| `POST /api/sports/requests/:id/withdraw` | → 204 | The player only; must be `requested` |
| `GET /api/sports/mine` | → `Match[]`, soonest first | Upcoming matches I organize or was accepted into (Plans) |
| `GET /api/dev/accounts` | → `{ enrollment, name }[]` | Only when `AUTH_MODE=dev` |
| `GET /api/health` | → `{ ok: true }` | |

- **Auth until Microsoft sign-in exists:** `AUTH_MODE=dev` accepts an `X-Dev-User: <enrollment>`
  header naming a seeded test student. The server refuses to start with `AUTH_MODE=dev` when
  `NODE_ENV=production`. Any other mode answers 401 for now.
- **Privacy:** account ids and emails never leave the server. A Buy & Sell DM shows each side
  the other's chosen display name ("Kabir" or "Kabir M.") and enrollment number; a Sports DM and
  a match card show the display name only.
- **Real-time:** the web app polls an open DM every few seconds for now; Socket.IO comes later.
- **Web app wiring:** with `VITE_API_URL` set (e.g. `/api`, proxied by Vite to `localhost:3000`),
  `market`, `messages` and `sports` use the real API and the other modules stay on the mock. A dev-only
  "Testing as" picker on You sets `X-Dev-User` per browser tab (sessionStorage).

## Decisions

| # | Decision |
|---|---|
| 1 | Design **B · Premium minimal** only |
| 2 | Node + TypeScript (Express 5) over Spring and Fastify (the team knows Express) |
| 3 | Postgres first; Redis for ephemeral data; NoSQL only if needed |
| 4 | Sign-in: Microsoft only, Bennett directory and `@bennett.edu.in` only (email-code fallback dropped) |
| 5 | Anonymous by default; identity separated from content |
| 6 | Buy & Sell is never anonymous (shows enrollment number) |
| 7 | Hangouts removed; Explore = Rides, Buy & Sell, Sports, Lost & Found |
| 8 | One repo (`evilwithin3812/temp`), no forks; branches `ansh` / `nitesh` (picked by `DEV_NAME`); owners merge to `main` |
| 9 | Opus orchestrator, max 2 Opus builders + 1 Sonnet helper |
| 10 | No hosted preview for now: both developers check changes on localhost (`npm run dev`, mock data) |
| 11 | Buy & Sell DMs are one-to-one (per listing and buyer), live under Plans → Messages, and show name + enrollment number to both sides |
| 12 | Sold listings show as SOLD for 3 days, then are hidden (kept in the database) |
| 13 | Sports has no group chat: joining is a request in a DM with the organizer, who accepts (Need −1) or declines; full matches sort last; Sports DMs show the display name only |
