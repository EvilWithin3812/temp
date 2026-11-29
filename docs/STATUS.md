# Status

Each developer's Claude updates **only its own section** at the end of a session. Newest entry first.

## Ansh (`ansh`)

**2026-11-29 (auth backend)**
- Done: auth backend (`apps/api`) and the web app wired to it. 60 API tests, 150 web tests, 6 shared.
- Decided: anyone with a Bennett account can join (students, staff, faculty). Staff have no
  enrollment, course or year and always post anonymously. Sessions are a fixed 30 days.
- Decided: we store `oid`, name, enrollment, programme code, batch year and a masked email. Never the
  raw email, `tid`, `sub` or any Microsoft token. See `docs/TECH.md` → Auth.
- Next: Ansh creates the client secret and tries real sign-in on localhost; then the feed backend.
- Open questions (still open): the contract questions from the frontend entry below (ride
  `seatsTotal`, `isOrganizer`/`isMine`, ride close/cancel endpoints, grey tokens).
- Notes for Nitesh: Ansh owns `auth` and `accounts`. `Me` now has `kind` and nullable
  enrollment/course/year. Don't build auth endpoints.
- Done later the same day: real Microsoft sign-in tested end to end on localhost with Ansh's
  Bennett account. First name only (no "Kabir M." choice). Security review: no critical or high
  issues; 8 low ones fixed (suspension ends sessions, `requireActiveAccount`, atomic rate limit,
  state check on `?error=`, column-level grants, `no-store`, malformed cookies, atomic sign-out-all).
- Before launch (from the security review):
  - Rate limits are per IP: campus Wi-Fi shares a few IPs, so redesign them and set `trust proxy`.
  - Host web and API under one domain; `__Host-` cookie prefix.
  - Passwords and SSL for the DB roles, auth and TLS for Redis.
  - Clean up `unverified` accounts that never confirm.
  - Verify the Microsoft publisher, or register the app in Bennett's directory.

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

**2026-11-29**
- Done: sign-in is now **Continue with Microsoft only**, Bennett directory and `@bennett.edu.in`
  accounts only. Email-code fallback removed from `PRODUCT.md` and `TECH.md`.
- Done: backend framework switched from Fastify to **Express 5** (we know Express); conventions
  added to `TECH.md` → Code structure.
- Next: start the app skeleton (frontend on mock data).
- Notes for Ansh: the sign-in mockup (`design/screens/PSignIn.dc.html`) and the design canvas
  still show "Email me a code instead"; those screens are outdated.
