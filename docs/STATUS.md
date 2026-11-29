# Status

Each developer's Claude updates **only its own section** at the end of a session. Newest entry first.

## Ansh (`ansh`)

**2026-11-29 (sign-in + localhost)**
- Done: frontend merged to `main` by Nitesh (https://github.com/EvilWithin3812/temp/pull/5).
- Done: email-code sign-in removed from the UI, the `CircleApi` contract and the mock. Continue with
  Microsoft is the only way in. 132 tests.
- Decided: **no hosted preview for now.** We both check changes on localhost (`npm run dev`, see
  `CLAUDE.md` §6). The temporary Cloudflare preview and Ansh's copy repo are dropped. The Pages-only
  `apps/web/public/_redirects` is removed.
- Next: settle the contract questions below, then the backend (`auth`, `feed` first).
- Notes for Nitesh: the auth contract is now `getMe`, `signInWithMicrosoft`, `confirmDetails`,
  `signOut` only. Don't build any email-code endpoints.

**2026-11-29 (frontend)**
- Done: frontend on mock data, every screen clickable.
  - Workspaces `apps/web` (Vite + React + TS) and `packages/shared` (Zod schemas). CI runs lint,
    typecheck, tests and build.
  - Design B primitives, `CircleApi` contract + in-browser mock, floating nav + Create menu.
  - Screens: Sign in, Feed, Thread, Compose, Explore (4 sections), Ride detail, the 4 create
    sheets, Plans, plan chat, You. 138 tests, including privacy checks (no email in content,
    anon labels per thread, Buy & Sell always shows the enrollment number).
- Open questions:
  - Ride `seatsTotal` counts the organizer, so "Seats for others" maxes at 5. Allow 6 (schema `max(7)`)?
  - Add `isOrganizer`/`isMine` to `Ride` and `isMine` to `Reply` (for organizer actions and a "You" badge).
  - Rides need close/cancel endpoints for the organizer actions.
  - Add tokens for the few greys and the Anon dot colours that are still literal hex.
- Notes for Nitesh: the API contract to build against is `apps/web/src/api/types.ts` plus the
  schemas in `packages/shared`. Mocks stay in the web app only.

**2026-11-29**
- Done: project rules (`CLAUDE.md`), Claude settings and agents, docs, design B screens.
- Next: wait for the merge into `main`, then start the app.
- Notes for Nitesh: no app code yet. Infrastructure is not decided (Ansh will choose).
  We work in **one repo** (`evilwithin3812/temp`), no fork. Set `DEV_NAME=nitesh` in your
  Claude cloud environment.

## Nitesh (`nitesh`)

**2026-11-29 (Sports)**
- Done: Sports joins by request, no group chat.
  - "I'm in" files a join request and opens a DM with the organizer. The organizer accepts
    (Need −1; the last spot makes it Full, sorted last) or declines; the player can withdraw or
    ask again. Full games can still be messaged ("Message").
  - Backend `apps/api`: `sports` module (match + join-request state machines, locked accept so
    two accepts can't overfill), migration `002_sports.sql`. DMs are generalised: one-to-one about
    a listing or a match (`chat` owns `DmDirectory`; market and sports decide when one may open).
  - Sports DMs and cards show the display name only, never the enrollment number (privacy tests).
  - Web: request banner in the DM, match strip, Plans lists rides + my matches (organizer or
    accepted). Match group-chat plans removed from the mock.
- Notes for Ansh: `Match` lost `members`/`joinedByMe` (now `playersIn`, `organizer`, `isMine`,
  `myRequest`, `conversationId`); `Conversation.listing` became `subject` (listing | match);
  `sports.join` is replaced by `requestToJoin`, `messageOrganizer`, `decideRequest`,
  `withdrawRequest`, `mine`. Re-run `migrate` and `seed:dev` on local databases.

**2026-11-29 (Buy & Sell)**
- Done: Explore filters are dropdowns (`ui/FilterMenu`) as in design B; heart save on listings.
- Done: Buy & Sell end to end.
  - Shared: `listing.soldAt`, `isListingVisible()` (sold shows 3 days, then hidden), DM schemas.
  - Backend `apps/api` (Express 5 + Postgres): `accounts`, `market` (listing state machine,
    mark sold), `chat` (one-to-one DMs per listing and buyer, unread cursors). Dev-only
    `X-Dev-User` auth (`AUTH_MODE=dev`). 51 tests incl. privacy (no email or account id leaves).
  - Web: Mark as sold (confirm sheet), Message seller → DM screen `/messages/:id`, Plans |
    Messages tab, nav badge includes DM unread, "Testing as" picker on You when `VITE_API_URL` is set.
    Mock implements the same rules, so previews still work.
- In progress: first run against the local Postgres (needs `apps/api/.env`, then `migrate` + `seed:dev`).
  The Postgres repositories haven't run against a real database yet.
- Notes for Ansh: `CircleApi` gained `market.markSold`, `market.messageSeller` and `messages.*`
  (see `docs/TECH.md` → Buy & Sell API). Chats now come in two kinds: plan group chats and
  Buy & Sell DMs. Backend commands are in `apps/api/README.md`.

**2026-11-29**
- Done: sign-in is now **Continue with Microsoft only**, Bennett directory and `@bennett.edu.in`
  accounts only. Email-code fallback removed from `PRODUCT.md` and `TECH.md`.
- Done: backend framework switched from Fastify to **Express 5** (we know Express); conventions
  added to `TECH.md` → Code structure.
- Next: start the app skeleton (frontend on mock data).
- Notes for Ansh: the sign-in mockup (`design/screens/PSignIn.dc.html`) and the design canvas
  still show "Email me a code instead"; those screens are outdated.
