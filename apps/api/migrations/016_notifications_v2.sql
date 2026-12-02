-- Bell v2 (notifications module): more kinds, per-person switches, items kept 7 days.
-- Content schema, author ids only, no foreign keys into identity (same rules as 009).

-- Two families of bell items:
-- - About a post (reply_to_post, reply_to_reply, poll_ended, post_upvoted, reply_upvoted): only
--   ids are stored; the list is built from MY post or reply when asked, so a removed one drops
--   out. reply_id is the new reply (reply kinds) or my upvoted reply (reply_upvoted).
-- - About a DM (dm_message, ride_*, match_*, lost_claim): the conversation and the text written
--   when it was created: a title by kind and the subject's name (listing title, ride destination
--   and time, game and time, item name). Never a person's name, enrollment or id; never who
--   upvoted, asked or wrote.
ALTER TABLE content.notifications
  DROP CONSTRAINT notifications_kind_check,
  DROP CONSTRAINT notifications_check,
  ALTER COLUMN post_id DROP NOT NULL,
  ADD COLUMN conversation_id uuid REFERENCES content.dm_conversations (id),
  ADD COLUMN title text CHECK (char_length(title) <= 80),
  ADD COLUMN body text CHECK (char_length(body) <= 120),
  ADD CONSTRAINT notifications_kind_check CHECK (kind IN (
    'reply_to_post', 'reply_to_reply', 'poll_ended', 'post_upvoted', 'reply_upvoted',
    'dm_message', 'ride_request', 'ride_accepted', 'ride_declined',
    'match_request', 'match_accepted', 'match_declined', 'lost_claim'
  )),
  ADD CONSTRAINT notifications_shape_check CHECK (
    CASE
      WHEN kind IN ('reply_to_post', 'reply_to_reply', 'reply_upvoted') THEN
        post_id IS NOT NULL AND reply_id IS NOT NULL AND conversation_id IS NULL AND title IS NULL AND body IS NULL
      WHEN kind IN ('poll_ended', 'post_upvoted') THEN
        post_id IS NOT NULL AND reply_id IS NULL AND conversation_id IS NULL AND title IS NULL AND body IS NULL
      ELSE
        post_id IS NULL AND reply_id IS NULL AND conversation_id IS NOT NULL AND title IS NOT NULL AND body IS NOT NULL
    END
  );

-- Every item is deleted 7 days after created_at (NOTIFICATION_TTL_DAYS): the recipient's expired
-- ones when they open the bell, and everyone's at most once an hour per server when a new one is
-- created (no scheduled job). This index makes that sweep cheap.
CREATE INDEX notifications_created_idx ON content.notifications (created_at);
GRANT DELETE ON content.notifications TO circle_content;

-- The switches on You → Notifications, one row per person (by author id, like the bell). Holds
-- only the switches someone changed (a subset of NotificationSettings); a missing row or key is
-- on. A switched-off group is never created.
CREATE TABLE content.notification_settings (
  author_id   uuid PRIMARY KEY,
  settings    jsonb NOT NULL CHECK (jsonb_typeof(settings) = 'object'),
  updated_at  timestamptz NOT NULL
);
GRANT SELECT, INSERT, UPDATE ON content.notification_settings TO circle_content;
