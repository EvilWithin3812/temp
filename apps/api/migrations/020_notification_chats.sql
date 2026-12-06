-- Bell: one item per chat, and group chats ring it (docs/TECH.md decision 37).
-- Content schema, author ids only, no foreign keys into identity (same rules as 002–019).

-- A third family of bell items: about a ride's or a game's group chat (ride_id or match_id), with
-- a title and body written when created, like DM items. Never who wrote; never the message text.
--   group_message   new messages in a group chat I'm in
--   ride_new_host   the ride I'm in has a new host (or I am the host now)
--   match_new_host  the game I'm in has a new organizer (or I am now)
ALTER TABLE content.notifications
  DROP CONSTRAINT notifications_kind_check,
  DROP CONSTRAINT notifications_shape_check,
  ADD COLUMN ride_id uuid REFERENCES content.rides (id),
  ADD COLUMN match_id uuid REFERENCES content.matches (id),
  -- How many messages one message item stands for ("3 new messages"). 1 for every other kind.
  ADD COLUMN message_count integer NOT NULL DEFAULT 1 CHECK (message_count >= 1),
  ADD CONSTRAINT notifications_kind_check CHECK (kind IN (
    'reply_to_post', 'reply_to_reply', 'poll_ended', 'post_upvoted', 'reply_upvoted',
    'dm_message', 'ride_request', 'ride_accepted', 'ride_declined', 'ride_removed',
    'match_request', 'match_accepted', 'match_declined', 'match_removed', 'lost_claim',
    'group_message', 'ride_new_host', 'match_new_host'
  )),
  ADD CONSTRAINT notifications_shape_check CHECK (
    CASE
      WHEN kind IN ('reply_to_post', 'reply_to_reply', 'reply_upvoted') THEN
        post_id IS NOT NULL AND reply_id IS NOT NULL AND conversation_id IS NULL AND ride_id IS NULL AND match_id IS NULL
        AND title IS NULL AND body IS NULL
      WHEN kind IN ('poll_ended', 'post_upvoted') THEN
        post_id IS NOT NULL AND reply_id IS NULL AND conversation_id IS NULL AND ride_id IS NULL AND match_id IS NULL
        AND title IS NULL AND body IS NULL
      WHEN kind IN ('group_message', 'ride_new_host', 'match_new_host') THEN
        post_id IS NULL AND reply_id IS NULL AND conversation_id IS NULL AND (ride_id IS NULL) <> (match_id IS NULL)
        AND title IS NOT NULL AND body IS NOT NULL
      ELSE
        post_id IS NULL AND reply_id IS NULL AND conversation_id IS NOT NULL AND ride_id IS NULL AND match_id IS NULL
        AND title IS NOT NULL AND body IS NOT NULL
    END
  ),
  ADD CONSTRAINT notifications_count_check CHECK (message_count = 1 OR kind IN ('dm_message', 'group_message'));

-- Until now every DM message added its own item. Keep only the newest unread one per chat, counting
-- the ones it replaces, so the unique indexes below can be created.
WITH ranked AS (
  SELECT id,
         count(*) OVER w AS n,
         row_number() OVER (w ORDER BY created_at DESC, id DESC) AS rn
  FROM content.notifications
  WHERE kind = 'dm_message' AND read_at IS NULL
  WINDOW w AS (PARTITION BY recipient_author_id, conversation_id)
)
UPDATE content.notifications n SET message_count = ranked.n FROM ranked WHERE n.id = ranked.id AND ranked.rn = 1;
DELETE FROM content.notifications n
USING content.notifications newer
WHERE n.kind = 'dm_message' AND newer.kind = 'dm_message'
  AND n.read_at IS NULL AND newer.read_at IS NULL
  AND n.recipient_author_id = newer.recipient_author_id AND n.conversation_id = newer.conversation_id
  AND (n.created_at, n.id) < (newer.created_at, newer.id);

-- One unread message item per (recipient, chat): a new message updates it (count + 1, moved to now)
-- instead of adding another. Once read, the next message starts a new one.
CREATE UNIQUE INDEX notifications_unread_dm_key
  ON content.notifications (recipient_author_id, conversation_id) WHERE kind = 'dm_message' AND read_at IS NULL;
CREATE UNIQUE INDEX notifications_unread_ride_chat_key
  ON content.notifications (recipient_author_id, ride_id) WHERE kind = 'group_message' AND read_at IS NULL AND ride_id IS NOT NULL;
CREATE UNIQUE INDEX notifications_unread_match_chat_key
  ON content.notifications (recipient_author_id, match_id) WHERE kind = 'group_message' AND read_at IS NULL AND match_id IS NOT NULL;

-- The update of a collapsed item: its count and time ("3 new messages" is built from the count when listed).
GRANT UPDATE (message_count, created_at) ON content.notifications TO circle_content;
