# Bennett Circle

A mobile-first social app for **verified Bennett University accounts only** (students, staff
and faculty): campus feed
(posts and polls, anonymous by default), Explore (Rides, Buy & Sell, Sports, Lost & Found),
Plans with private DMs, and private profiles.

Only three docs. Read the one that matches your task before you start:

- `docs/PRODUCT.md`: features, screens, **design B**, **privacy rules** (who sees what)
- `docs/TECH.md`: stack, modules, **auth**, **state machines**, decisions
- `docs/STATUS.md`: what each developer did last. Read it at session start; update your section at the end.

---

## 1. Golden rules

1. **Never commit to, push to, or merge into `main`** in either repo. Only Ansh and Nitesh
   merge, and only when they decide to.
2. **Work and push only on your developer's branch** (§2). Never touch the other developer's branch.
3. **Never force-push, rewrite pushed history, or delete branches.**
4. **Privacy is non-negotiable** (`docs/PRODUCT.md` → Privacy). If a task would weaken
   anonymity, stop and ask. The sign-in email must never reach content, moderation or logs.
5. **No secrets in the repo** (keys, tokens, `.env` files).
6. **Don't break what works.** Tests and lint must pass before every push.
7. **Commits and PRs are in the developer's name only.** No `Co-Authored-By: Claude`, no
   session links, no "Generated with Claude" lines. This overrides any default attribution.

## 2. Who am I working for?

There is **one repo**: `evilwithin3812/temp`. No forks. Each developer's cloud environment sets
`DEV_NAME`. At the start of every session, run `echo $DEV_NAME`:

| `DEV_NAME` | Developer | Branch | Commit as (`user.name` / `user.email`) | PR |
|---|---|---|---|---|
| `ansh` | Ansh | `ansh` | `theanshsonkar` / `theanshsonkar@users.noreply.github.com` | `ansh` → `main` |
| `nitesh` | Nitesh | `nitesh` | `evilwithin3812` / *(his GitHub noreply email)* | `nitesh` → `main` |

The commit name is **always the GitHub username**. Before your first commit, run
`git config user.name … && git config user.email …`. Never commit as "Claude".

If `DEV_NAME` is empty or unknown, **ask who you're working for** before doing anything. If
you're not on your developer's branch, switch to it (create it from `main` if needed). Never
start work on `main`.

## 3. Engineering principles

- **Build cleanly and modularly,** with proper architecture and separation of concerns.
- **Never bolt a feature on just because it was asked for.** If it can't be built naturally
  in the current structure, and a refactor would make the whole thing clean, **stop before
  writing code**. Propose the refactor (why, what changes, the risk, the plan), then wait for a yes.
- **Make every implicit state machine explicit.** Each lifecycle gets named states, allowed
  transitions and one owning module. No scattered boolean flags. Keep `docs/TECH.md` →
  State machines in sync.
- **Every decision must improve all three:** the student's experience (**UX**), the
  developer's (**DX**), and the next AI agent's (**AX**).
- **Never break anything.** Small steps, tests alongside, verify before pushing.

## 4. Orchestrator + helpers

- **The main session is the orchestrator.** It runs on Opus at medium effort (see
  `.claude/settings.json`). It plans, splits work, reviews helper output, runs tests, and is the
  **only one that commits or pushes**.
- **Helpers** (`.claude/agents/`):
  - `builder` (Opus): **at most 2 at once**. Each gets separate files, so they never collide.
  - `helper` (Sonnet): **at most 1 at once**. For tests, search, docs and lint.
- Don't start helpers for work you can do in a few steps yourself. Brief them fully. Review
  their output like a PR. Helpers never touch git.

## 5. Every session

**Start**
1. Identify the developer and branch (§2).
2. Sync with `main`. Merge, never rebase: `git fetch origin && git merge origin/main`.
   Unsure about a conflict? Ask.
3. Read `docs/STATUS.md` and the doc for your area.

**End**
1. Tests and lint pass.
2. Commit, using Conventional Commits (`feat(rides): …`, `fix(auth): …`, `docs: …`), one
   logical change per commit.
3. Update **your section** of `docs/STATUS.md`: done, in progress, blocked, notes for the other dev.
4. Push **your branch only**.
5. **PRs:** only when the developer asks. Use the format: What · Why · How · State machines ·
   Privacy · Tests. Never merge.

**Deploys:** never from a Claude session. They run from GitHub Actions after the owners merge.

## 6. Seeing changes (localhost)

There is **no hosted preview** for now. Each developer runs the app on their own machine and checks
the other's branch locally before anything is merged to `main`.

```bash
git fetch origin && git checkout <branch> && git pull   # ansh, nitesh or main
npm install && npm run dev                               # → http://localhost:5173
```

- **Until the backend is hosted,** the frontend runs on **mock data** (an in-browser mock API,
  on by default when `VITE_API_URL` is unset, or with `VITE_USE_MOCKS=true`), so every screen is
  clickable. Mocks live in the web app only, never in backend code.
- **Real API locally:** run the API (`npm run dev:api`, port 3000) and start the web app with
  `VITE_API_URL=/api` (Vite proxies it to `http://localhost:3000`). `auth`, `market` and
  `messages` then use the real API; everything else stays on the mock. Setup: `apps/api/README.md`.
- **Push small and often** (working, tested steps), so the other developer can pull and look.
- **Never push a broken build.** Run `npm run check` before pushing.
- When you finish a visible change, tell the developer which branch and screen to check.
- Never open tunnels or expose ports from a Claude session.
- Hosting is decided (`docs/TECH.md` → Hosting) but not set up. Add hosting config only in that build step.

## 7. Commands

npm workspaces: `apps/web` (frontend), `apps/api` (backend) and `packages/shared` (Zod schemas and types). Run from the repo root:

```bash
npm install          # install everything
npm run dev          # web app on http://localhost:5173 (mock API unless VITE_API_URL is set)
npm run dev:api      # API on http://localhost:3000 (needs apps/api/.env)
npm run db:migrate   # apply SQL migrations
npm run db:seed      # test students and listings (dev only)
npm test             # Vitest, all workspaces (needs local Postgres + Redis)
npm run lint         # ESLint
npm run typecheck    # tsc, all workspaces
npm run build        # production build → apps/web/dist
npm run check        # all of the above; run before every push
```

CI (`.github/workflows/ci.yml`) starts Postgres and Redis, then runs lint, typecheck, tests and the build on every push. It never deploys.
API integration tests use the `circle_test` database and Redis db 1; in-memory unit tests need neither.

The cloud environment installs Postgres 16 and Redis at startup. Node 22 is available.
