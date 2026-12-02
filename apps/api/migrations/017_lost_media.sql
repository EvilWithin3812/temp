-- Lost & Found photos move to the shared media module (docs/TECH.md decision 32): files in object
-- storage (S3 on AWS, a local folder in dev), served at /media/<id>.jpg, like feed posts and
-- Buy & Sell listings. Same upload state machine (requested → ready → attached, mediaState.ts).
-- Content schema, author ids only, no foreign keys into identity (same rules as 002–016).

-- A new purpose for uploads: 'lost' (photos only; videos stay feed-only, media_video_posts_only).
ALTER TABLE content.media
  DROP CONSTRAINT media_purpose_check,
  ADD CONSTRAINT media_purpose_check CHECK (purpose IN ('post', 'listing', 'lost'));

-- An item's photos, in order (one for now: LOST_MAX_PHOTOS). Owned by media, like post_media and
-- listing_photos. Lost items are never deleted, so the cascade on item_id is for completeness.
CREATE TABLE content.lost_photos (
  item_id   uuid NOT NULL REFERENCES content.lost_items (id) ON DELETE CASCADE,
  media_id  uuid NOT NULL UNIQUE REFERENCES content.media (id) ON DELETE CASCADE,
  position  smallint NOT NULL CHECK (position >= 0),
  PRIMARY KEY (item_id, position)
);

GRANT SELECT, INSERT ON content.lost_photos TO circle_content;

-- content.lost_item_photos (005, photos as bytea) is no longer written or read by the API. It stays
-- until `npm run lost:move-photos` has copied its photos into media on every database; a later
-- migration drops it. Read-only from now on (the move script only reads it).
REVOKE INSERT, UPDATE ON content.lost_item_photos FROM circle_content;
