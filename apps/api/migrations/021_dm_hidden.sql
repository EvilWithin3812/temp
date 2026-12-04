-- Delete a chat for me (docs/TECH.md decision 44): a DM I hid leaves my Messages list; the other
-- person keeps everything. It comes back when they write after `hidden_at` (or I undo).
-- Content schema, author ids only, no foreign keys into identity (same rules as 002–020).
CREATE TABLE content.dm_hidden (
  conversation_id  uuid NOT NULL REFERENCES content.dm_conversations (id),
  author_id        uuid NOT NULL,
  hidden_at        timestamptz NOT NULL,
  PRIMARY KEY (conversation_id, author_id)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON content.dm_hidden TO circle_content;
