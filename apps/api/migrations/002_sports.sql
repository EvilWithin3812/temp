-- Sports matches + join requests (sports module), and DMs generalised to a subject:
-- a Buy & Sell listing or a Sports match (chat module).

-- Match state machine: recruiting ⇄ full → played; → cancelled (sports module).
-- players_in = players_already_in (organizer + the ones they brought) + accepted requests.
CREATE TABLE matches (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organizer_account_id  uuid NOT NULL REFERENCES accounts (id),
  sport                 text NOT NULL,
  starts_at             timestamptz NOT NULL,
  players_total         integer NOT NULL CHECK (players_total BETWEEN 2 AND 30),
  players_already_in    integer NOT NULL CHECK (players_already_in >= 1 AND players_already_in <= players_total),
  venue                 text,
  level                 text,
  status                text NOT NULL DEFAULT 'recruiting' CHECK (status IN ('recruiting', 'full', 'played', 'cancelled')),
  created_at            timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX matches_upcoming_idx ON matches (starts_at) WHERE status IN ('recruiting', 'full');
CREATE INDEX matches_organizer_idx ON matches (organizer_account_id);

-- Join request state machine: requested → accepted | declined | withdrawn;
-- declined | withdrawn → requested (sports module). One per (match, player).
CREATE TABLE match_requests (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id           uuid NOT NULL REFERENCES matches (id),
  player_account_id  uuid NOT NULL REFERENCES accounts (id),
  status             text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'accepted', 'declined', 'withdrawn')),
  created_at         timestamptz NOT NULL DEFAULT now(),
  decided_at         timestamptz,
  UNIQUE (match_id, player_account_id)
);
CREATE INDEX match_requests_player_idx ON match_requests (player_account_id);

-- DMs: the starter (buyer / player) messages the owner (seller / organizer) about one subject.
ALTER TABLE dm_conversations RENAME COLUMN buyer_account_id TO starter_account_id;
ALTER TABLE dm_conversations RENAME COLUMN seller_account_id TO owner_account_id;
ALTER INDEX dm_conversations_buyer_idx RENAME TO dm_conversations_starter_idx;
ALTER INDEX dm_conversations_seller_idx RENAME TO dm_conversations_owner_idx;
-- The existing CHECK (starter <> owner) follows the renamed columns.

ALTER TABLE dm_conversations
  ADD COLUMN subject_kind text NOT NULL DEFAULT 'listing' CHECK (subject_kind IN ('listing', 'match')),
  ADD COLUMN match_id uuid REFERENCES matches (id),
  ALTER COLUMN listing_id DROP NOT NULL,
  ADD CONSTRAINT dm_conversations_subject_check CHECK (
    (subject_kind = 'listing' AND listing_id IS NOT NULL AND match_id IS NULL)
    OR (subject_kind = 'match' AND match_id IS NOT NULL AND listing_id IS NULL)
  );

-- One DM per (listing, buyer) and per (match, player).
ALTER TABLE dm_conversations DROP CONSTRAINT dm_conversations_listing_id_buyer_account_id_key;
CREATE UNIQUE INDEX dm_conversations_listing_starter_key
  ON dm_conversations (listing_id, starter_account_id) WHERE listing_id IS NOT NULL;
CREATE UNIQUE INDEX dm_conversations_match_starter_key
  ON dm_conversations (match_id, starter_account_id) WHERE match_id IS NOT NULL;
