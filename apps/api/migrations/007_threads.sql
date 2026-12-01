-- Replies to feed posts, their upvotes and the per-thread Anon labels (threads module, build step 2).
-- Content schema, author ids only, no foreign keys into identity (same rules as 002–006).

-- Reply state machine (threads module, replyState.ts): published → removed. A removed reply still
-- shows (as "deleted", no text) and replies under it stay; removed_at is set exactly when removed.
-- Instagram style: parent_id is the first-level reply it sits under, reply_to_id the reply it
-- answers (both null when it answers the post). The API keeps both in the same post.
-- anonymous: shows Anon N (or "Anonymous" + OP for the post author) instead of the enrollment
-- number (staff always true). created_at comes from the API's clock, never now().
CREATE TABLE content.replies (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id      uuid NOT NULL REFERENCES content.posts (id),
  author_id    uuid NOT NULL,
  anonymous    boolean NOT NULL,
  parent_id    uuid REFERENCES content.replies (id),
  reply_to_id  uuid REFERENCES content.replies (id),
  text         text NOT NULL CHECK (char_length(text) BETWEEN 1 AND 500),
  status       text NOT NULL DEFAULT 'published' CHECK (status IN ('published', 'removed')),
  upvotes      integer NOT NULL DEFAULT 0 CHECK (upvotes >= 0),
  created_at   timestamptz NOT NULL,
  removed_at   timestamptz,
  CHECK ((status = 'removed') = (removed_at IS NOT NULL)),
  CHECK ((parent_id IS NULL) = (reply_to_id IS NULL))
);
-- A thread (every reply of a post), and the reply count on each post card.
CREATE INDEX replies_post_idx ON content.replies (post_id, created_at);
CREATE INDEX replies_published_idx ON content.replies (post_id) WHERE status = 'published';

-- One upvote per (reply, person); removing the upvote deletes the row. `upvotes` on the reply is
-- updated with it in one transaction under a row lock.
CREATE TABLE content.reply_upvotes (
  reply_id    uuid NOT NULL REFERENCES content.replies (id),
  author_id   uuid NOT NULL,
  created_at  timestamptz NOT NULL,
  PRIMARY KEY (reply_id, author_id)
);

-- Anon N per thread: given on a person's first anonymous reply in a post (never to the post's
-- author, who is OP), the next number for that post, under a per-post advisory lock, so numbers
-- never shift or collide. Per post only: nothing links one person's labels across threads.
CREATE TABLE content.thread_labels (
  post_id    uuid NOT NULL REFERENCES content.posts (id),
  author_id  uuid NOT NULL,
  label      integer NOT NULL CHECK (label > 0),
  PRIMARY KEY (post_id, author_id),
  UNIQUE (post_id, label)
);

-- Replies are never deleted (removed is a status) and labels never change. Upvotes are deleted
-- when taken back.
GRANT SELECT, INSERT, UPDATE ON content.replies TO circle_content;
GRANT SELECT, INSERT, DELETE ON content.reply_upvotes TO circle_content;
GRANT SELECT, INSERT ON content.thread_labels TO circle_content;
