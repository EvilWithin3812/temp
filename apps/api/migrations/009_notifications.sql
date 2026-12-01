-- Feed bell notifications (notifications module, build step 6).
-- Content schema, author ids only, no foreign keys into identity (same rules as 002–008).

-- One row per notification: a reply to my post, a reply to my reply, or my poll ending. Never the
-- reply's text or who replied: the list is built from the post when asked. reply_id is the new
-- reply (reply kinds only). created_at comes from the API's clock (a poll's ends_at for
-- poll_ended), never now().
-- Notification state machine (notifications/notificationState.ts): unread → read, stored as
-- read_at (null = unread).
CREATE TABLE content.notifications (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_author_id  uuid NOT NULL,
  kind                 text NOT NULL CHECK (kind IN ('reply_to_post', 'reply_to_reply', 'poll_ended')),
  post_id              uuid NOT NULL REFERENCES content.posts (id),
  reply_id             uuid REFERENCES content.replies (id),
  created_at           timestamptz NOT NULL,
  read_at              timestamptz,
  CHECK ((kind = 'poll_ended') = (reply_id IS NULL))
);
-- No scheduled jobs: poll_ended is created when the author lists the bell, once per poll.
CREATE UNIQUE INDEX notifications_poll_ended_once ON content.notifications (recipient_author_id, kind, post_id)
  WHERE kind = 'poll_ended';
-- The bell: mine, newest first.
CREATE INDEX notifications_recipient_idx ON content.notifications (recipient_author_id, created_at DESC, id DESC);

-- Never deleted; only read_at changes (unread → read).
GRANT SELECT, INSERT ON content.notifications TO circle_content;
GRANT UPDATE (read_at) ON content.notifications TO circle_content;
