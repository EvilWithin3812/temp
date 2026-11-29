# Tech

## Stack (basics)

| Part | Choice |
|---|---|
| Frontend | React + TypeScript (Vite), mobile-first |
| Backend | Node.js + TypeScript (Fastify), Socket.IO for real-time chat |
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
- **Frontend layers:** screens → feature components → design B building blocks (UI primitives).
  In `apps/web/src`: `screens/` (one per route) → `features/<area>/` (components, pure logic,
  data hooks) → `ui/` (primitives). `api/` holds the `CircleApi` contract, the HTTP client and
  the in-browser mock (`api/mock/`, on when `VITE_USE_MOCKS=true` or no `VITE_API_URL`). The mock
  keeps identity in its own table and projects content to a `PublicAuthor`, like the backend will.
  Data fetching lives in hooks.
- TypeScript in strict mode. Tests for every service and state machine, plus privacy tests.

## Auth

- **Primary:** Continue with Microsoft, locked to Bennett's Microsoft directory
  (tenant ID `2c5bdaf4-8ff2-4bd9-bd54-7c50ab219590`).
  - **Accept a token only if:** the signature is valid, `iss` =
    `https://login.microsoftonline.com/2c5bdaf4-8ff2-4bd9-bd54-7c50ab219590/v2.0`, `tid` = the
    tenant ID above, and `preferred_username` ends in `@bennett.edu.in`.
- **Fallback:** a 6-digit email code to `@bennett.edu.in`.
  - Store only a hash of the code. It expires after 10 minutes and allows 5 attempts.
  - 30-second resend cooldown and rate limits. Same response whether the account exists or not.
- **Identity data stays separate from content** (see Privacy in `PRODUCT.md`).

## State machines

Each one changes only through its owning module. Store the state as a single `status` value.

| Entity | States → transitions |
|---|---|
| Account | `unverified → active ⇄ reverify_due → suspended`; any → `deactivated` |
| Email code | `code_sent → verified` · `→ expired` (10 min) · `→ locked` (5 wrong tries) |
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
| Sign-in (UI) | `welcome → ms_picking → ms_checking → personal_rejected / confirm_details` · `welcome → email_entry → code_sending → code_entry → code_verifying → code_rejected (retry, or resend after 30 s) / confirm_details` · `confirm_details → entering → done`. Owner: `apps/web/src/features/auth/signInMachine.ts` |
| Session (UI) | `loading → signed_out ⇄ signed_in`, derived from GET me. Owner: `apps/web/src/features/session/hooks.ts` |
| Ride / Match (UI view) | Derived, never stored: `rideAction()` maps status + joined to `join / open_chat / full / closed / cancelled / completed`; `matchAction()` likewise. Owner: `apps/web/src/features/explore/{rideView,matchView}.ts` |

## Decisions

| # | Decision |
|---|---|
| 1 | Design **B · Premium minimal** only |
| 2 | Node + TypeScript (Fastify) over Spring |
| 3 | Postgres first; Redis for ephemeral data; NoSQL only if needed |
| 4 | Sign-in: Microsoft (Bennett directory) + email-code fallback |
| 5 | Anonymous by default; identity separated from content |
| 6 | Buy & Sell is never anonymous (shows enrollment number) |
| 7 | Hangouts removed; Explore = Rides, Buy & Sell, Sports, Lost & Found |
| 8 | One repo (`evilwithin3812/temp`), no forks; branches `ansh` / `nitesh` (picked by `DEV_NAME`); owners merge to `main` |
| 9 | Opus orchestrator, max 2 Opus builders + 1 Sonnet helper |
