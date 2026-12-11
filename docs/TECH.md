# Tech

## Stack (basics)

| Part | Choice |
|---|---|
| Frontend | React + TypeScript (Vite), mobile-first |
| Backend | Node.js + TypeScript (Express 5). Real-time by polling for now (Socket.IO doesn't fit Lambda; decide later) |
| Database | PostgreSQL only: sessions, sign-in flows and rate limits too (no Redis; NoSQL only if a real need appears) |
| Shared | Zod schemas and types shared by frontend and backend |

Libraries (backend): `jose` (verify Microsoft id tokens), `pg` (Postgres, plain SQL, no ORM),
`helmet`, `cookie-parser`, `pino` (logs with redaction), `tsx` (run TS in dev),
`supertest` (API tests). Migrations: our own small runner (`apps/api/src/db/migrate.ts`, files in
`apps/api/migrations/`).

**Infrastructure and hosting: decided 2026-12-01** (see **Hosting**): AWS (Lambda, S3,
CloudFront) + Supabase free (Postgres), no Docker. Nothing is set up yet;
hosting config is added in the hosting step of the build order, not before.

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
  - `app.ts`: `createApp` with injected deps (db pools, auth stores, Microsoft client), so tests use fakes.
    `container.ts` builds the real ones. Everything is mounted under `/api`.
  - `http/`: middleware and helpers: `validate`, `errors`, `errorHandler`, `originCheck`,
    `rateLimit`, `requestLog`, `params`.
  - `modules/auth`: `routes`, `service`, `microsoft`, `sessions`, `flowStore`, `requireUser`,
    `devRoutes` (Ansh: Microsoft sign-in, sessions, dev header).
  - `modules/accounts`: `accountMachine`, `enrollment`, `repository`, `service` (Ansh: identity schema).
  - `modules/market` and `modules/chat`: `routes`, `service`, `repository` (Nitesh: Buy & Sell
    listings and DMs). Each repository has a Postgres and an in-memory version.
  - `modules/feed`: `routes`, `service`, `repository`, `postState` (Ansh: community feed posts).
- **Frontend and the real API:** with `VITE_API_URL` set, `createApi` uses HTTP (`api/http.ts`)
  for **every** module: nothing in live mode comes from the mock (a test in `api/createApi.test.ts`
  checks it). Without it (or with `VITE_USE_MOCKS=true`) the whole app runs on the mock.
- TypeScript in strict mode. Tests for every service and state machine, plus privacy tests.

## Auth

- **Only method:** Continue with Microsoft, locked to Bennett's Microsoft directory
  (tenant ID `2c5bdaf4-8ff2-4bd9-bd54-7c50ab219590`). Students, staff and faculty can join.
  - Student-facing text never says staff or faculty can join (the welcome says "Every student is
    verified"); `apps/web/src/app/userFacingCopy.test.ts` enforces it. Sign-in itself is unchanged.
  - Reject everything else (personal Microsoft accounts, other tenants, other domains).
- **No other sign-in method.** No email codes, no passwords.
- **Flow:** server-side authorization-code flow with PKCE (confidential client) against Bennett's
  tenant endpoints.
  - `state` is kept in `identity.sign_in_flows` (10 minutes, one-time use: read and deleted in one query) and bound to the browser by a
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
  SHA-256 hash is stored, in `identity.sessions`. Fixed 30 days, then sign in with Microsoft again.
  Expired sessions, flows and rate-limit rows are swept on each new sign-in.
  - Suspending or deactivating an account ends all its sessions at once (accounts calls its
    `onRevoked` hook; auth wires it to `sessions.destroyAll`, one `DELETE` by account).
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
  - Nothing ever reads the author link to find who wrote something, and we build no such tool
    (decided 2026-12-01; admins can't see authors either).
- **Dev app registration:** "Bennett Circle (dev)" in Ansh's own Azure directory (multi-tenant,
  client id `7b80daad-a71f-4180-b871-40c0f340da08`, redirect
  `http://localhost:5173/api/auth/microsoft/callback`). Bennett students can consent themselves
  (tested). The consent screen shows "unverified": before launch, verify the publisher or register
  the app in Bennett's directory. The client secret lives only in `apps/api/.env`.
- **Local dev:** Postgres 16 only: `brew install postgresql@16`, `brew services start
  postgresql@16`, then `createdb circle && createdb circle_test`. Setup and env vars are in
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
  `005_lost_found.sql` (Lost & Found posts, their photos, Lost & Found DMs) and `006_feed.sql`
  (feed posts, upvotes, saves), `007_threads.sql` (replies, reply upvotes; its thread labels are dropped by `011`),
  `008_polls.sql` (polls, options, votes), `009_notifications.sql` (the bell),
  `010_auth_state.sql` (sessions, sign-in flows and rate limits in Postgres, decision 25),
  `011_drop_thread_labels.sql`, `012_media.sql` (photo uploads), `013_no_profile_photo.sql`,
  `014_media_video.sql`, `015_stats.sql` (admin counters, decision 29) and
  `016_notifications_v2.sql` (13 bell kinds, DM-linked items, 7-day expiry, per-person switches) and
  `017_lost_media.sql` (Lost & Found photos through `media`, decision 32),
  `018_ride_group_chat.sql` (ride group chats, removing riders, host hand-over; decision 33),
  `019_match_group_chat.sql` (game group chats; decision 34) and
  `020_notification_chats.sql` (one bell item per chat, group chat and new-host bell items; decision 37),
  `021_dm_hidden.sql` (delete a chat for me; decision 44),
  `022_chat_cleanup.sql` (cancel times, chat delete grants; decision 45) and
  `023_aws_cost.sql` (`stats.aws_cost`, the shared cost reading).
- **Photos (feed, Buy & Sell, Lost & Found):** the `media` module (migration `012`). The phone shrinks each
  photo (canvas, ≤ 1600 px, JPEG: drops EXIF/GPS); `POST /api/media/uploads` gives a one-time
  upload link (presigned S3 PUT on AWS, a dev route locally); `POST /api/media/:id/complete`
  strips every metadata segment again and stores `media/<id>.jpg`, served at `/media/<id>.jpg`
  (CloudFront → private S3 bucket; the API itself locally). Posts, listings and Lost & Found items
  attach ready ids (`photoIds`), created together with them in one transaction. URLs are unguessable ids, public like the rest of `/media`; cached 1 hour so a
  deleted post's photos stop being served soon after. 15 photos per account per day.
- **Photos (Lost & Found):** one per item (`LOST_MAX_PHOTOS`), uploaded with purpose `lost` and
  linked in `content.lost_photos` (migration `017`, decision 32). Before that they were stored in
  Postgres (`content.lost_item_photos`, migration `005`); `npm run lost:move-photos` copies those
  into media once per database (idempotent, content role only, never prints who posted). The old
  table is no longer read by the API and is dropped by a later migration once every database has
  been moved.
  To move to S3 through the `media` module (Supabase free has 500 MB; see Hosting).

## State machines

Each one changes only through its owning module. Store the state as a single `status` value.

| Entity | States → transitions |
|---|---|
| Account | `unverified → active ⇄ suspended`; any → `deactivated` (terminal). Owner: `apps/api/src/modules/accounts/accountMachine.ts`. No `reverify_due`: the fixed 30-day session forces a fresh Microsoft sign-in |
| Post | `published → removed` (author deletes, or an admin with `npm run admin:remove`). No reports for now; `reported`/`hidden` come back with Report. Hot score is a derived column (updated on upvote), not a state. Owner: `apps/api/src/modules/feed/postState.ts` |
| Reply | `published → removed` (author deletes, or an admin). A removed reply is left out of the thread, no "deleted" placeholder; replies under it stay in its place and still show who they answered. Not upvoted after removal. Anonymous repliers carry no label. Owner: `apps/api/src/modules/threads/replyState.ts` |
| Post video (web) | Playback `paused ⇄ playing` (never autoplays: starts paused on its poster, tap or the play button plays, tap again pauses; pauses itself when scrolled off screen) and sound `off ⇄ on` (the pill). Owner: `apps/web/src/features/feed/PostMedia.tsx` |
| Poll / vote | poll `open → closed` (1, 3 or 7 days after posting; derived from `ends_at`, never stored) · per student `not_voted → voted` (once, final; results shown after voting, to everyone once closed). Owner: `apps/api/src/modules/polls/pollState.ts` |
| Media upload | `requested` (upload link issued) `→ ready` (cleaned copy stored) `→ attached` (to one post, listing or Lost & Found item). anything never attached (`requested` or `ready`) older than 24 h is swept on the next upload request; deleting a post deletes its media (files and rows). Videos share this lifecycle (`kind`); a video is attached with its cover photo to one post (`post_media` positions 0 and 1). Owner: `apps/api/src/modules/media/mediaState.ts` |
| Photo upload (web) | Per picked photo: `shrinking → uploading → ready`; `shrinking → failed` (can't decode: remove only); `uploading → failed → uploading` (Retry keeps the shrunk copy); removed from any state. A post or listing submits only when every photo is `ready`. Owner: `apps/web/src/features/media/photoUploads.ts` |
| Video upload (web) | One per post: `preparing → uploading → ready`; `preparing → failed` (too long, too big, unreadable, or the phone can't encode: remove only); `uploading → failed → uploading` (Retry keeps the prepared copy and cover, re-sends only what didn't upload); removed or replaced from any state. `uploading` sends the cover (a photo upload) and the video. Post submits only when `ready`. Owner: `apps/web/src/features/media/videoUpload.ts` |
| Admin access (web) | `checking → allowed \| denied` from the first admin request; any failure, being signed out or an unknown sub-path is `denied` and renders the app's not-found screen, identical to a wrong URL. Owner: `apps/web/src/features/admin/hooks.ts` (`useAdminAccess`), rendered by `apps/web/src/app/AdminRoute.tsx` |
| Notification | `unread → read` (bell opened; stored as `read_at`) → deleted 7 days after `created_at`, read or not (`NOTIFICATION_TTL_DAYS`). Created for 18 kinds (`NOTIFICATION_KINDS`): a reply to my post or reply, each upvote turned on for my post or reply, my poll ending (lazily, once, when I open the bell), messages in a DM or a ride / game group chat I'm in (collapsed: one unread item per chat, `message_count` + 1 and moved to now on each new message; once read, the next message starts a new one; the title says how many), a host or organizer hand-over in a ride or game I'm in, a seat or game spot asked for / accepted / declined (auto-declines too), removed from a ride by its host or from a game by its organizer, a Lost & Found claim on my item. Never for my own action, never when my switch for that kind's group is off (not created at all). Deleted: mine when I open the bell, everyone's at most once an hour per server when one is created (no scheduled job). Owner: `apps/api/src/modules/notifications` (`notificationState.ts`, `service.ts`) |
| Notification settings | Six switches (`NOTIFICATION_GROUPS`: replies, upvotes, polls, messages, plans, lostFound), each `on ⇄ off`, all on by default. Stored per author id in `content.notification_settings`, only the switches someone changed. Owner: `apps/api/src/modules/notifications/settings.ts`; UI on You (`apps/web/src/features/me/notificationSettings.ts`) |
| DM visibility (per person) | `shown → hidden` (Delete chat) · `hidden → shown` (Undo, the other person writes after `hidden_at` — the order is the database's: both lock the conversation, never compare app clocks — or files a new seat / join request in it). While hidden, messages up to `hidden_at` count as read (the read cursor isn't moved, so Undo restores the unread count). Only for me; the other person's copy never changes. Not while a request in it waits for my answer. Owner: `apps/api/src/modules/chat` |
| Chat (DMs and group chats) | `active → ended` (its ride left / game started / listing sold / item resolved or expired, or cancelled) `→ erased` 24 h (rides, games) or 3 days (listings, Lost & Found) later, for both people, with its bell items. The subject row itself stays. Owner: `apps/api/src/jobs/chatCleanup.ts`, asking each subject's module; chat, rides and sports erase their own tables |
| Ride | `open ⇄ full`, `open/full ⇄ closed`, → `cancelled` (owner, or the host left with nobody else in it), → `completed` (time passed). `full` when the host (owner) + accepted riders fill `seatsTotal` (which counts the host). Taking the last seat auto-declines every waiting request (`declinedBecauseFull`). A rider leaving or being removed frees a seat (`full → open`). The host can change: when the host leaves, the rider accepted first becomes the owner (a seat frees up, `full → open`) and every waiting request is declined (`declinedBecauseHostLeft`); with nobody else in it the ride is `cancelled` (hidden everywhere). Rides more than 2 h past departure drop out of the list. Owner: `apps/api/src/modules/rides` |
| Seat request | One per (ride, rider): `requested → accepted / declined / withdrawn`; `accepted → left` (the rider leaves before departure) / `removed` (the host removed them; final, they can't ask again) / `promoted` (the host left and this rider, accepted first, became the host); `declined / withdrawn / left / promoted → requested` while the ride is `open`. Leaving and removal free the seat (a `full` ride goes back to `open`). Host accepts, declines or removes; rider withdraws or leaves. Accept, leave, remove and the host hand-over run under a row lock on the ride. Owner: `apps/api/src/modules/rides` |
| Ride group chat | One per ride. Members are not stored: the ride's current host and accepted riders, so accepting adds someone and leaving or removal takes them out at once (404 after). Event lines `joined / left / removed / host` are written in the same transaction as the change. Writable while the ride is upcoming (`canSend`), read-only after; a cancelled ride's chat is gone. Per member `unread ⇄ read` (read cursor, `content.ride_chat_reads`). A message rings every other member's bell (one item per chat, decision 37). Owner: `apps/api/src/modules/rides` |
| Listing | `active → sold / withdrawn / expired`; `expired → active` (relist). Only the seller marks it sold (sets `soldAt`). Shown while `isListingVisible()`: active, or sold for 3 days after `soldAt`; hidden after that, never deleted. Owner: `apps/api/src/modules/market` |
| DM conversation | One-to-one, about one subject: a listing (one per listing and buyer), a match (one per match, player and organizer) or a ride (one per ride, rider and host): asking a new host or organizer opens a new DM or a Lost & Found post (one per post and replier). Created get-or-create by "Message seller" (market), "I'm in" or "Message organizer" (sports), "Ask for a seat" (rides), "This is mine" / "I found it" (lostfound) through chat's `DmDirectory`; never with yourself. Listing DMs: new ones only while the listing is `active`. Match DMs: while the match is upcoming (recruiting or full; messaging only when full). Ride DMs: new ones only while the ride is `open`; once it isn't, only DMs with accepted riders can still be written in (`canReply`), the rest are read-only. A DM with someone who is no longer the host (ride) or organizer (match) is read-only. Other existing DMs stay open. Per participant: `unread ⇄ read` (read cursor). Owner: `apps/api/src/modules/chat` |
| Lost item | `open → resolved` (poster: "Got it back" / "Returned to owner"); `open → expired` is derived 30 days after posting, never stored. Resolved posts show 3 days (`isLostItemVisible`), then are hidden; closed posts take no new replies, existing DMs stay. Owner: `apps/api/src/modules/lostfound` (`itemState.ts`) |
| Found item | `open → claim_pending (check question) → returned`, or back to `open`; → `expired` |
| Match | `recruiting ⇄ full → played`; → `cancelled` (the organizer left with no accepted player in it). `full` when the organizer, their guests and accepted players fill `playersTotal`; a player leaving or being removed makes it `recruiting` again. The organizer can change: when they leave, the player accepted first becomes the organizer (`organizer_author_id` updated under the row lock); the guests they brought stay counted (`players_already_in` unchanged). Matches more than 2 h past their start drop out of the list. Staff and faculty may organize and join (nothing in Sports needs an enrollment). Owner: `apps/api/src/modules/sports` |
| Join request | One per (match, player), the same machine as a seat request: `requested → accepted / declined / withdrawn`; `accepted → left` (the player leaves before the start) / `removed` (the organizer removed them; final, they can't ask again) / `promoted` (the organizer left and this player, accepted first, is the organizer now); `declined / withdrawn / left / promoted → requested` (ask again, recruiting only). When the organizer leaves, every `requested` one is declined with `declined_because_host_left`. Organizer accepts, declines or removes; player withdraws or leaves. Every change to `accepted`, and the hand-over, runs under the match row lock (`SELECT … FOR UPDATE`). Owner: `apps/api/src/modules/sports/requestState.ts` |
| Game group chat | One per match, the twin of a ride group chat (decision 34). Members are not stored: the match's current organizer and accepted players. Event lines `joined / left / removed / host` are written in the same transaction as the change. Writable while the game is upcoming (`canSend`), read-only after; listed for 7 days after the start; a cancelled game's chat is gone. Per member `unread ⇄ read` (`content.match_chat_reads`). A message rings every other member's bell (one item per chat, decision 37). Owner: `apps/api/src/modules/sports/groupChat.ts` |
| Plan membership | Plans lists the upcoming rides and matches I own or was accepted into (`rides.mine`, `sports.mine`); each opens its page, which links to its group chat |
| Report | Not built for now (no Report button). Later: `filed → in_review → actioned / dismissed` (moderators never see identity) |
| Create flow (UI) | `closed → menu_open → sheet_open → submitting → done / error`; error → sheet_open (retry); can't close while submitting. Owner: `apps/web/src/app/create/createFlow.ts` |
| Sign-in (UI) | `welcome(notice?) → ms_picking → ms_checking → personal_rejected / confirm_details` (simulated picker, mock only) · `welcome → confirm_details` (RESUME: account pending after the redirect back) · `confirm_details → entering → done`. Owner: `apps/web/src/features/auth/signInMachine.ts` |
| Session (UI) | `loading → signed_out ⇄ signed_in`, derived from GET me. Owner: `apps/web/src/features/session/hooks.ts` |
| Nav pill size (UI) | `expanded ⇄ compact`: `expanded` at rest, within 24 px of the top, or when scrolling up; `compact` (icons only, smaller) when scrolling down; scroll moves under 6 px are ignored. Always `expanded` while the Create menu is open. Never hidden. Owner: `apps/web/src/app/nav/useCompactOnScroll.ts`, used by `NavPill.tsx` |
| Ride / Match (UI view) | Derived, never stored: `rideAction()` maps status + my request to `join / open_chat / full / removed / closed / cancelled / completed` (`open_chat` opens the group chat); `matchAction()` likewise. Owner: `apps/web/src/features/explore/{rideView,matchView}.ts` |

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
| `DELETE /api/messages/:id` | → 204 | Delete the chat for me (decision 44): hidden from my list, marked read. 404 for non-participants; 409 for a request still waiting for my answer |
| `POST /api/messages/:id/restore` | → 204 | Undo a delete. 404 for non-participants |
| `GET /api/rides` | → `Ride[]`, soonest first | Upcoming only; full rides included (shown as full) |
| `GET /api/rides/:id` | → `Ride` | |
| `POST /api/rides` | `CreateRideInput` → 201 `Ride` | Owner = me |
| `POST /api/rides/:id/requests` | → `{ conversationId }` | "Ask for a seat": DM + seat request. Not my own (403); `open` only (409, no new DM); idempotent while requested/accepted |
| `POST /api/rides/requests/:id/accept` · `/decline` | → 204 | Owner only (404 for others); must be `requested`; accept needs `open` (409); the last seat auto-declines the rest |
| `POST /api/rides/requests/:id/withdraw` | → 204 | The rider only; must be `requested` |
| `POST /api/rides/:id/leave` | → 204 | An accepted rider, or the host, leaves before departure (409 if not in it or departed; 404 unknown). A rider frees their seat (full → open). The host hands the ride to the rider accepted first (or it is cancelled when nobody else is in it); waiting requests are declined |
| `POST /api/rides/requests/:id/remove` | → 204 | Host only (404 for others): an accepted rider → `removed`. Frees the seat (full → open); before departure only (409); bell `ride_removed` |
| `GET /api/rides/chats` | → `RideChat[]`, latest activity first | Group chats I'm in (upcoming rides, or departed within 7 days) |
| `GET /api/rides/:id/chat` | → `RideChat` | Members only (404 for anyone else, and for cancelled rides) |
| `GET /api/rides/:id/chat/messages` | → `RideChatMessage[]`, oldest first | Members only; marks the chat read for me |
| `POST /api/rides/:id/chat/messages` | `SendRideChatInput` → 201 `RideChatMessage` | Members only; 409 once the ride has left (`canSend` false) |
| `GET /api/rides/mine` | → `Ride[]`, soonest first | Upcoming rides I own or was accepted into (Plans) |
| `GET /api/lost/items` | → `LostItem[]`, newest first | Open (≤ 30 days) and resolved for 3 days. `author` is `anonymous` or the enrollment number; anonymous posters are never looked up |
| `GET /api/lost/items/:id` | → `LostItem` | 404 when hidden, unless it's mine or I have a DM about it |
| `POST /api/lost/items` | `CreateLostItemInput` → 201 `LostItem` | Poster = me; staff always anonymous; `when` not in the future; check question kept for found items only. Optional `photoIds` (1, a ready `lost` upload of mine, unused): item and photo are created together or not at all (400 and no item otherwise). `photoUrls` in every `LostItem` |
| `POST /api/lost/items/:id/resolve` | → `LostItem` | Poster only (403); open → resolved (409 otherwise) |
| `POST /api/lost/items/:id/conversation` | `{ answer? }` → `{ conversationId }` | "This is mine" / "I found it". Not my own (403); open only (409, unless the DM exists); a check question needs `answer` (400), sent as the first message "Check answer: …". Replier sees the poster as "Anonymous" or first name + enrollment; the poster sees the replier's first name |
| `POST /api/messages/:id/messages` | `SendDmInput` → 201 | 409 when `canReply` is false (ride DM after the ride filled, rider not accepted) |
| `GET /api/sports/matches` | → `Match[]` | Upcoming only; recruiting first, full last (`compareMatches`) |
| `POST /api/sports/matches` | `CreateMatchInput` → 201 `Match` | Organizer = me |
| `GET /api/sports/matches/:id` | → `Match` | Any status (404 unknown). `members` (organizer first, then accepted players; first names), `guests`, `inGroupChat`; `requestId` on members for the organizer only |
| `POST /api/sports/matches/:id/requests` | → `{ conversationId }` | "I'm in": DM with the current organizer + join request. Not my own, or removed (403); recruiting only (409); idempotent while requested/accepted |
| `POST /api/sports/matches/:id/conversation` | → `{ conversationId }` | DM without a request. Not my own (403); upcoming only (409) |
| `POST /api/sports/requests/:id/accept` · `/decline` | → 204 | Organizer only (404 for others); must be `requested`; accept needs `recruiting` (409) |
| `POST /api/sports/requests/:id/withdraw` | → 204 | The player only; must be `requested` |
| `POST /api/sports/requests/:id/remove` | → 204 | Organizer only (404 for others): an accepted player → `removed`. Frees the spot (full → recruiting); before the start only (409); bell `match_removed` |
| `POST /api/sports/matches/:id/leave` | → 204 | Before the start (409). A player: `accepted → left`. The organizer: hand-over to the player accepted first (or cancel when none), waiting requests declined (`declinedBecauseHostLeft`, bell `match_declined`) |
| `GET /api/sports/chats` | → `MatchChat[]` | Game group chats I'm in, latest activity first |
| `GET /api/sports/matches/:id/chat` · `/chat/messages` | → `MatchChat` · `MatchChatMessage[]` | Members only (404 otherwise); reading the messages moves my read cursor |
| `POST /api/sports/matches/:id/chat/messages` | `{ text }` → 201 `MatchChatMessage` | Members only (404); 409 once the game is over |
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
  every module uses the real API (none stay on the mock). A dev-only
  "Testing as" picker on You sets `X-Dev-User` per browser tab (sessionStorage).

## Community feed

Decided 2026-12-01; Ansh builds it (step 1, posts, is built). What students see: `docs/PRODUCT.md` → Community
feed. Endpoints are added to this doc as each step is built.

- **Modules** (new files only; other modules use their public interfaces):
  - `feed`: posts, flairs, Hot/New, upvotes, saves, delete, admin remove.
  - `threads`: replies, "replying to", OP, reply upvotes.
  - `polls`: options, one final vote, results after voting.
  - `media`: upload links, media records, the video fallback. Lost & Found uses it too (decision 32).
  - `notifications`: the bell, and its settings. Feed, threads, chat, rides, sports and Lost &
    Found send through it.
  - `http/rateLimit`: becomes **per account** (Postgres), reusable by every module.
- **Tables** (schema `content`, author ids only, migrations `006` and up):
  `posts`, `post_media`, `post_upvotes`, `post_saves`, `replies`, `reply_upvotes`,
  `polls`, `poll_options`, `poll_votes`, `notifications`, `notification_settings`, `media_uploads`.
- **Techniques:**
  - **Anonymity by database role:** feed code runs as `circle_content`, which can't read
    `identity`. Enrollment numbers (non-anonymous posts) come only from `accounts.getPublicProfiles`.
  - **No Anon labels:** every anonymous reply shows just "Anonymous" (the post author's shows OP).
    The old per-thread Anon N labels were dropped (migration `011`), so readers can't tell two
    anonymous people apart or follow one person through a thread.
  - **Hot score:** Reddit-style (upvotes against age), stored on the post and updated on upvote,
    so the feed is one indexed query.
  - **Cursor paging:** "load more" passes the last post's (score or time, id), so no duplicates
    when new posts arrive.
  - **Poll privacy:** the server sends no counts until the viewer has voted or the poll closed.
  - **Direct uploads:** the server issues a one-time S3 upload link (presigned PUT); files never
    pass through the API. Photos are shrunk on the phone (canvas).
  - **Phone-first video:** the web app checks the phone can encode (WebCodecs
    `VideoEncoder.isConfigSupported`), makes a 720p copy (~25 MB / 2 min) and uploads that. If not
    supported, or encoding fails, it uploads the original (max 1 GB, multipart, resumable) and the
    video Lambda (ffmpeg) makes the copy and deletes the original.
  - **New posts ↑:** the web app polls about every 30 s for a count of newer posts; no sockets.
  - **Live lists:** the bell, the DM list and the ride / game group chat lists re-check every 30 s while the app is visible and at once when it becomes visible again (`lib/live.ts`, decision 36). Nothing runs in the background.
- **Limits (per account):** posts 5/h, replies 60/h, photos 15/day, videos 3/day, upvotes 300/h.
- **Feed API** (build steps 1–3: posts, replies, polls). Router at `/api/feed`, every route signed in. Shapes from
  `packages/shared/src/feed.ts` (`feedQuery`, `createPostInput`, `post`, `feedPage`).

| Method · path | Body → reply | Rules |
|---|---|---|
| `GET /api/feed/posts?sort&flair&q&cursor` | → `FeedPage` (20 posts, `nextCursor`, `asOf` = server time) | Published only. `hot`: `hot_score` desc; `new`: `created_at` desc (then id). `cursor` = the last post's (key, id), opaque; bad cursor 400. `q`: case-insensitive "contains" (ILIKE, no index yet) |
| `GET /api/feed/posts/:id` | → `Post` | 404 unknown or removed |
| `POST /api/feed/posts` | `CreatePostInput` → 201 `Post` | Staff and faculty always anonymous (server). Up to 5 `photoIds` (ready, yours, unused) or a poll, not both. 5 per hour per account |
| `GET /p/:id` (outside `/api`) | → HTML with Open Graph tags | Public, no sign-in; per IP 120/min (like sign-in, an exception to decision 24). Always 200; generic card for removed, unknown or invalid ids; `Cache-Control: public, max-age=300`; its own CSP allowing only the redirect script. Owner: `feed/sharePreview.ts` |
| `GET /p/:id/card.png` | → PNG 1200 × 630 | The post drawn as a card (decision 42); 302 to the logo card when it can't be drawn. Same limits and cache as the page |
| `GET /s/:kind/:id` (outside `/api`) | → HTML with Open Graph tags | `kind`: `ride`, `game`, `sell`, `lost` (decision 43). Public, per IP 120/min, always 200, plain card when unknown or no longer available, 5-minute cache, own CSP. Shows only the owning module's `linkPreview`. Owner: `http/shareLinks.ts` |
| `GET /s/:kind/:id/card.png` | → PNG 1200 × 630 | The drawn card for a ride, game, listing without a photo, or Lost & Found item; 302 to the logo card when gone |
| `POST /api/media/uploads` | `CreateUploadInput` → 201 `UploadTicket` | Signed in; photos 15/day, videos 3/day per account. PUT the file to `uploadUrl` with `headers` within 10 minutes |
| `POST /api/media/:id/complete` | → `MediaReady` | Uploader only (404); 409 before upload. Photos: 400 not a JPEG, > 2 MB or > 1600 px; metadata stripped. Videos: 400 not an MP4, location atoms or XMP, > 2 min, > 720p or > 40 MB; length read from `mvhd`. Idempotent |
| `DELETE /api/feed/posts/:id` | → 204 | Author only (403); `published → removed`, gone for everyone |
| `PUT` · `DELETE /api/feed/posts/:id/upvote` | → `Post` | Idempotent on/off; upvotes and `hot_score` change in one transaction. 300 per hour per account |
| `PUT` · `DELETE /api/feed/posts/:id/save` | → `Post` | Idempotent on/off; 404 on a removed post (unsaving still deletes the save) |
| `GET /api/feed/saved` | → `Post[]` | My saves, latest first, published only, max 50 |
| `GET /api/feed/mine` | → `Post[]` | My posts, newest first, published only, max 50 |
| `POST /api/feed/posts/:id/vote` | `{ optionId }` → `Post` | One final vote (409 "You already voted."); 409 after `ends_at`; 400 no poll / unknown option |
| `GET /api/feed/posts/new-count?since&flair` | → `{ count }` | "New posts ↑": published posts newer than `since` (the first page's `asOf`); the web app asks every 30 s |
| `GET /api/notifications` | → `Notification[]` | Mine from the last 7 days, newest first, max 50 (deletes my expired ones first). Never says who: a title by kind, then the start of my post or reply or the subject's name (listing, ride, game, item), and a link (`/post/:id` or the DM). Posts or replies removed since are left out |
| `POST /api/notifications/read` | → 204 | All mine `unread → read` |
| `GET /api/me/notification-settings` | → `NotificationSettings` | My six switches; all `true` until I change one |
| `PUT /api/me/notification-settings` | `NotificationSettingsPatch` (any of the six) → `NotificationSettings` | Changes only the given switches, returns all six. 60 per hour per account |
| `PUT /api/me/visibility` | `VisibilityPatch` (any of `course`, `year`, `interests`) → `Me` | "Plan members see" on You. Changes only the given fields of my account's `visibility`, under a row lock; 404 unless active. 60 per hour per account. Owner: `accounts` (`meRouter`) |
| `GET /api/feed/posts/:id/replies?sort=top\|newest` | → `Reply[]` | Flat: first-level replies in sort order (the web app always asks for `top`), each followed by its replies oldest first. Deleted ones included (`deleted`, empty text). 404 post removed |
| `POST /api/feed/posts/:id/replies` | `CreateReplyInput` → 201 `Reply` | `replyToId` must be a reply of this post (400). Staff always anonymous. 60 per hour per account |
| `DELETE /api/feed/posts/:id/replies/:replyId` | → 204 | Author only (403); `published → removed`, children stay |
| `PUT` · `DELETE /api/feed/posts/:id/replies/:replyId/upvote` | → `Reply` | Idempotent; same 300/h budget as post upvotes; 404 on a deleted reply |

- **Modules:** `feed` (posts, the vote route), `threads` (replies), `polls` (options, votes,
  views). They talk through ports wired in `container.ts` (`PostLookup`, `ReplyCounts`,
  `PostPolls`), never each other's tables. A post and its poll are created in one transaction
  (`db/transaction.ts`, a unit of work that repositories join).
- **Admin remove (step 7):** `npm run admin:remove -- post <postId>` or `-- reply <postId> <replyId>`.
  Runs as `circle_content` only (also for its identity repo), so the database itself stops it from
  ever reading who wrote something. Prints only the id.
- **Notifications** are a module of their own (`notifications`). Other modules tell it what
  happened after their action commits, through `NotificationSender` (`replyCreated`, `upvoted`,
  `conversationEvent`), which never throws, so a failed notification never fails the action. It
  checks "not my own action" and "switch on" before building anything. Poll ends come from polls
  through a port. Titles live in one file (`notifications/text.ts`) and never name a person.
  - **Two item shapes** (a database check enforces them): about a post (only ids stored; the text
    is built from my post or reply when I open the bell, so removed ones drop out) or about a DM
    (the conversation id plus a title and subject written at creation: never a name, enrollment
    or id).
- **OP rule:** the post author's replies are marked OP; on an anonymous post, a reply with their
  name is never marked OP (it would show who wrote the post).
- **Per-account limits:** `accountRateLimit` in `http/rateLimit.ts` (one atomic upsert on
  `identity.rate_limits`, keyed by a hash of the account id, used after `requireUser`). Over the limit: 429 "Slow down a bit, try again in
  N minutes." Any module can use it; sign-in keeps its per-IP limit.
- **Privacy in the feed:** responses carry no email, account id or author id; anonymous authors
  are never passed to `accounts.getPublicProfiles` (tests check both).
- **Build order** (each step tested and working on localhost before the next):
  1. Posts (create, flairs, Hot/New, upvotes, Save, delete, limits) · 2. Replies · 3. Polls ·
  4. Photos (media module, S3 links) · 5. Videos (phone 720p, Lambda fallback) ·
  6. Notifications + New posts ↑ · 7. Admin remove command · 8. Hosting.
- **Check before building:** that Supabase's pooler accepts our two roles (`circle_identity`,
  `circle_content`); if not, rethink before going further, since anonymity depends on it.

## Hosting

Decided 2026-12-01 (Ansh). Free plans first, costs near ₹0. Build step 8: written as code in `infra/`
(AWS CDK, see `infra/README.md`) and `.github/workflows/deploy.yml`; not deployed until the one-time
setup is done and `main` is merged.

```
browser ──► CloudFront (one address, HTTPS)
              ├─ /        → S3 website bucket
              ├─ /api/*   → Lambda (Express app) ──► Supabase Postgres (pooler)
              ├─ /p/*     → Lambda (share link previews, cached 5 minutes)
              └─ /media/* → S3 media bucket (private) ◄── phone uploads with a one-time link
background: raw video in S3 → video Lambda (ffmpeg) → 720p copy
            EventBridge (nightly) → jobs Lambda → database backup in S3 (kept 14 days)
```

| Part | Service | Notes |
|---|---|---|
| One address | CloudFront + `cirxle.in` | `https://cirxle.in` since 2026-12-06 (decision 46); `www.` and the old `*.cloudfront.net` address redirect to it. One origin for web, API and media (enables the `__Host-` cookie) |
| Website | S3 | Built `apps/web/dist` |
| API | Lambda, `ap-south-1` (Mumbai), Node 22 | Same Express app; a small `lambda.ts` entry beside `server.ts`. Localhost unchanged |
| Database | Supabase free (Postgres) | Only the API connects, through the pooler, small pool per Lambda. Supabase's Data API and keys are never used by the browser |
| Media | S3 + CloudFront | Private bucket; raw uploads deleted after processing |
| Video fallback | Lambda + ffmpeg layer | Started by an S3 upload event |
| Jobs | EventBridge Scheduler → Lambda | Nightly backup, clean unfinished uploads |
| Secrets | SSM Parameter Store | Microsoft secret, DB URLs. Never in the repo |
| Logs | CloudWatch Logs | 14-day retention; identity already redacted by `pino` |
| Infrastructure | AWS CDK (TypeScript) | Everything defined in code, nothing clicked by hand |
| Deploys | GitHub Actions after a merge to `main` | AWS access through OIDC, no stored keys. Never from a Claude session |
| Cost alarm | AWS Budgets | Email at 6 USD (~₹500)/month; budgets are in USD |

- **No Docker:** nothing here runs a server we manage (Lambda takes a zip; ffmpeg is a layer).
- **Cost:** about ₹0–100/month while small (mostly S3 storage). Grows only past Supabase's free
  plan or CloudFront's 1 TB, which the phone-made 720p videos prevent.
- **Free-plan limits to watch:** Supabase 500 MB database and ~5 GB egress/month (keep responses
  small; no files in Postgres); Supabase pauses after ~1 week idle; Lambda cold start ~1 s.
  Check current limits before relying on them.
- **How the API runs on Lambda:** `apps/api/src/lambda.ts` wraps the same Express app
  (`runtime.ts`, shared with `server.ts`). On a cold start it reads its settings from SSM
  (`/circle/prod/api/*`; nothing secret in the Lambda environment), with 2 connections per pool.
  The owner database URL (`/circle/prod/deploy/DATABASE_URL`) is read only by the deploy job, for
  migrations.
- **Only CloudFront reaches the API:** CloudFront adds a secret `x-origin-verify` header and the
  API refuses requests without it (`http/cloudFront.ts`, on when `ORIGIN_VERIFY_SECRET` is set,
  required in production). The rate-limit client IP then comes from `CloudFront-Viewer-Address`.
  CloudFront forwards only `origin`, `content-type`, `accept` and that header, plus cookies and the
  query string, and never caches `/api/*`.
- **`PUBLIC_ORIGIN`** is the CloudFront address, written to SSM by the stack (an env var would
  make the Lambda and CloudFront depend on each other). Production refuses a non-https origin.
- **Deploy order** (`deploy.yml`, after a merge to `main`): the CI checks, then migrations, then
  the web build (`VITE_API_URL=/api`), then `cdk deploy CircleApp`. The dev "Testing as" picker
  never appears in a production build.
- **Microsoft redirect URIs:** `https://cirxle.in/api/auth/microsoft/callback` (added 2026-12-06)
  and the old `cloudfront.net` one, kept until the switch is checked; then remove it.
- **Still to do:** the `__Host-` cookie prefix on our own domain.

## Admin page and metrics

- **Where:** `/admin` (web, lazy-loaded chunk) and `/api/admin/{overview,people,activity,system}` (shapes: `packages/shared/src/stats.ts`). `requireAdmin` answers non-admins exactly like an unknown route. Tabs: Overview, People, Activity, System.
- **Counters:** `stats.counts (metric, hour, flair, n)`, hour = start of the IST hour; +1 after an action commits, through the `StatsCounter` port, which never throws. Only feed metrics registered with `byFlair` may carry a flair. Migration `015` backfilled history from existing rows (shares opened, feature opens and "ride became full" start on 2026-12-02).
- **Active users:** `identity.account_days (account_id, day)`, marked by `requireUser` at most once a day; "last seen" is the latest day.
- **Privacy rule:** the admin, stats and people code never reads `author_links` or `author_id` (a test greps for it). Content numbers are totals, by flair, hour or day, never by kind, course or batch. People details only in people counts and the accounts list. No export.
- **System numbers:** CloudWatch (Lambda in ap-south-1, CloudFront in us-east-1, S3), `pg_database_size`, Cost Explorer; everything cached 5 minutes per Lambda; read only when an admin opens the page. A read where any part failed is kept 1 minute only (`RETRY_MS`), so a passing AWS hiccup doesn't show "—" for a day.
- **AWS cost:** Cost Explorer bills $0.01 a call, and each Lambda reading it for itself cost about $1 a day (2026-12-07). So the reading is shared: one row in `stats.aws_cost`, re-read from Cost Explorer only when older than 24 h, by one instance at a time (advisory lock; the others wait and find it fresh). A failed reading isn't saved. Owner: `withStoredCost` in the admin module. The 09:00 daily report still reads month-to-date itself (1 call a day).
- **System status:** decided on the server (`healthStatus` in the admin service), the page only words it: `down` when the database doesn't answer, `errors` when the API logged any error in 24 h, else `normal`.
- **Admin visits:** one `identity.admin_visits` row per admin per 10 minutes, checked and written in one step in Postgres (an advisory lock per admin), so it holds across Lambda instances. The `admin.view` log line carries no identity; `enrollment` is in the logger's redact list too.
- **Alerts:** SNS topic `circle-alerts` (email subscriptions are set up once from the CLI, never in code); alarms `circle-api-errors` and `circle-site-down` (health-check Lambda every 5 minutes); daily-report Lambda at 09:00 IST (summary, milestones kept in SSM `/circle/prod/stats/LAST_MILESTONE`, database ≥ 80%).
- **How to add a metric:** add one entry to `STAT_METRICS` in `packages/shared/src/stats.ts` (label, section, `byFlair` only for feed content), then call `stats.count('<name>')` right after the action commits. The registry-coverage test fails until it's counted somewhere; the admin page shows it automatically.

## Decisions

| # | Decision |
|---|---|
| 1 | Design **B · Premium minimal** only |
| 2 | Node + TypeScript (Express 5) over Spring and Fastify (the team knows Express) |
| 3 | Postgres first; NoSQL only if needed (Redis dropped 2026-12-02, see 25) |
| 4 | Sign-in: Microsoft only; anyone in Bennett's directory with `@bennett.edu.in` (students and staff); email-code fallback dropped |
| 5 | Anonymous by default; identity separated from content |
| 6 | Buy & Sell is never anonymous (shows enrollment number) |
| 7 | Hangouts removed; Explore = Rides, Buy & Sell, Sports, Lost & Found |
| 8 | One repo (`circle-college/Cirxle`, moved from `evilwithin3812/temp` on 2026-12-06; both owners), no forks; branches `ansh` / `nitesh` (picked by `DEV_NAME`); owners merge to `main` |
| 9 | Opus orchestrator, max 2 Opus builders + 1 Sonnet helper |
| 10 | No hosted preview for now: both developers check changes on localhost (`npm run dev`, mock data) |
| 11 | Server-side PKCE sign-in; fixed 30-day sessions (in Postgres since decision 25) |
| 12 | Staff and faculty can join but always post anonymously (no enrollment, course or year) |
| 13 | Buy & Sell DMs are one-to-one (per listing and buyer), live under Plans → Messages, and show first name + enrollment number to both sides |
| 14 | Sold listings show as SOLD for 3 days, then are hidden (kept in the database) |
| 15 | One API (`apps/api`): auth and accounts (Ansh) plus market and chat (Nitesh); content stores author ids in the `content` schema |
| 16 | ~~Sports has no group chat~~ (replaced by 34). Joining is a request in a DM with the organizer, who accepts (Need −1) or declines; full matches sort last; Sports cards and DMs show the first name only |
| 18 | Lost & Found replies are private DMs with the poster, never public threads. Anonymous posters stay anonymous in the DM. Photos lived in Postgres at first (replaced by decision 32) |
| 17 | ~~Rides have no group chat~~ (replaced by 33). A seat is still requested in a DM with the owner, who accepts (seats left −1) or declines; when full, waiting requests are auto-declined and nobody new can contact the owner |
| 19 | Feed: flairs replace topics; Hot (default) and New; up to 5 photos or 1 video or a poll per post; Instagram-style flat replies; upvotes only; Save is a bookmark on each post, ••• only on your own (Delete); no Report, Block or Show less for now |
| 20 | Nobody can see who wrote an anonymous post, admins included: no author lookup tool. Harmful posts are removed by Ansh or Nitesh without seeing the author |
| 21 | Hosting: AWS Lambda + S3 + CloudFront, Supabase free (Postgres), Mumbai; no Docker; infrastructure in AWS CDK |
| 22 | Photos and videos live in S3, never in Postgres; uploads go straight from the phone with one-time links |
| 23 | Videos: the phone makes a 720p copy and uploads only that; phones that can't send the original (max 1 GB) and a Lambda makes the copy |
| 24 | Rate limits are per account (not per IP), shared by every module |
| 25 | No Redis (2026-12-02): sessions, sign-in flows and rate limits live in Postgres (`identity` schema, `circle_identity` only), one fewer hosted service. Rate-limit keys store hashes, never a raw IP or account id |
| 26 | Anonymous repliers are always just "Anonymous": no per-thread Anon N labels (2026-12-02), so nobody can tell two anonymous people apart. OP stays |
| 27 | No profile photos (2026-12-02): people appear as initials in a circle (a mask when anonymous); posts with a Bennett ID show the ✓ verified mark. The `photo` visibility switch is gone (migration `013`) |
| 28 | Sharing (2026-12-02): a Share button on every feed post gives `/p/<id>`. Its link preview (WhatsApp etc.) shows the flair, the first ~100 characters and the first photo or video cover to anyone with the link, for every flair. Never the author, counts, poll results or replies; removed or unknown posts show "This post is no longer available."; `noindex`. Opening the post itself still needs a Bennett sign-in |
| 29 | Private admin page `/admin` (2026-12-02): only accounts in `ADMIN_ACCOUNT_IDS` (SSM); everyone else gets the exact 404 of an unknown route, and nothing links to it. Read-only. Activity counters (`stats.counts`: metric, IST hour, optional flair, n) with no person columns; people numbers and the accounts list from `identity` only. Never who did what: content numbers are never split by kind, course or batch, "last seen" is a date. Every admin visit is recorded. Alerts by email (SNS `circle-alerts`): API errors, site down (5-minute health check), daily summary at 09:00 IST, milestones, database over 80%; AWS budget for cost |
| 30 | Notifications v2 (2026-12-02): in-app bell only (no push yet). 13 kinds: replies, every upvote, poll ended, DM messages, ride and game requests and answers, Lost & Found claims. Never says who; never for your own action. Six switches on You, all on by default; a switched-off kind is never created. Every item is deleted 7 days after it was created (migration `016`). Migration `018` adds a 14th, `ride_removed` (decision 33) |
| 31 | Nav pill (2026-12-02), following Apple's tab bar guidance: one-word labels under the icons, a capsule for the current tab, shrinks to icons while scrolling down and comes back on scroll up or at the top, never hides. Only the pill is fixed (no full-width bottom box), so mobile Safari doesn't paint a band. The + stays in the middle for now |
| 32 | Lost & Found photos in S3 (2026-12-02): through the shared `media` module like feed posts and listings (purpose `lost`, one photo per item, `content.lost_photos`), never in Postgres. The item and its photo are created in one transaction, so a failed photo can't leave a half-made post. Photo URLs are unguessable `/media/<id>.jpg` links like every other photo (decision 22's trade-off: they load without sign-in). Existing photos are copied over once with `npm run lost:move-photos`; the old table is dropped later |
| 33 | Ride group chats (2026-12-02, replaces 17): asking for a seat stays a private DM with the host; accepted riders and the host share one group chat per ride (members derived from seat requests, never stored). The host can remove a rider (seat frees up; they can't ask again). If the host leaves, the rider accepted first becomes the host and waiting requests are declined (they ask the new host in a new DM, so the new host never sees the old host's private messages); with nobody left the ride is cancelled and hidden, not deleted. The chat is read-only from 2 h after departure. First names only |
| 34 | Game group chats (2026-12-02): Sports works like Rides (decision 33). Asking to join stays a private DM with the organizer; the organizer and accepted players share one group chat per game. A player can leave, the organizer can remove a player (final). If the organizer leaves, the player accepted first becomes the organizer, waiting requests are declined (they ask the new organizer in a new DM), and the old organizer's DMs about the game turn read-only; with no accepted player the game is cancelled. The guests the organizer brought stay counted after a hand-over. Each module keeps its own chat tables (`content.match_chat_messages`, `content.ride_chat_messages`) so each owns its chat's rules; the shapes are shared (`matchChat.ts` reuses the ride chat's event kinds and member shape). Migration `019`. First names only |
| 35 | Plans holds group chats, Messages holds people (2026-12-04): a ride's or game's group chat is opened from its row in Plans (chat button, unread count), not listed in Messages. Messages is one-to-one DMs only: requests waiting for my answer on top, then other chats. Each tab of the Plans \| Messages switch shows its own unread; the nav badge still counts both. Front end only (`features/messages/inbox.ts`, `features/plans/planItems.ts`, `PlansScreen`); no API change. Why: DMs and group chats in one list were hard to tell apart (Meetup keeps event chats with the event; Instagram's hidden requests folder shows requests must stay visible) |
| 36 | Live bell and Plans counts (2026-12-04): polling, not sockets (Lambda). The bell, DMs and both group chat lists re-check every 30 s while Circle is visible and when it's reopened; never in the background. A failed check doesn't stop the next one. ~4 small requests per open app per 30 s: about ₹10/month at 200 students, ~₹1,100 at 1,000 heavy users; a combined "anything new?" endpoint can cut that ~4× later. First phase of `.claude/plan-notifications.md` |
| 37 | One bell item per chat; group chats ring the bell (2026-12-04): a DM or group chat message updates the recipient's one unread item for that chat (`message_count` + 1, moved to the top; partial unique indexes make it one even when messages race) instead of adding another. Group chat messages ring every other member; a host / organizer hand-over rings the members (the new one in their own words); joining and leaving don't ring. Never who wrote, never the text. The Messages switch covers DMs and group chats. Migration `020`; second phase of `.claude/plan-notifications.md`. Replaces "group messages don't ring the bell" in decisions 33 and 34 |
| 39 | Named authors by first name (2026-12-04): a signed post, reply or Lost & Found item shows `PublicAuthor` `{ kind: 'named', name, course?, year? }`: the first name with the verified check, plus course and year only while the author's You switches allow each. Never the enrollment number there: it is the first half of the sign-in email. Buy & Sell keeps first name + enrollment number (trust when money and meeting up are involved). Built in one place, accounts' `namedAuthor()`; staff and faculty still always appear anonymous. Lost & Found DMs show the poster's first name only |
| 40 | Back to the shared link after sign-in (2026-12-04): a signed-out visit to an app path (a shared post, later a ride or game) keeps that path in `sessionStorage` (this tab) and opens it once after sign-in; Microsoft brings everyone back to `/`, where `AppLayout` picks it up. Saved only by a visitor who arrived signed out, never after a sign-out or an ended session (so the next person in that tab lands on the feed). Only paths inside the app (`/…`, never `//`, a full URL or a backslash), never `/` or `/sign-in`. Owner: `apps/web/src/features/session/returnTo.ts`. Phase 1 of `.claude/plan-sharing.md` |
| 41 | Share message (2026-12-04): sharing a post sends a line with the link, `On Cirxle: "…"` (the post's first ~80 characters, one line, cut at a word), so chats without previews still read well; on a laptop the line and link are copied. Never the author. The same `excerpt()` (shared `share.ts`) cuts the preview text and the message. Phase 2 of `.claude/plan-sharing.md` |
| 42 | Post cards for shared links (2026-12-04): a text-only post's link preview shows the post drawn as a 1200 × 630 PNG (`GET /p/<id>/card.png?v=<hash of the text>`): dark like the app, the flair chip in its colour, the post text in Inter (cut at a word to fit), "cirxle." at the bottom; never the author. Drawn on request with `satori` (layout → SVG) and `@resvg/resvg-wasm` (SVG → PNG), both WebAssembly so the same code runs locally and on the ARM Lambda; the wasm and Inter `.woff` files are copied next to the API bundle (`share-card/`, infra `API_BUNDLING`). Cached 5 minutes like the page. Posts with a photo keep the photo; emoji are dropped from the card; text the Latin font can't draw (another script), removed and unknown posts get the logo card. Phase 3 of `.claude/plan-sharing.md` |
| 43 | Sharing rides, games, listings and Lost & Found (2026-12-04): a Share button on each (ride and game pages, listing cards, Lost & Found pages) shares `/s/<kind>/<id>` with a one-line message. The preview page is built by one shared renderer (`http/sharePage.ts`, also used by posts) from what the owning module's `linkPreview` allows, never a person: a ride's destination, time and seats left; a game's sport, time and players needed (never a meeting point or venue: anyone with the link sees it); a listing's title, price and first photo (never the seller); a Lost & Found item's kind, what and where (never the poster, its photo or the check question). Full, cancelled, departed, sold or closed things show "This is no longer available." The link opens the ride, game or Lost & Found page, or Buy & Sell for a listing (it has no page yet). CloudFront sends `/s/*` to the API like `/p/*`, caching by path plus the card's `?v=` only. Cards use Inter plus "Inter Ext" (latin-ext, for ₹ and accented letters). Phase 4 of `.claude/plan-sharing.md` |
| 44 | Delete a chat for me (2026-12-05): swiping a chat in Messages and confirming hides it from my list only (`content.dm_hidden`), counts it as read while hidden (its bell item is marked read), and offers Undo (which restores its unread count); the other person keeps everything, and it comes back when they write after I hid it. Not for a seat or join request still waiting for my answer (409, "Accept or decline the request first"); group chats aren't deleted by hand (they're erased automatically, phase 2 of `.claude/plan-chat-cleanup.md`). Migration `021` |
| 45 | Chats erase themselves (2026-12-05): once their subject is over, a chat is erased for both people, with the bell items about it: rides and games 24 h after they leave / start or are cancelled (`cancelled_at`, migration `022`), Buy & Sell listings 3 days after they're sold, Lost & Found items 3 days after they're resolved or expire (`CHAT_KEEP_AFTER_PLAN_MS`, `CHAT_KEEP_AFTER_ITEM_MS`). Each module decides what is due by its own rule (`chatsDueAmong`, `groupChatsDue`), chat erases DMs, rides and sports erase their group chats, notifications forgets the items; only chats go, never the ride, game, listing or item. Runs every hour in the API function (EventBridge `ChatCleanupSchedule` → `{ job: 'chat-cleanup' }`, `jobs/chatCleanup.ts`), locally with `npm run chats:cleanup`. `circle_content` may delete chat tables only. A DM erase is one transaction (conversations locked first), and the DM and group-chat steps run independently: a failed step is logged, the other still runs, and the next hour picks up what was left. Group chats are listed for 24 h after the ride / game (was 7 days). Listings can't be withdrawn or expire yet; when they can, stamp the time and add it to `chatsDueAmong`. Phase 2 of `.claude/plan-chat-cleanup.md` |
| 46 | Our own domain, `cirxle.in` (2026-12-06): registered at GoDaddy (Nitesh's account; renew there), DNS in a Route 53 zone in the AWS account (GoDaddy points at its 4 nameservers; ~$0.50/month), certificate in ACM `us-east-1` for `cirxle.in` and `www.cirxle.in` (CloudFront only takes certificates from there; free, renews itself). The zone and certificate were made once by hand; `infra/bin/circle.ts` passes their ids to `CircleApp` (`domain`). CloudFront answers on both names; a viewer-request function (`viewerRequestCode`) sends any other host (`www.`, the old `*.cloudfront.net`) to the same path on `https://cirxle.in` with a 301, on pages and on `/p/*` and `/s/*` share links, so there's one address for cookies and the API's origin check (`PUBLIC_ORIGIN` = `https://cirxle.in`). `/api/*` and `/media/*` aren't redirected (a page on `cirxle.in` only calls `cirxle.in`). The domain and `www` A/AAAA alias records are in CDK. Switching signed everyone out once (cookies belong to an address). The repo moved to `circle-college/Cirxle` the same day, so the deploy role's trust (`CircleSetup`, `githubRepo`) changed with it |
