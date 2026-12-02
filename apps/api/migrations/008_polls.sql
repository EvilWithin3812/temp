-- Polls on feed posts, their options and votes (polls module, build step 3).
-- Content schema, author ids only, no foreign keys into identity (same rules as 002–007).

-- One poll per post, created with the post in one transaction. Open until ends_at (1, 3 or 7 days
-- after posting); open/closed is derived from ends_at, never stored (polls/pollState.ts).
CREATE TABLE content.polls (
  post_id  uuid PRIMARY KEY REFERENCES content.posts (id),
  ends_at  timestamptz NOT NULL
);

-- 2–4 options in order. votes is derived from poll_votes, updated with it in one transaction.
CREATE TABLE content.poll_options (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id   uuid NOT NULL REFERENCES content.polls (post_id),
  position  smallint NOT NULL CHECK (position >= 0),
  label     text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 60),
  votes     integer NOT NULL DEFAULT 0 CHECK (votes >= 0),
  UNIQUE (post_id, position),
  UNIQUE (post_id, id)
);

-- One vote per (poll, person), final: per student not_voted → voted, never back. The option must
-- belong to the same poll. Private: only totals are ever shown, never who voted for what.
CREATE TABLE content.poll_votes (
  post_id     uuid NOT NULL REFERENCES content.polls (post_id),
  author_id   uuid NOT NULL,
  option_id   uuid NOT NULL,
  created_at  timestamptz NOT NULL,
  PRIMARY KEY (post_id, author_id),
  FOREIGN KEY (post_id, option_id) REFERENCES content.poll_options (post_id, id)
);

-- Nothing is ever deleted; votes are final.
GRANT SELECT, INSERT ON content.polls, content.poll_votes TO circle_content;
GRANT SELECT, INSERT, UPDATE ON content.poll_options TO circle_content;
