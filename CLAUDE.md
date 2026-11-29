# Bennett Circle

A mobile-first social app for **verified Bennett University students only**: campus feed
(posts and polls, anonymous by default), Explore (Rides, Buy & Sell, Sports, Lost & Found),
Plans with group chats, and private profiles.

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

## 6. Previews (see the UI before merging)

Every push to a branch automatically publishes the frontend to a fixed link. Both developers
check each other's link before anything is merged to `main`.

| Branch | Preview link |
|---|---|
| `ansh` | **https://circle.theanshsonkar.workers.dev** (live) |
| `nitesh` | *(not connected yet)* |
| `main` | *(not connected yet)* |

**How the `ansh` link works today (temporary):**
- It's a Cloudflare **Worker** (static assets) on Ansh's Cloudflare account, connected to Ansh's
  copy `theanshsonkar/temp`, production branch `ansh`. Ansh's Cloudflare can't see
  `EvilWithin3812/temp` because only the repo owner can grant the Cloudflare GitHub app.
- Build command: `npm run build` · build variables: `VITE_USE_MOCKS=true`, `NODE_VERSION=22.12.0`.
- Deploy command (set in the Cloudflare dashboard, not in the repo): removes `apps/web/dist/_redirects`
  (Workers reject it), writes a `wrangler.jsonc` with `assets.not_found_handling =
  "single-page-application"`, then runs `npx wrangler deploy`.
- **To update it** after pushing to `ansh` here: `theanshsonkar/temp` is a separate copy, not a
  GitHub fork, so there's no Sync button. A Claude session with that repo attached pushes the
  latest `ansh` into it, and Cloudflare rebuilds on its own in about a minute.
- Lasting fix: move the repo into a GitHub organization both owners control, then connect that
  repo directly so every push updates the link.

- **Push small and often** (working, tested steps), so the preview stays current.
- **Never push a broken build.** Run the production build locally before pushing; a failed
  build means the preview doesn't update.
- **Until the backend is hosted,** the frontend runs on **mock data** (an in-browser mock API,
  switched on by `VITE_USE_MOCKS=true`), so every screen is clickable in the preview. Mocks live
  in the web app only, never in backend code.
- When you finish a visible change, tell the developer which preview link and screen to check.
- Never open tunnels or expose ports from a Claude session. Previews come only from pushes.

## 7. Commands

npm workspaces: `apps/web` (frontend) and `packages/shared` (Zod schemas and types). Run from the repo root:

```bash
npm install          # install everything
npm run dev          # web app on http://localhost:5173 (mock API unless VITE_API_URL is set)
npm test             # Vitest, all workspaces
npm run lint         # ESLint
npm run typecheck    # tsc, all workspaces
npm run build        # production build → apps/web/dist
npm run check        # all of the above; run before every push
```

Preview hosting (Cloudflare Pages, set up by Ansh): build command `npm run build`, output
`apps/web/dist`, env `VITE_USE_MOCKS=true`. `public/_redirects` handles client-side routes.
CI (`.github/workflows/ci.yml`) runs lint, typecheck, tests and the build on every push. It never deploys.

The cloud environment installs Postgres 16 and Redis at startup. Node 22 is available.
