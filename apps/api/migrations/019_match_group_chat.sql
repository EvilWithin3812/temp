-- Game group chats, leaving a game, removing players and handing a game over (docs/TECH.md
-- decision 34). The Sports twin of migration 018 (rides).
-- Content schema, author ids only, no foreign keys into identity (same rules as 002–018).

-- Join request machine (sports module) gains the rides' states:
--   accepted → left      (the player leaves before the start: frees the spot)
--   accepted → removed   (the organizer removed the player: frees the spot; final, they can't ask again)
--   accepted → promoted  (the organizer left and this player, accepted first, became the organizer)
--   left | promoted → requested (ask again while the game is recruiting)
-- declined_because_host_left: declined automatically because the organizer left (ask again: it
-- goes to the new organizer, in a new DM).
ALTER TABLE content.match_requests
  DROP CONSTRAINT match_requests_status_check,
  ADD CONSTRAINT match_requests_status_check CHECK (
    status IN ('requested', 'accepted', 'declined', 'withdrawn', 'left', 'removed', 'promoted')
  ),
  ADD COLUMN declined_because_host_left boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT match_requests_host_left_check CHECK (NOT declined_because_host_left OR status = 'declined');

-- The organizer can change now (they can leave), so the organizer column is updated on hand-over.
-- A match DM is one per (match, player, organizer): asking the new organizer opens a new DM, and the
-- old one (with someone who isn't the organizer any more) becomes read-only.
DROP INDEX content.dm_conversations_match_starter_key;
CREATE UNIQUE INDEX dm_conversations_match_starter_key
  ON content.dm_conversations (match_id, starter_author_id, owner_author_id) WHERE match_id IS NOT NULL;

-- A game's group chat. Its members are not stored: they are the match's current organizer and its
-- accepted players (sports module), so nobody can be in the chat without a spot.
-- kind 'text' carries text; the events (joined, left, removed, host) carry none and are about
-- author_id (who joined, left, was removed, or became the organizer).
CREATE TABLE content.match_chat_messages (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id   uuid NOT NULL REFERENCES content.matches (id),
  author_id  uuid NOT NULL,
  kind       text NOT NULL CHECK (kind IN ('text', 'joined', 'left', 'removed', 'host')),
  text       varchar(1000) CHECK (text IS NULL OR char_length(text) >= 1),
  sent_at    timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind = 'text') = (text IS NOT NULL))
);
CREATE INDEX match_chat_messages_match_idx ON content.match_chat_messages (match_id, sent_at);

-- Per-member read cursor: unread = messages and events by others after last_read_at.
CREATE TABLE content.match_chat_reads (
  match_id      uuid NOT NULL REFERENCES content.matches (id),
  author_id     uuid NOT NULL,
  last_read_at  timestamptz NOT NULL,
  PRIMARY KEY (match_id, author_id)
);

GRANT SELECT, INSERT ON content.match_chat_messages TO circle_content;
GRANT SELECT, INSERT, UPDATE ON content.match_chat_reads TO circle_content;

-- A new bell kind: the organizer removed me from a game (links to my DM with the organizer).
ALTER TABLE content.notifications
  DROP CONSTRAINT notifications_kind_check,
  ADD CONSTRAINT notifications_kind_check CHECK (kind IN (
    'reply_to_post', 'reply_to_reply', 'poll_ended', 'post_upvoted', 'reply_upvoted',
    'dm_message', 'ride_request', 'ride_accepted', 'ride_declined', 'ride_removed',
    'match_request', 'match_accepted', 'match_declined', 'match_removed', 'lost_claim'
  ));
