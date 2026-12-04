-- Ride group chats, removing riders and handing a ride over (docs/TECH.md decision 33, replacing 17).
-- Content schema, author ids only, no foreign keys into identity (same rules as 002–017).

-- Seat request machine (rides module) gains two states:
--   accepted → removed   (the host removed the rider: frees the seat; final, they can't ask again)
--   accepted → promoted  (the host left and this rider, accepted first, became the host)
--   promoted → requested (a former host who left asks for a seat again while the ride is open)
-- declined_because_host_left: declined automatically because the host left (ask again: it goes to
-- the new host, in a new DM).
ALTER TABLE content.ride_requests
  DROP CONSTRAINT ride_requests_status_check,
  ADD CONSTRAINT ride_requests_status_check CHECK (
    status IN ('requested', 'accepted', 'declined', 'withdrawn', 'left', 'removed', 'promoted')
  ),
  ADD COLUMN declined_because_host_left boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT ride_requests_host_left_check CHECK (NOT declined_because_host_left OR status = 'declined');

-- The host can change, so a ride DM is one per (ride, rider, host): asking the new host opens a
-- new DM, and the old one (with someone who isn't the host any more) becomes read-only. Listing,
-- match and Lost & Found DMs keep their (subject, starter) keys: their owner never changes.
DROP INDEX content.dm_conversations_ride_starter_key;
CREATE UNIQUE INDEX dm_conversations_ride_starter_key
  ON content.dm_conversations (ride_id, starter_author_id, owner_author_id) WHERE ride_id IS NOT NULL;

-- A ride's group chat. Its members are not stored: they are the ride's current owner (the host)
-- and its accepted riders (rides module), so nobody can be in the chat without a seat.
-- kind 'text' carries text; the events (joined, left, removed, host) carry none and are about
-- author_id (who joined, left, was removed, or became the host).
CREATE TABLE content.ride_chat_messages (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ride_id    uuid NOT NULL REFERENCES content.rides (id),
  author_id  uuid NOT NULL,
  kind       text NOT NULL CHECK (kind IN ('text', 'joined', 'left', 'removed', 'host')),
  text       varchar(1000) CHECK (text IS NULL OR char_length(text) >= 1),
  sent_at    timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind = 'text') = (text IS NOT NULL))
);
CREATE INDEX ride_chat_messages_ride_idx ON content.ride_chat_messages (ride_id, sent_at);

-- Per-member read cursor: unread = messages and events by others after last_read_at.
CREATE TABLE content.ride_chat_reads (
  ride_id       uuid NOT NULL REFERENCES content.rides (id),
  author_id     uuid NOT NULL,
  last_read_at  timestamptz NOT NULL,
  PRIMARY KEY (ride_id, author_id)
);

GRANT SELECT, INSERT ON content.ride_chat_messages TO circle_content;
GRANT SELECT, INSERT, UPDATE ON content.ride_chat_reads TO circle_content;

-- A new bell kind: the host removed me from a ride (links to my DM with the host).
ALTER TABLE content.notifications
  DROP CONSTRAINT notifications_kind_check,
  ADD CONSTRAINT notifications_kind_check CHECK (kind IN (
    'reply_to_post', 'reply_to_reply', 'poll_ended', 'post_upvoted', 'reply_upvoted',
    'dm_message', 'ride_request', 'ride_accepted', 'ride_declined', 'ride_removed',
    'match_request', 'match_accepted', 'match_declined', 'lost_claim'
  ));
