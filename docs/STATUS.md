# Status

Each developer's Claude updates **only its own section** at the end of a session. Newest entry first.

## Ansh (`ansh`)

**2026-12-11 (admin page: AWS cost read once a day; committed locally, not pushed)**
- CloudTrail showed the API calling Cost Explorer ~70 times a day on Dec 7–8 ($0.01 a call, ~$1.40 a day): every new Lambda instance read the cost for itself, often two at once. Only `/admin` triggers it (admins only).
- Now one shared reading in `stats.aws_cost` (migration `023`), refreshed at most once per 24 h under an advisory lock. Expected: ~3 calls a day in total.
- **Notes for Nitesh:** new migration `023_aws_cost.sql` runs on deploy; nothing to do by hand.

**2026-12-06 (admin page fixes from a fresh review; committed locally, not pushed)**
- The `admin.view` log line no longer carries the admin's enrollment number (half of the sign-in email); `enrollment` added to the log redact list.
- Admin visits are de-duplicated in Postgres (advisory lock + `NOT EXISTS`), not in each Lambda's memory, so one sitting is one row.
- A failed AWS / Cost Explorer read is kept 1 minute, not 5 minutes / 24 h.
- System tab status comes from the server (`normal | errors | down`); "Site down" now means the database doesn't answer, not "more than 1% errors".
- **Still open (Ansh to decide):** the People tab shows and searches each account's enrollment number; PRODUCT.md says it is private outside Buy & Sell. Either allow it for admins in the docs or drop it from the People tab. Smaller ones: "Today" active users compares part of today with all of yesterday; cold starts always "—"; mock vs real API differences; no Postgres tests for the people / stats repositories.
- **AWS:** `/circle/prod/api/ORIGIN_VERIFY_SECRET` is a plain SSM `String`; make it a `SecureString` and rotate it.

**2026-12-06 (the repo moved to circle-college/Cirxle; the site moves to cirxle.in)**

- Repo moved to the `circle-college` org and renamed `Cirxle`; both of us are owners. The deploy role now trusts `circle-college@363984525/Cirxle@1476559458` (`infra/bin/circle.ts`; `CircleSetup` redeployed by hand by Ansh). CLAUDE.md, infra README and TECH decision 8 use the new name.
- Domain `cirxle.in` (decision 46): DNS in Route 53 (`Z03934001MFODMBR25BT6`, nameservers set in GoDaddy by Nitesh), certificate in ACM us-east-1, Microsoft redirect URI added. CloudFront answers on `cirxle.in` and `www`; other hosts redirect to `https://cirxle.in`; `PUBLIC_ORIGIN` and the health check use it.
- After the deploy: check sign-in, posting and a shared link preview on `cirxle.in`; remove the old `cloudfront.net` redirect URI in Azure after a few days.
- Link preview for `cirxle.in` itself: `apps/web/public/og-home.png` (1200 × 630, light: "cirxle.", "Where campus actually talks.", blue tick "Only verified Bennett accounts · cirxle.in") and `og:` / `twitter:` tags in `apps/web/index.html`. Drawn once with the share-card renderer (satori + resvg), like `og-card.png`. Bump `?v=` in the tag when the image changes.
- **Notes for Nitesh:** run `git remote set-url origin https://github.com/circle-college/Cirxle.git`. Everyone signs in again once after the switch. Renew `cirxle.in` at GoDaddy; don't add DNS records there (Route 53 holds them).

**2026-12-05 (fixes from a fresh review of the unpushed commits; committed locally, not pushed)**

Four fresh reviewers checked the 13 unpushed commits (list in `.claude/review-unpushed.md`). Fixed the 8 bugs in its group A:
- A new seat / join request brings a chat back for a host who had deleted it (`DmDirectory.openFor({ awaitsOwner })`), so a request is never hidden.
- Ride and game link previews no longer show the meeting point or venue (public).
- Share cards draw ₹ and accented letters (Inter + "Inter Ext" latin-ext; infra copies two more font files).
- CloudFront caches `/p/*` and `/s/*` by path plus `?v=`, so an updated card shows at once.
- Chat clean-up: a DM erase is one transaction; the DM and group-chat steps run independently.
- A sign-out no longer saves the page as the "return to" path (only a visitor who arrived signed out does).
- Deleting a chat no longer moves the read cursor (Undo restores the unread count) and marks its bell item read (new `NotificationSender.conversationSeen`).
- The Plans tab count only counts group chats whose ride / game is still a Plans row.

**Notes for Nitesh:** touches chat (`directory.ts`, hide, erase), rides and sports (`openDm` on a new request, `linkPreview`) and notifications (`conversationSeen`). Groups B–G of the review are still open.

