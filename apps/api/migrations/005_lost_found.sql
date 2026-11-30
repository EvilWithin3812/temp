-- Lost & Found items and their photos (lostfound module), and Lost & Found DMs (chat module).
-- Content schema, author ids only, no foreign keys into identity (same rules as 002–004).

-- Item state machine (lostfound module): open → resolved. Stored status is only open | resolved;
-- an open item older than 30 days reads as `expired` and is hidden (computed, no job needed).
-- A resolved item stays visible for 3 days after resolved_at.
-- anonymous: the post shows "Anonymous" instead of the enrollment number (staff always true).
-- check_question: found items only; people who reply answer it privately in the DM.
CREATE TABLE content.lost_items (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  poster_author_id  uuid NOT NULL,
  kind              text NOT NULL CHECK (kind IN ('lost', 'found')),
  what              text NOT NULL CHECK (char_length(what) BETWEEN 1 AND 80),
  place             text NOT NULL CHECK (char_length(place) BETWEEN 1 AND 80),
  happened_at       timestamptz NOT NULL,
  check_question    text CHECK (check_question IS NULL OR char_length(check_question) BETWEEN 1 AND 120),
  anonymous         boolean NOT NULL,
  status            text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  created_at        timestamptz NOT NULL DEFAULT now(),
  resolved_at       timestamptz,
  CHECK ((status = 'resolved') = (resolved_at IS NOT NULL)),
  CHECK (check_question IS NULL OR kind = 'found')
);
CREATE INDEX lost_items_created_idx ON content.lost_items (created_at DESC);
CREATE INDEX lost_items_poster_idx ON content.lost_items (poster_author_id);

-- One photo per item: a JPEG re-encoded on the device; the API strips any metadata segments
-- (EXIF, GPS, comments) again before storing. Replaced by upsert.
CREATE TABLE content.lost_item_photos (
  item_id      uuid PRIMARY KEY REFERENCES content.lost_items (id),
  content_type text NOT NULL CHECK (content_type = 'image/jpeg'),
  bytes        bytea NOT NULL CHECK (octet_length(bytes) BETWEEN 1 AND 600000),
  uploaded_at  timestamptz NOT NULL DEFAULT now()
);

-- DMs about an item: the person who replies (starter) messages the poster. Exactly one subject id.
ALTER TABLE content.dm_conversations ADD COLUMN lost_item_id uuid REFERENCES content.lost_items (id);
ALTER TABLE content.dm_conversations
  DROP CONSTRAINT dm_conversations_subject_kind_check,
  DROP CONSTRAINT dm_conversations_subject_check,
  ADD CONSTRAINT dm_conversations_subject_kind_check CHECK (subject_kind IN ('listing', 'match', 'ride', 'lost')),
  ADD CONSTRAINT dm_conversations_subject_check CHECK (
    (subject_kind = 'listing' AND listing_id IS NOT NULL AND match_id IS NULL AND ride_id IS NULL AND lost_item_id IS NULL)
    OR (subject_kind = 'match' AND match_id IS NOT NULL AND listing_id IS NULL AND ride_id IS NULL AND lost_item_id IS NULL)
    OR (subject_kind = 'ride' AND ride_id IS NOT NULL AND listing_id IS NULL AND match_id IS NULL AND lost_item_id IS NULL)
    OR (subject_kind = 'lost' AND lost_item_id IS NOT NULL AND listing_id IS NULL AND match_id IS NULL AND ride_id IS NULL)
  );

-- One DM per (item, replier).
CREATE UNIQUE INDEX dm_conversations_lost_starter_key
  ON content.dm_conversations (lost_item_id, starter_author_id) WHERE lost_item_id IS NOT NULL;

-- Nothing is ever deleted (old items drop out of the list), so no DELETE.
GRANT SELECT, INSERT, UPDATE ON content.lost_items, content.lost_item_photos TO circle_content;
