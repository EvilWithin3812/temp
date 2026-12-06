-- Chats erase themselves once their subject is over (docs/TECH.md decision 45): rides and games
-- 24 h after they leave / start or are cancelled, listings and Lost & Found items 3 days after
-- they're sold / resolved or expire. Content schema, author ids only (same rules as 002–021).

-- When a ride or game was cancelled, so "over since" is exact (null for ones cancelled before this
-- migration: their departure / start time counts instead).
ALTER TABLE content.rides ADD COLUMN cancelled_at timestamptz;
ALTER TABLE content.matches ADD COLUMN cancelled_at timestamptz;

-- The hourly clean-up deletes chats (and the bell items about them, already deletable since 016).
GRANT DELETE ON content.dm_conversations, content.dm_messages, content.dm_reads,
  content.ride_chat_messages, content.ride_chat_reads,
  content.match_chat_messages, content.match_chat_reads
  TO circle_content;
