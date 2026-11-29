# Status

Each developer's Claude updates **only its own section** at the end of a session. Newest entry first.

## Ansh (`ansh`)

**2026-11-29 (preview + sign-in)**
- Done: frontend moved from Ansh's copy into this repo; merged to `main` by Nitesh
  (https://github.com/EvilWithin3812/temp/pull/5).
- Done: **live preview** at https://circle.theanshsonkar.workers.dev (Cloudflare Worker on Ansh's
  account, built from Ansh's copy `theanshsonkar/temp`, branch `ansh`). How it's set up and how to refresh it: `CLAUDE.md` §6.
- Done: email-code sign-in removed from the UI, the `CircleApi` contract and the mock. Continue with
  Microsoft is the only way in. 132 tests.
- Next: shared GitHub organization so the preview builds from this repo; settle the contract
  questions below; then the backend (`auth`, `feed` first).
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

**2026-11-29**
- Done: sign-in is now **Continue with Microsoft only**, Bennett directory and `@bennett.edu.in`
  accounts only. Email-code fallback removed from `PRODUCT.md` and `TECH.md`.
- Done: backend framework switched from Fastify to **Express 5** (we know Express); conventions
  added to `TECH.md` → Code structure.
- Next: start the app skeleton (frontend on mock data).
- Notes for Ansh: the sign-in mockup (`design/screens/PSignIn.dc.html`) and the design canvas
  still show "Email me a code instead"; those screens are outdated.
