-- Community feed posts, their upvotes and saves (feed module, build step 1 "Posts").
-- Content schema, author ids only, no foreign keys into identity (same rules as 002–005).

-- Post state machine (feed module, postState.ts): published → removed. A removed post is gone for
-- everyone (kept in the table, never listed or served); removed_at is set exactly when removed.
-- anonymous: the post shows "Anonymous" instead of the enrollment number (staff always true).
-- flair: one of the fixed list in packages/shared (FLAIRS). No CHECK on the values: the API
-- validates them, so the list can change without a migration.
-- upvotes / hot_score: derived from post_upvotes, updated with it in one transaction under a row
-- lock. hot_score = hotScore(upvotes, created_at) from packages/shared; it only changes on an
-- upvote, so the Hot feed is one indexed query. created_at comes from the API's clock (ms
-- precision), never now(), so "New" paging cursors round-trip exactly.
CREATE TABLE content.posts (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  author_id   uuid NOT NULL,
  anonymous   boolean NOT NULL,
  flair       text NOT NULL,
  text        text NOT NULL CHECK (char_length(text) BETWEEN 1 AND 500),
  status      text NOT NULL DEFAULT 'published' CHECK (status IN ('published', 'removed')),
  upvotes     integer NOT NULL DEFAULT 0 CHECK (upvotes >= 0),
  hot_score   double precision NOT NULL,
  created_at  timestamptz NOT NULL,
  removed_at  timestamptz,
  CHECK ((status = 'removed') = (removed_at IS NOT NULL))
);
-- The two feed orders (keyset paging on (key, id)), published posts only.
CREATE INDEX posts_hot_idx ON content.posts (hot_score DESC, id DESC) WHERE status = 'published';
CREATE INDEX posts_new_idx ON content.posts (created_at DESC, id DESC) WHERE status = 'published';
-- "Your posts" on You.
CREATE INDEX posts_author_idx ON content.posts (author_id, created_at DESC);

-- One upvote per (post, person); removing the upvote deletes the row.
CREATE TABLE content.post_upvotes (
  post_id     uuid NOT NULL REFERENCES content.posts (id),
  author_id   uuid NOT NULL,
  created_at  timestamptz NOT NULL,
  PRIMARY KEY (post_id, author_id)
);

-- Saved posts (••• → Save); unsaving deletes the row.
CREATE TABLE content.post_saves (
  author_id   uuid NOT NULL,
  post_id     uuid NOT NULL REFERENCES content.posts (id),
  created_at  timestamptz NOT NULL,
  PRIMARY KEY (author_id, post_id)
);
-- The Saved list on You: most recently saved first.
CREATE INDEX post_saves_recent_idx ON content.post_saves (author_id, created_at DESC);

-- Posts are never deleted (removed is a status). Upvotes and saves are deleted when taken back.
GRANT SELECT, INSERT, UPDATE ON content.posts TO circle_content;
GRANT SELECT, INSERT, DELETE ON content.post_upvotes, content.post_saves TO circle_content;
