-- Sports matches and join requests (sports module), and DMs generalised to a subject: a Buy & Sell
-- listing or a Sports match (chat module). Content schema, author ids only, no foreign keys into
-- identity (same rules as 002).

-- Match state machine: recruiting ⇄ full → played; → cancelled (sports module).
-- players in = players_already_in (organizer + the ones they brought) + accepted requests.
CREATE TABLE content.matches (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organizer_author_id  uuid NOT NULL,
  sport                text NOT NULL,
  starts_at            timestamptz NOT NULL,
  players_total        integer NOT NULL CHECK (players_total BETWEEN 2 AND 30),
  players_already_in   integer NOT NULL CHECK (players_already_in BETWEEN 1 AND players_total),
  venue                text,
  level                text,
  status               text NOT NULL DEFAULT 'recruiting' CHECK (status IN ('recruiting', 'full', 'played', 'cancelled')),
  created_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX matches_upcoming_idx ON content.matches (starts_at) WHERE status IN ('recruiting', 'full');
CREATE INDEX matches_organizer_idx ON content.matches (organizer_author_id);

-- Join request state machine: requested → accepted | declined | withdrawn;
-- declined | withdrawn → requested (sports module). One per (match, player).
CREATE TABLE content.match_requests (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id          uuid NOT NULL REFERENCES content.matches (id),
  player_author_id  uuid NOT NULL,
  status            text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'accepted', 'declined', 'withdrawn')),
  created_at        timestamptz NOT NULL DEFAULT now(),
  decided_at        timestamptz,
  UNIQUE (match_id, player_author_id)
);
CREATE INDEX match_requests_player_idx ON content.match_requests (player_author_id);

-- DMs: the starter (buyer / player) messages the owner (seller / organizer) about one subject.
ALTER TABLE content.dm_conversations RENAME COLUMN buyer_author_id TO starter_author_id;
ALTER TABLE content.dm_conversations RENAME COLUMN seller_author_id TO owner_author_id;
ALTER INDEX content.dm_conversations_buyer_idx RENAME TO dm_conversations_starter_idx;
ALTER INDEX content.dm_conversations_seller_idx RENAME TO dm_conversations_owner_idx;
-- The existing CHECK (starter <> owner) follows the renamed columns.

ALTER TABLE content.dm_conversations
  ADD COLUMN subject_kind text NOT NULL DEFAULT 'listing' CHECK (subject_kind IN ('listing', 'match')),
  ADD COLUMN match_id uuid REFERENCES content.matches (id),
  ALTER COLUMN listing_id DROP NOT NULL,
  ADD CONSTRAINT dm_conversations_subject_check CHECK (
    (subject_kind = 'listing' AND listing_id IS NOT NULL AND match_id IS NULL)
    OR (subject_kind = 'match' AND match_id IS NOT NULL AND listing_id IS NULL)
  );

-- One DM per (listing, buyer) and per (match, player).
ALTER TABLE content.dm_conversations DROP CONSTRAINT dm_conversations_listing_id_buyer_author_id_key;
CREATE UNIQUE INDEX dm_conversations_listing_starter_key
  ON content.dm_conversations (listing_id, starter_author_id) WHERE listing_id IS NOT NULL;
CREATE UNIQUE INDEX dm_conversations_match_starter_key
  ON content.dm_conversations (match_id, starter_author_id) WHERE match_id IS NOT NULL;

-- Nothing is ever deleted (finished matches drop out of the list), so no DELETE.
GRANT SELECT, INSERT, UPDATE ON content.matches, content.match_requests TO circle_content;