**2026-12-05 (chats erase themselves; chat clean-up phase 2 of 2; committed locally, not pushed)**
- Done: an hourly clean-up erases chats (DMs, group chats, their bell items) 24 h after a ride / game
  and 3 days after a sold listing / resolved or expired Lost & Found item. Runs in the API Lambda on an
  EventBridge schedule (needs a deploy); locally `npm run chats:cleanup`. Migration `022`. Decision 45.
- Notes for Nitesh: rides and sports services gained `chatsDueAmong`, `groupChatsDue`,
  `eraseGroupChats`; market and lostfound `chatsDueAmong`; the repos `endedAmong` / `eraseChats`.
  `updateRideStatus` / `updateMatchStatus` take an optional `at` (stamps `cancelled_at`). Group chats
  now list for 24 h after the ride / game (was 7 days). The content role may now delete chat tables.

**2026-12-05 (delete a chat for me; chat clean-up phase 1 of 2; committed locally, not pushed)**
- Done: swipe a chat in Messages → Delete → confirm → Undo toast. Only for me (`dm_hidden`,
  migration `021`); comes back if the other person writes. Not for waiting requests. Decision 44.
  Toasts can now carry a button (`toast(message, { label, onClick })`).
- Next: phase 2, chats erased 24 h after rides / games and 3 days after listings / Lost & Found
  (`.claude/plan-chat-cleanup.md`). Tell Nitesh: touches chat, rides, sports, market, lostfound.

**2026-12-04 (sharing phase 4: rides, games, listings, Lost & Found; committed locally, not pushed)**
- Done: Share on ride and game pages, listing cards and Lost & Found pages. Links `/s/<kind>/<id>`,
  previews from each module's `linkPreview` (never a person; Lost & Found never shows its photo or
  check question). One page renderer for all shared links (`http/sharePage.ts`). CloudFront `/s/*`
  (needs a deploy). Decision 43.
- Notes for Nitesh: rides, sports, market and lostfound services each gained `linkPreview(id)`; the
  ride/game/item pages and listing cards have a Share button. `campusWhen` moved to `campusTime.ts`.

**2026-12-04 (sharing phases 2 and 3: share message, post cards; committed locally, not pushed)**
- Done: sharing sends `On Cirxle: "…"` with the link (decision 41); a text post's preview is a drawn
  card of the post (decision 42, `/p/<id>/card.png`, satori + resvg-wasm, files copied into the API
  bundle by infra). Check a real WhatsApp preview after the next deploy.
- Next: sharing phase 4 (rides, games, listings, Lost & Found); tell Nitesh first.

**2026-12-04 (sharing phase 1: shared links open after sign-in; text fixes; committed locally, not pushed)**
- Done: a shared post link opened while signed out now lands on that post after sign-in (decision 40).
  Also fixed outdated text across the app (You page, group chat back to Plans, "game", "Ask for a seat").
- Next: sharing phases 2–4 (`.claude/plan-sharing.md`): share message, real post card image, sharing
  rides / games / listings / Lost & Found (tell Nitesh before phase 4).

**2026-12-04 (first name instead of enrollment on posts; Cirxle name in the UI; committed locally, not pushed)**
- Done: signed posts, replies and Lost & Found show first name ✓ + course and year (each only if
  the author shows it on You → "Shown with your name"). Buy & Sell keeps the enrollment number.
  Decision 39. The app's visible name is now Cirxle (code, docs and repo still say Circle).
- Notes for Nitesh: `PublicAuthor` lost `kind: 'enrollment'`; it is `kind: 'named'` with `name`,
  `course?`, `year?`. Build it with accounts' `namedAuthor(profile)`. Lost & Found DMs no longer send
  the poster's enrollment.

**2026-12-04 (one bell item per chat, group chats ring the bell; notifications phase 2 of 3; committed locally, not pushed)**
- Done: DM and group chat messages collapse into one unread bell item per chat ("3 new messages"),
  group chat messages ring the other members, a host / organizer hand-over rings the members.
  Migration `020` (run `npm run db:migrate`). Decision 37.
- Notes for Nitesh: this touches your code. `rides/groupChat.ts` and `sports/groupChat.ts` now take
  `notifications` and call `groupMessage` after a message commits; `hostLeaves` / `organizerLeaves`
  call `notifications.newHost` after a hand-over. Three new kinds: `group_message` (Messages switch),
  `ride_new_host`, `match_new_host` (Rides & sports switch).
- Next: phase 3, phone push.

**2026-12-04 (live bell, notifications phase 1 of 3; committed locally, not pushed)**
- Done: the bell, DM list and group chat lists refresh every 30 s while open and on return (decision 36).
- Next: phase 2 (one bell item per chat, group chats ring the bell; touches Nitesh's group chat code,
  tell him first), phase 3 (phone push). Plan: `.claude/plan-notifications.md`.

