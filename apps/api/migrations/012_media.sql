-- Photo uploads for feed posts and Buy & Sell listings (media module, build step 4 "Photos").
-- Content schema, author ids only, no foreign keys into identity (same rules as 002–011).
-- The files themselves live in object storage (S3 on AWS, a local folder in dev), never here
-- (docs/TECH.md decision 22): raw uploads at uploads/<id>.jpg, clean copies at media/<id>.jpg.

-- Media upload state machine (media module, mediaState.ts):
--   requested → ready → attached
-- requested: an upload link was issued (POST /api/media/uploads); the file may or may not be there.
-- ready:     the API checked the JPEG, stripped its metadata and stored the clean copy (width and
--            height known, ready_at set).
-- attached:  used by exactly one post or listing (post_media / listing_photos), attached_at set.
-- A `requested` row older than 24 h is swept (with its raw object) when the next upload is asked for.
-- Deleting a post deletes its media rows and objects.
CREATE TABLE content.media (
  id           uuid PRIMARY KEY,
  author_id    uuid NOT NULL,
  purpose      text NOT NULL CHECK (purpose IN ('post', 'listing')),
  status       text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'ready', 'attached')),
  -- What the uploader said the file would be (the signed upload length).
  bytes        integer NOT NULL CHECK (bytes > 0),
  width        integer CHECK (width > 0),
  height       integer CHECK (height > 0),
  created_at   timestamptz NOT NULL,
  ready_at     timestamptz,
  attached_at  timestamptz,
  CHECK ((status = 'requested') = (ready_at IS NULL)),
  CHECK ((status = 'requested') = (width IS NULL AND height IS NULL)),
  CHECK ((status = 'attached') = (attached_at IS NOT NULL))
);
-- The sweep of unfinished uploads (requested, oldest first).
CREATE INDEX media_requested_idx ON content.media (created_at) WHERE status = 'requested';

-- A post's photos, in order. Each media row belongs to at most one post or listing.
CREATE TABLE content.post_media (
  post_id   uuid NOT NULL REFERENCES content.posts (id) ON DELETE CASCADE,
  media_id  uuid NOT NULL UNIQUE REFERENCES content.media (id) ON DELETE CASCADE,
  position  smallint NOT NULL CHECK (position >= 0),
  PRIMARY KEY (post_id, position)
);

-- A listing's photos, in order.
CREATE TABLE content.listing_photos (
  listing_id  uuid NOT NULL REFERENCES content.listings (id) ON DELETE CASCADE,
  media_id    uuid NOT NULL UNIQUE REFERENCES content.media (id) ON DELETE CASCADE,
  position    smallint NOT NULL CHECK (position >= 0),
  PRIMARY KEY (listing_id, position)
);

-- Media rows are deleted by the sweep and with their post (links go with them, by cascade).
GRANT SELECT, INSERT, UPDATE, DELETE ON content.media TO circle_content;
GRANT SELECT, INSERT ON content.post_media, content.listing_photos TO circle_content;
