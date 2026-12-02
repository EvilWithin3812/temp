-- The private admin page (docs/TECH.md decision 29; packages/shared/src/stats.ts).
--
-- stats.counts: activity counters, +1 per event per hour. NO person columns, ever: only what
-- happened (metric), when (the UTC hour) and, for feed posts only, the flair. So nothing here can
-- say who did what. Written by both app roles (each module counts where its action happens).
-- flair is '' when the metric isn't split (a NOT NULL sentinel, so the primary key conflicts and
-- the `n = n + 1` upsert works for every row).
-- hour is a timestamptz (an instant, shown in UTC by default): the start of the campus (IST) hour
-- the event fell in. IST is UTC+5:30, so UTC hours would straddle IST hours and days; aligning
-- the buckets to IST makes "today", each IST day and the hour-of-day heat map exact.

CREATE SCHEMA stats;
REVOKE ALL ON SCHEMA stats FROM PUBLIC;
GRANT USAGE ON SCHEMA stats TO circle_content, circle_identity;

CREATE TABLE stats.counts (
  metric  text NOT NULL CHECK (metric ~ '^[a-z_]+(\.[a-z_]+)*$'),
  hour    timestamptz NOT NULL CHECK (date_trunc('hour', hour AT TIME ZONE 'Asia/Kolkata') = hour AT TIME ZONE 'Asia/Kolkata'),
  flair   text NOT NULL DEFAULT '',
  n       bigint NOT NULL CHECK (n > 0),
  PRIMARY KEY (metric, hour, flair)
);
-- Every admin read is a time range over all metrics.
CREATE INDEX counts_hour_idx ON stats.counts (hour);

-- Counters only ever go up; nothing is deleted.
GRANT SELECT, INSERT, UPDATE ON stats.counts TO circle_content, circle_identity;

-- Active users: one row per account per IST day it made a signed-in request (marked by auth's
-- requireUser at most once per account per day per server). Feeds active users, returning users
-- and "last seen" (a date, never a time). Identity only: content can never see it.
CREATE TABLE identity.account_days (
  account_id  uuid NOT NULL REFERENCES identity.accounts (id) ON DELETE CASCADE,
  day         date NOT NULL,
  PRIMARY KEY (account_id, day)
);
CREATE INDEX account_days_day_idx ON identity.account_days (day);

-- Who opened the admin page, and when (admins only; shown on the System tab).
CREATE TABLE identity.admin_visits (
  account_id  uuid NOT NULL REFERENCES identity.accounts (id) ON DELETE CASCADE,
  at          timestamptz NOT NULL
);
CREATE INDEX admin_visits_at_idx ON identity.admin_visits (at);

GRANT SELECT, INSERT ON identity.account_days, identity.admin_visits TO circle_identity;

-- Backfill: hourly counts from the rows that already exist, so history starts before this build.
-- Each source keeps only its own timestamp; nothing about who is read or kept.
-- Not backfilled (no row or no reliable timestamp): share.opened and open.* (never recorded),
-- ride.full (rides keep no "became full" time), seats and players who later left or were
-- un-accepted, and upvotes and saves that were taken back (their rows are gone).
-- account.created uses the account's first sign-in (created_at) for accounts that confirmed
-- their details (any status but unverified); live counting happens at confirmation.
INSERT INTO stats.counts (metric, hour, flair, n)
SELECT metric, date_trunc('hour', at AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata', flair, count(*)
FROM (
  SELECT 'account.created' AS metric, created_at AS at, '' AS flair FROM identity.accounts WHERE status <> 'unverified'
  UNION ALL SELECT 'post.created', created_at, flair FROM content.posts
  UNION ALL SELECT 'post.created.anonymous', created_at, '' FROM content.posts WHERE anonymous
  UNION ALL SELECT 'reply.created', created_at, '' FROM content.replies
  UNION ALL SELECT 'post.upvoted', created_at, '' FROM content.post_upvotes
  UNION ALL SELECT 'reply.upvoted', created_at, '' FROM content.reply_upvotes
  UNION ALL SELECT 'post.saved', created_at, '' FROM content.post_saves
  UNION ALL SELECT 'poll.created', p.created_at, '' FROM content.polls pl JOIN content.posts p ON p.id = pl.post_id
  UNION ALL SELECT 'poll.voted', created_at, '' FROM content.poll_votes
  -- Photos on posts; a video's cover (a photo upload beside a video) is not a photo posted.
  UNION ALL
  SELECT 'media.photo', m.attached_at, ''
  FROM content.media m JOIN content.post_media pm ON pm.media_id = m.id
  WHERE m.kind = 'photo' AND m.attached_at IS NOT NULL
    AND NOT EXISTS (
      SELECT 1 FROM content.post_media v_pm JOIN content.media v ON v.id = v_pm.media_id
      WHERE v_pm.post_id = pm.post_id AND v.kind = 'video'
    )
  UNION ALL
  SELECT 'media.video', m.attached_at, ''
  FROM content.media m JOIN content.post_media pm ON pm.media_id = m.id
  WHERE m.kind = 'video' AND m.attached_at IS NOT NULL
  UNION ALL SELECT 'ride.created', created_at, '' FROM content.rides
  UNION ALL SELECT 'ride.seat_filled', decided_at, '' FROM content.ride_requests WHERE status = 'accepted' AND decided_at IS NOT NULL
  UNION ALL SELECT 'listing.created', created_at, '' FROM content.listings
  UNION ALL SELECT 'listing.sold', sold_at, '' FROM content.listings WHERE sold_at IS NOT NULL
  UNION ALL SELECT 'match.created', created_at, '' FROM content.matches
  UNION ALL SELECT 'match.joined', decided_at, '' FROM content.match_requests WHERE status = 'accepted' AND decided_at IS NOT NULL
  UNION ALL SELECT 'lost.created', created_at, '' FROM content.lost_items
  UNION ALL SELECT 'lost.resolved', resolved_at, '' FROM content.lost_items WHERE resolved_at IS NOT NULL
  UNION ALL SELECT 'dm.message', sent_at, '' FROM content.dm_messages
) AS events
GROUP BY 1, 2, 3
ON CONFLICT (metric, hour, flair) DO NOTHING;