**2026-12-04 (Plans holds group chats, Messages holds people; committed locally, not pushed)**
- Done: merged `main` (PR #14) into `ansh`. Plans rows open the ride or game page and have a chat
  button for its group chat (unread count). Messages is one-to-one DMs only: Requests on top, then
  Chats. Plans | Messages shows each tab's unread. Decision 35. Front end only, no API change.
- Notes for Nitesh: your group chat and DM screens are unchanged; only where they're listed moved.
  `rideChat/view.ts` and `matchChat/view.ts` `chatPreview` are now unused outside their tests.

**2026-12-03 (notifications, profile pages, nav pill; built, not pushed)**
- Done: the bell has 13 kinds (TECH.md decision 30, migration `016`): replies, every upvote, poll
  ended, DM messages, ride and game requests/answers, Lost & Found claims. Never says who, never for
  your own action, deleted after 7 days. Six switches on You (`/api/me/notification-settings`).
  "Plan members see" now saves (`PUT /api/me/visibility`). Your posts and Saved open as full pages
  (`/you/posts`, `/you/saved`). Live mode uses no mock at all. Start page: "Every student is
  verified"; no student-facing text mentions staff or faculty (a test blocks it). Nav pill
  (decision 31): labels, shrinks on scroll, capsule highlight, no Safari bottom band.
- Left as is: a faint line under the pill in iOS 26 Safari (Safari's own toolbar edge, probably
  triggered by the fixed pill; parked).
- Notes for Nitesh: run `npm run db:migrate` (016). To notify someone from your module, call
  `notifications.conversationEvent(...)` after the action commits (see chat and rides); add a
  kind to `NOTIFICATION_KINDS` and one group in `NOTIFICATION_GROUPS` (a test checks).

**2026-12-03 (private admin page and metrics; built, not pushed)**
- Done: `/admin` for Ansh and Nitesh (TECH.md decision 29): Overview, People, Activity, System tabs,
  mobile-first. Activity counters (`stats.counts`, migration `015`, history backfilled), active-user
  marks, `/api/admin/*` (exact 404 for non-admins), AWS numbers, alarms, 5-minute health check, 09:00
  daily summary email. Privacy: never who did what (tests grep the code for author links).
- Before it works live: set `ADMIN_ACCOUNT_IDS` in SSM, subscribe both emails to `circle-alerts`,
  create the Circle budget (one-time, needs Ansh's OK), then push and merge.
- Notes for Nitesh: run `npm install && npm run db:migrate` (015). When you add a feature, add its
  metric to `STAT_METRICS` and call `stats.count(...)` (TECH.md → Admin page and metrics).

**2026-12-02 (photos, videos, sharing)**
- Done: shared `media` module (migrations `012`, `014`): photos for feed posts and Buy & Sell
  (phone shrinks, server strips metadata, S3 + CloudFront `/media/*`, 15/day), videos for feed
  posts (phone makes a 720p MP4 with mediabunny, server refuses location atoms/XMP and reads the
  length, 3/day, never autoplays), never-posted uploads swept after 24 h, deleting a post deletes
  its files. No profile photos: initials circle (decision 27, migration `013`). Sharing: Share
  button + `/p/<id>` link previews (decision 28; never the author). You screen: the email line
  no longer shows a masked email. Tested end to end locally (real API).
- Notes for Nitesh: run `npm install && npm run db:migrate` (012–014). Buy & Sell listings now
  take `photoIds` and return `photoUrls`; the Sell sheet uses the shared photo picker. Lost & Found
  photos still live in Postgres (moving them to `media` is a follow-up). Videos need a recent
  Chrome/Safari to convert on the phone; others get a friendly message.
- Not yet: Lost & Found photos to S3; the video fallback Lambda for phones that can't convert;
  sharing rides, listings and games. (`me.updateVisibility` backend: done 2026-12-03.)

**2026-12-02 (one-time AWS + Supabase setup; Redis removed)**
- Done in AWS (ap-south-1): CDK bootstrap, `CircleSetup` (role `circle-github-deploy`, no new
  budget: the account's existing one covers it), SSM `ORIGIN_VERIFY_SECRET`; repo variable
  `AWS_DEPLOY_ROLE_ARN` set. Nothing deployed yet.
- Done in Supabase: project `circle` (Mumbai, free, Data API off). `infra/scripts/setup-supabase.sh`
  created `circle_identity` / `circle_content` with random passwords and saved the three DB URLs
  in SSM; both roles sign in.
- Decided (TECH.md decision 25): **no Redis.** Sessions, sign-in flows and rate limits live in
  `identity.sessions`, `identity.sign_in_flows`, `identity.rate_limits` (migration `010`,
  `circle_identity` only). Rate-limit keys hold SHA-256 of the IP or account id. Expired rows are
  swept on each sign-in. `ioredis` and `REDIS_URL` are gone; CI no longer starts Redis.
- Done: Microsoft client ID and secret are in SSM, so every value the live site needs is there.
- Design pass, screen by screen (Ansh's calls): sign-in says "Currently for Bennett accounts
  only." and has no prototype label; Hot | New and Top | Newest are compact (`Segmented compact`);
  Save is a bookmark on each post (••• only on your own, for Delete); smaller reply cards.
- Decided (TECH.md decision 26): anonymous repliers are always just "Anonymous", no Anon N.
  Migration `011` drops `content.thread_labels`; `anon_label` is gone from `PublicAuthor`.
- Pre-deploy check (2026-12-02): `npm run check` and the `VITE_API_URL=/api` build pass; all 11
  migrations dry-run cleanly on Supabase (rolled back); all three DB logins connect. Fixed: the
  deploy role must trust GitHub's immutable OIDC subject
  (`repo:EvilWithin3812@96299811/temp@1476559458:ref:refs/heads/main`), not lowercase `owner/repo`;
  AWS needs `cdk deploy CircleSetup` once to apply it.
- Blocked on Ansh: apply that role fix; the owners merge to `main` (first deploy); then the
  Microsoft redirect URI.
- Notes for Nitesh: `nitesh` has the same content as `main` (PRs were squash-merged), so a
  `git merge origin/main` shows fake conflicts. Take main's side: `git merge origin/main -X theirs`,
  then `npm install && npm run db:migrate` (new 010, 011). Anonymous repliers are always
  "Anonymous" now (no `anon_label`).
- Notes for Nitesh: run `npm install` and `npm run db:migrate`. Redis isn't needed any more
  (`brew services stop redis` is fine). Unit tests use `createMemoryExpiringStores(now)`; the
  Postgres harness has `clock.advance`.

**2026-12-01 (hosting as code, build step 8)**
- Done: AWS hosting written as code; nothing deployed yet. Ansh chose: deploys only from GitHub
  Actions after a merge to `main`; the one-time AWS setup is done by hand, each piece approved.
  - `infra/` (new workspace, AWS CDK): `CircleSetup` (GitHub OIDC deploy role for `main` only,
    6 USD budget alarm) and `CircleApp` (private S3 site, API Lambda Node 22 arm64, CloudFront with
    `/api/*` → Lambda, 14-day logs). Template tests in `infra/test`. Setup steps: `infra/README.md`.
  - API: `runtime.ts` (shared by `server.ts` and the new `lambda.ts`), secrets from SSM at cold
    start, `cloudFrontOnly` (secret header, client IP from CloudFront), config `DB_POOL_MAX`,
    `ORIGIN_VERIFY_SECRET` (required in production, with an https origin); `DATABASE_URL` is optional.
  - `.github/workflows/deploy.yml`: CI checks → migrations → web build → `cdk deploy CircleApp`;
    skipped until the repo variable `AWS_DEPLOY_ROLE_ARN` is set. `ci.yml` is reusable.
  - Web: the "Testing as" dev picker never shows in a production build.
- Blocked on Ansh: Supabase project and Upstash Redis (accounts), the SSM values, the Microsoft
  redirect URI after the first deploy.
- Known gap before launch: profile visibility (`me.updateVisibility`) is still mock-only, so on the
  live site the switches on You don't persist.
- Notes for Nitesh: run `npm install` (new `infra` workspace). Merging to `main` will deploy once
  setup is done.

**2026-12-01 (community feed: posts, replies, polls, bell, admin remove)**
- Done: flairs replace topics. `FLAIRS`/`FlairId`/`flairLabel` in `packages/shared/src/feed.ts`
  (Question, Discussion, Rant, Confession, Meme, Help, Event, Academics, Hostel, Food); `Post.flair`,
  `CreatePostInput.flair`, `FeedQuery.flair`. Web: flair filter sheet (`?flair=`), flair picker in
  Compose, mock seed moved to the new flairs. Mock only.
- Decided: feed step 1 is cut into small slices: 1a flairs · 1b Hot/New + paging · 1c Save, delete
  own post, Saved on You · 1d backend `feed` module + migration 006 · 1e per-account limits.
- Notes for Nitesh: `TOPICS`/`TopicId`/`topicLabel` are gone; use `FLAIRS`/`FlairId`/`flairLabel`.
- Done (1b): Hot | New on Feed (`?sort=new`; Hot is the default) and 20 posts per page with
  "Load more posts" (also loads by itself on scroll). Shared `hotScore()` (Reddit-style, 10× upvotes
  = 12.5 h newer), `FEED_PAGE_SIZE`, `FeedPage { posts, nextCursor }`. `feed.list(query, cursor?)`
  now returns a page. Mock only.
- Done (1c–1e): feed step 1 "Posts" is complete, end to end.
  - Backend `feed` module (`apps/api/src/modules/feed`), migration `006_feed.sql` (`posts`,
    `post_upvotes`, `post_saves` in `content`, author ids only). Hot score stored on the post and
    updated with the upvote in one transaction. Endpoints under `/api/feed` (TECH.md → Community feed).
  - Staff and faculty always anonymous (server). Anonymous authors are never looked up; no email,
    account id or author id in any response (privacy tests).
  - Per-account limits: `accountRateLimit` in `http/rateLimit.ts` (posts 5/h, upvotes 300/h), reusable.
  - Web: ••• is Save / Remove from saved, plus Delete post (with a confirm) on your own posts. Show
    less, Block and Report are gone (and the Blocked row on You). You has a Saved list.
    `CircleApi.feed` has `setUpvote`, `setSaved`, `remove`, `saved`, `mine` (`me.myPosts` is gone).
  - With `VITE_API_URL` set, feed posts use the real API; replies and polls stay on the mock, so a real
    post's thread shows "Couldn't load replies" until step 2.
  - Checked on localhost against the real API: feed, upvote on/off, save, Saved, delete (author only).
- Done (feed steps 2, 3, 6, 7, same day): everything in the feed except photos, videos and hosting.
  - Replies (`threads` module, `007_threads.sql`): reply to the post or any reply, flat under the
    first-level reply with "replying to …"; stable Anon N per thread (assigned under a lock); OP;
    delete own reply (shows "deleted", children stay); reply upvotes; 60 replies/h. "Report reply" is gone.
  - Polls (`polls` module, `008_polls.sql`): 1, 3 or 7 days; one final vote; counts only after voting
    or once closed (`closed` view). A post and its poll are created in one transaction (`db/transaction.ts`).
  - Bell (`notifications` module, `009_notifications.sql`): reply to my post / my reply, my poll ended.
    Never says who replied. "New posts ↑" pill (asks every 30 s, counts posts after the page's `asOf`).
  - Admin remove: `npm run admin:remove -- post <id>` / `-- reply <postId> <replyId>`, runs as
    `circle_content` only so it can't read identity.
  - Privacy fix found in review: on an anonymous post, the author's reply with their name is never
    marked OP (it would unmask the post). `Me.blockedCount` removed.
  - With `VITE_API_URL` set, only `me` (profile switches) still uses the mock.
- Next (needs Ansh): feed steps 4–5 (photos and videos need S3: an AWS account and a bucket, or a
  decision to store them locally until hosting), step 8 hosting (AWS, Supabase, Upstash accounts;
  deploys only from GitHub Actions), the Supabase pooler check, and the contact for harmful posts on You.
- Notes for Nitesh: run `npm run db:migrate && npm run db:seed` (adds 006–009 and feed posts, a poll,
  replies). `accountRateLimit` is there for your modules too (mount after `requireUser`). Notifications
  have a `NotificationSender`-style port if you want to notify (e.g. seat requests) later.

**2026-12-01 (community feed and hosting plan)**
- Done: merged `main` (#10, Nitesh's Sports, Rides and Lost & Found) into `ansh`. Planned the
  community feed and hosting with Ansh, topic by topic; written into `docs/PRODUCT.md` →
  Community feed and `docs/TECH.md` → Community feed, Hosting, State machines, Decisions 19–24.
- Decided: flairs replace topics; Hot/New; up to 5 photos or 1 video or a poll; flat
  Instagram-style replies; Save only (no Report/Block/Show less yet); nobody, admins included,
  can see who posted. Hosting: Lambda + S3 + CloudFront, Supabase free, Upstash free, no Docker.
- Next: build step 1 (posts). First check that Supabase's pooler accepts our two DB roles.
- Notes for Nitesh:
  - Feed migrations take `006` and up.
  - Lost & Found photos should move from Postgres to S3 through the new `media` module (Supabase
    free has 500 MB). Ansh builds `media` in feed step 4.
  - Videos: the phone uploads a 720p copy; the 1 GB limit is only for the fallback upload.
  - Rate limits become per account in `http/rateLimit`; notifications get a module you can send
    through (e.g. seat requests).
  - From the review of #10: a Lost & Found post is created even when its photo upload fails
    (retry duplicates it), and a seat request can stay `requested` on a ride that just filled.
  - Decisions in `TECH.md` are numbered 19+ (yours are 16–18).

**2026-11-29 (merge with Buy & Sell)**
- Done: merged `main` (Nitesh's Buy & Sell API and UI) into `ansh`. There is now one API in
  `apps/api`: Ansh's `auth` and `accounts` plus Nitesh's `market` and `chat`. Everything is under
  `/api` on port 3000; auth endpoints are `/api/auth/...`. Content moved to author ids and the
  `content` schema (migrations are one fresh set: `001_identity.sql`, `002_market_dm.sql`).
- Both devs must reset local DBs once: `dropdb circle && createdb circle && npm run db:migrate &&
  npm run db:seed`.
- Azure needs the new redirect URI `http://localhost:5173/api/auth/microsoft/callback`.
- Decided: staff can't create listings or open Buy & Sell DMs (403, clear message in the web app).
- Notes for Nitesh: accounts no longer store email or `name_style`; names are first name only. Use
  `accounts.getPublicProfile(s)` by author id. The dev header (`AUTH_MODE=dev`,
  `X-Dev-User`) still works for local testing. See `apps/api/README.md`.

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

**2026-12-06 (Shared rides and games: left, full, and Back)**
- Done: a ride whose time has passed reads as left (and a game as started) for anyone not in it:
  no "Ask for a seat" / "I'm in", and the page opens with "This ride has already left." The
  server never marks rides `completed` or games `played`, so the web derives it from the time.
- Done: a full ride or game says so at the top of its page; its shared link preview now says
  "· full" instead of "no longer available" (cancelled, closed, departed or started still are).
- Done: a shared link opened after sign-in is pushed on top of the feed instead of replacing it,
  so Back goes to the feed, not to the sign-in page (which looked like a sign-out). Opened
  straight from a link, the ride, game and Lost & Found pages' Back goes home.
- Notes for Ansh: touches your share code (rides / sports `linkPreview`, `shareLinks.test.ts`) and
  `AppLayout`'s return-to (decision 40 still holds; only push instead of replace). No migration.

**2026-12-06 (Review fixes 16, 21, 24 from the PR #15 hand-over)**
- Done (16): leaving a ride or game, being removed from it, or the host / organizer leaving now
  deletes that person's bell items about its group chat (`NotificationSender.leftGroupChat`), so
  none links to a chat they can no longer open. No migration.
- Done (21): the share message for a ride or game says the time in campus time (IST), whatever
  zone the sharer's phone is in.
- Done (24): deleting a chat and a new message in it are ordered by the database, not by each
  Lambda's clock. Both lock the conversation row; a hide is dated after every stored message, and
  a message stored after a hide is dated after it. No migration.
- Notes for Ansh: 16 touches notifications (new repo method `deleteGroupChatItemsFor`, grant
  already covered by the existing DELETE); 24 touches chat's `hide` and `insertMessage`.

**2026-12-02 (Deleted replies disappear)**
- Done: a deleted reply (by its author or `admin:remove`) is now left out of the thread instead of
  showing a "deleted" placeholder. Replies under it stay in its place (the web already shows a
  reply whose parent is missing as its own item) and still say who they answered. Server
  (`threads` list) and mock alike; `Reply.deleted` stays in the shape but is always false.
- Notes for Ansh: this is your area (threads); it changes the Reply row in docs/TECH.md. No migration.

**2026-12-02 (Game group chats, leaving and hand-over in Sports)**
- Done: Sports works like Rides (decision 34; decision 16 "no group chat" is replaced). Asking to
  join is still a private DM with the organizer. Everyone accepted is in the game's group chat with
  the organizer; members are derived from join requests (never stored). Chat lines for joined /
  left / removed / "is now the organizer". Read-only from 2 h after the start.
  - A player can **leave** (`POST /api/sports/matches/:id/leave`): `accepted → left`, full → recruiting.
  - The organizer can **remove** a player (`POST /api/sports/requests/:id/remove`): `accepted →
    removed` (final), bell `match_removed`.
  - The organizer can **leave**: the player accepted first becomes the organizer (`accepted →
    promoted`), waiting requests are declined (`declinedBecauseHostLeft`) and ask the new organizer
    in a new DM (match DMs are now one per match, player and organizer; DMs with a former organizer
    are read-only). The friends the organizer brought stay counted. Nobody accepted → `cancelled`.
  - New: `GET /api/sports/matches/:id`, `GET /api/sports/chats`, `GET /api/sports/matches/:id/chat`,
    `GET|POST /api/sports/matches/:id/chat/messages`. `Match` gains `members`, `guests`, `inGroupChat`.
  - Migration `019_match_group_chat.sql`; shared `matchChat.ts`; admin counters `match.left`, `match.removed`.
  - Web: game page `/games/:id` (Explore cards open it), game chat `/games/:id/chat`, Leave / Remove
    confirm sheets, game chats in Plans → Messages. The ride and game chats now share
    `features/groupChat/` (chat screen body and confirm sheet). Mock follows the same rules.
- Open: no "Edit" on a game (left out on purpose); posting a game still returns to Explore (not the
  new game page); group messages don't ring the bell; "Open group chat" uses the standard (blue) primary
  button, same as the ride page.
- Notes for Ansh: run `npm run db:migrate` after pulling (019). `MatchSubjects` (chat port) gained
  `organizerAuthorId` and `canReply`. The sports join-request machine now has the ride states.

**2026-12-02 (Ride group chats)**
- Done: rides have a group chat again (decision 33 replaces 17). Asking for a seat is still a
  private DM with the host. Everyone the host accepts is in the ride's group chat with the host;
  members are derived from seat requests (never stored), so leaving or being removed takes you out
  at once. Chat lines for joined / left / removed / "is now the host".
  - Host can **remove** a rider (`POST /api/rides/requests/:id/remove`): seat frees up (full → open),
    seat request `accepted → removed` (final: they can't ask again), bell `ride_removed`.
  - Host can **leave** (`POST /api/rides/:id/leave`): the rider accepted first becomes host
    (`accepted → promoted`, full → open); waiting requests are declined (`declinedBecauseHostLeft`)
    and ask the new host in a new DM (ride DMs are now one per ride, rider and host, so the new host
    never sees the old host's private messages; DMs with a former host are read-only). Nobody left →
    the ride is `cancelled` (hidden, not deleted).
  - Group chat endpoints: `GET /api/rides/chats`, `GET /api/rides/:id/chat`,
    `GET|POST /api/rides/:id/chat/messages`. Read-only from 2 h after departure.
  - Migration `018_ride_group_chat.sql`; shared `rideChat.ts`; `Ride.inGroupChat`, members get
    `isMe` and (host only) `requestId`; `myJoinRequest` gains `removed`.
  - Web: `/rides/:id/chat` screen with a Members sheet (host: Remove), ride detail Remove / Leave
    with confirm sheets ("Aarav becomes the host" or "will be cancelled"), group chats in Plans →
    Messages with unread badges, Plans opens a ride's group chat. Mock follows the same rules.
- Open: group messages don't ring the bell yet (unread badges only); no stats metric for them.
  New members see the chat's earlier messages. When the host removes someone, the "removed" line
  counts as 1 unread for the host.
- Notes for Ansh: this reverses decision 17 (no group chats) on Nitesh's call; check you agree.
  Run `npm run db:migrate` after pulling. `JoinRequestStatus` gained `removed` and `promoted`
  (sports never uses them; its machine has empty entries), and `DmDirectory.findFor` now takes
  the DM's owner too.

**2026-12-02 (Lost & Found photos in S3)**
- Done: Lost & Found photos go through the shared `media` module like feed posts and Buy & Sell
  (TECH.md decision 32, migration `017`): purpose `lost`, one photo per item, `content.lost_photos`,
  served at `/media/<id>.jpg`. The item and its photo are created in one transaction, which fixes the
  review bug where a failed photo upload left the post created and a retry duplicated it. The old
  `PUT`/`GET /api/lost/items/:id/photo` routes are gone. Web: the Lost sheet uses the shared photo
  picker (`usePhotoUploads('lost', 1)`); `LostItem.hasPhoto` → `photoUrls`, the DM subject's
  `hasPhoto` → `photoUrl`.
- Before it's complete live: after the merge deploys, run `npm run lost:move-photos` once against
  production (content role, S3). It copies old photos from `content.lost_item_photos` into media,
  is safe to re-run, and prints only counts. Then a later migration drops the old table.
- Note: like every other photo, Lost & Found photo URLs now load without sign-in (unguessable ids,
  decision 22's trade-off). Before, they were served to signed-in users only.
- Notes for Ansh: run `npm install && npm run db:migrate` (017). `MediaService.importPhoto` is new
  (used by the move script). `MEDIA_PURPOSES` now includes `lost` (photos only, no video).
- Next: the ride seat request that can stay `requested` on a ride that just filled (from the #10
  review), then the design pass on the screens Ansh listed.

**2026-12-01 (Lost & Found)**
- Done: Lost & Found on the real API. Post lost or found with a typed place (the place chips are
  gone), when, one photo, a check question (found items) and anonymous on by default (staff always
  anonymous, no switch). Tapping a post opens `/lost/:id`; **This is mine** / **I found it** opens a
  private DM with the poster (the check answer is its first message). The poster closes it
  (**Returned to owner** / **Got it back**): shown 3 days, then hidden; open posts expire after 30 days.
  - Backend: `lostfound` module, migration `005_lost_found.sql`, Lost & Found DMs in `chat`
    (`LostItemSubjects` port; `DmDirectory.openFor` takes an optional first message).
  - Privacy: an anonymous poster shows as "Anonymous" in the DM too (never looked up); a named one
    as first name + enrollment; the poster sees the replier's first name. Photos are re-encoded in the
    browser and the API strips EXIF/GPS/comments again. Tests cover both.
- Decided: photos live in Postgres (`bytea`, max 600 kB) until hosting picks object storage.
- Notes for Ansh: run `npm run db:migrate && npm run db:seed`. `LostItem` changed (`hasPhoto`,
  `createdAt`, `resolvedAt`, `conversationId`; `imageLabel`/`replyCount` gone; status
  `open | resolved | expired`). `Conversation.role` adds `replier`/`poster`; `DmParticipant` can be
  `{ name: 'Anonymous', anonymous: true }`. `CircleApi.lostFound` gained `get`, `photoUrl`,
  `resolve`, `contact`; `create` takes an optional photo `Blob`.

**2026-12-01 (dev sign-in)**
- Done: brought back the dev-only "test as a seeded student" list on the sign-in page (reverses the
  sign-in part of #9). It renders only when the API answers `/api/dev/accounts`, i.e. `AUTH_MODE=dev`
  locally; with `AUTH_MODE=off` or in production it's invisible. Needed because two-person testing
  (seller/buyer, organizer/player, owner/rider) otherwise needs two real Bennett accounts.
- Notes for Ansh: in dev mode `/api/dev/accounts` also lists real accounts that signed in locally,
  so the picker can act as them on that machine. Fine for local dev; worth filtering to seeded
  accounts if you prefer.

**2026-11-30 (Rides)**
- Done: Rides by request, no group chat. "Ask for a seat" opens a DM with the owner and files a
  seat request; the owner accepts (seats left −1) or declines. The last seat makes the ride full:
  waiting requests are auto-declined (`declinedBecauseFull`), nobody new can contact the owner,
  and only accepted riders keep chatting (`conversation.canReply`, enforced by the API with 409).
  - Backend: `rides` module, migration `004_rides.sql`, ride DMs in `chat`.
  - Leave a ride: an accepted rider can leave before departure (`POST /api/rides/:id/leave`,
    seat request `accepted → left`). The seat frees up, a full ride goes back to open, and
    auto-declined riders can ask again. "Leave ride" is on the ride page and in the DM banner,
    with a confirm sheet. Rides has its own request machine now; sports never uses `left`.
  - Web: Ask for a seat / Requested / You're in / All seats full; ride DM banner and read-only
    state; Plans = my rides + matches. **All group chats are removed** (`CircleApi.plans`, the plan
    chat screen and its options sheet); the shared `Plan`/`ChatMessage` schemas are now unused.
- Notes for Ansh: run `npm run db:migrate && npm run db:seed` after pulling. `Ride` changed
  (`members` are `{ name, isOrganizer }`, plus `isMine`, `myRequest`, `conversationId`;
  `joinedByMe` gone). `CLAUDE.md`'s intro still says "Plans with group chats".

**2026-11-30 (Sports on the shared API)**
- Done: merged `main` (Ansh's Microsoft sign-in, sessions, author ids, `content` schema) and
  ported Sports onto it: migration `003_sports.sql` (content schema, author ids only, renames
  `dm_conversations` buyer/seller → starter/owner and adds `subject_kind`/`match_id`), sports
  routes behind `requireUser`, organizer first name via `accounts.getPublicProfiles`.
- Decided: staff and faculty can organize and join Sports (nothing there needs an enrollment);
  they still can't use Buy & Sell.
- Local setup on Windows: Postgres 18 (trust auth) and Redis 7 in Docker (`redis:7`, like CI).
  All tests pass locally, integration tests included.
- Notes for Ansh: after pulling, run `npm run db:migrate && npm run db:seed` (adds 003 and the
  seeded games). Web tests now stub `VITE_API_URL`/`VITE_USE_MOCKS` in `test/setup.ts`, so a
  developer's `.env.local` can't change test results.

**2026-11-29 (Sports)**
- Done: Sports joins by request, no group chat.
  - "I'm in" files a join request and opens a DM with the organizer. The organizer accepts
    (Need −1; the last spot makes it Full, sorted last) or declines; the player can withdraw or
    ask again. Full games can still be messaged ("Message").
  - Backend `apps/api`: `sports` module (match + join-request state machines, locked accept so
    two accepts can't overfill), migration `002_sports.sql`. DMs are generalised: one-to-one about
    a listing or a match (`chat` owns `DmDirectory`; market and sports decide when one may open).
  - Sports DMs and cards show the first name only, never the enrollment number (privacy tests).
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
