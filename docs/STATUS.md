# Status

Each developer's Claude updates **only its own section** at the end of a session. Newest entry first.

## Ansh (`ansh`)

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
