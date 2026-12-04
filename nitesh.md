# For Ansh: what to do so Nitesh's features work

> **⚠️ Ansh: one manual step after the deploy (you do this; you have the production access).**
> Merging into `main` deploys to the live site. Once that deploy has finished, run this **once**
> against production, with the production content database URL and `MEDIA_BUCKET` set:
>
> ```bash
> npm run lost:move-photos
> ```
>
> Until it runs, Lost & Found posts made **before** the deploy show no photo (new posts are fine).
> It's safe to run more than once: items that already have their photo are skipped. It prints
> "Moved N, already moved N, failed N."

Branch: `nitesh`. Four features are on it, all tested (`npm run check` passes):

1. **Lost & Found photos in S3** (decision 32, migration `017`)
2. **Ride group chats**, removing riders and host hand-over (decision 33, migration `018`)
3. **Sports works like Rides**: game group chats, leaving a game, removing players, organizer
   hand-over (decision 34, migration `019`)
4. **Deleted replies disappear** instead of showing "deleted" (your area: threads; no migration)

## 1. Review

- [ ] **Decisions 33 and 34** in `docs/TECH.md` replace your decisions 16 and 17 ("no group chats").
      Please check you agree.
- [ ] **Deleted replies** (commit `537a945`) change the threads module, which is yours. If you'd
      rather keep the "deleted" placeholder, say so and Nitesh will revert that one commit.

## 2. Try it locally

```bash
git fetch origin && git checkout nitesh && git pull
npm install
npm run db:migrate          # applies 017, 018, 019
npm run lost:move-photos    # once: copies old Lost & Found photos from Postgres into media
npm run dev:api             # terminal 1
npm run dev                 # terminal 2 → http://localhost:5173
```

What to click:

- **Sports:** Explore → Sports → tap a game. It opens the new game page (`/games/:id`). Join with a
  second test student (another tab), accept in the DM, then try **Open group chat**,
  **Leave game**, **Remove** (organizer), and the organizer leaving (the player accepted first
  becomes organizer).
- **Rides:** the same on a ride (`/rides/:id`).
- **Replies:** delete one of your replies. It disappears and replies under it stay.

## 3. When you merge `nitesh` into `main`

- [ ] **Merge.** Conflicts are possible in shared files (`packages/shared`, `apps/web/src/api`,
      the mock). Keep both sides where both changed.
- [ ] **Migrations run on their own.** `deploy.yml` runs them before `cdk deploy`. No manual step.
- [ ] **Ansh: run the photo move once on production, after the deploy** (see the box at the top). This is the only manual step.
      With the production content database URL and `MEDIA_BUCKET` set:
      ```bash
      npm run lost:move-photos
      ```
      It's safe to run again (it skips items that already have a photo). Until it runs, Lost & Found
      posts made before the deploy show no photo. New posts are fine.
- [ ] **No new settings, secrets or AWS resources.** Lost & Found photos use the existing media
      bucket (purpose `lost`). Nothing changes in SSM, `.env` or the CDK stack.

## 4. What changed that touches your code

- **Chat module:**
  - Ride and match DMs are now one per (subject, starter, **owner**), so asking a new host or
    organizer opens a new DM.
  - `DmDirectory.findFor` takes the owner.
  - The `MatchSubjects` port gained `organizerAuthorId` and `canReply`.
- **Notifications:** two new kinds, `ride_removed` and `match_removed`, both in the `plans` switch
  group (now 15 kinds).
- **Admin page:** new counters `match.left` and `match.removed` (Explore section).
- **Shared:**
  - `JoinRequestStatus` has `left`, `removed` and `promoted`.
  - `Match` gained `members`, `guests` and `inGroupChat`.
  - New `rideChat.ts` and `matchChat.ts`.
  - `Reply.deleted` is now always false.
- **Web:** the ride and game chat screens share `features/groupChat/`.

## 5. Known gaps (not blocking)

- Group chat messages don't ring the bell yet (unread badges only).
- There is no Edit for a game (left out on purpose). Edit on a ride still says "coming soon".
- "Open group chat" uses the blue primary button, like before. If it should be black per the design
  rules, change it in one place for both rides and games.
- After posting a game you land back on Explore, not on the new game page.
- A later migration should drop `content.lost_item_photos` once every database has run
  `lost:move-photos`.
