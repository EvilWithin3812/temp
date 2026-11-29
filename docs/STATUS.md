# Status

Each developer's Claude updates **only its own section** at the end of a session. Newest entry first.

## Ansh (`ansh`)

**2026-11-29 (frontend)**
- Done: frontend on mock data, every screen clickable.
  - Workspaces `apps/web` (Vite + React + TS) and `packages/shared` (Zod schemas). CI runs lint,
    typecheck, tests and build.
  - Design B primitives, `CircleApi` contract + in-browser mock, floating nav + Create menu.
  - Screens: Sign in, Feed, Thread, Compose, Explore (4 sections), Ride detail, the 4 create
    sheets, Plans, plan chat, You. 138 tests, including privacy checks (no email in content,
    anon labels per thread, Buy & Sell always shows the enrollment number).
- Next: connect the Cloudflare Pages preview (build `npm run build`, output `apps/web/dist`,
  `VITE_USE_MOCKS=true`); then start the backend (`auth`, `feed` first).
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

_No entries yet._
