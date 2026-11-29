-- Buy & Sell listings and their DMs, in the content schema. People appear only as random author
-- ids from identity.author_links. There are deliberately no foreign keys into identity: content
-- must work without being able to see it (role circle_content can't).

CREATE SCHEMA content;
REVOKE ALL ON SCHEMA content FROM PUBLIC;
GRANT USAGE ON SCHEMA content TO circle_content;

-- Listing state machine: active → sold | withdrawn | expired; expired → active (market module).
CREATE TABLE content.listings (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_author_id  uuid NOT NULL,
  title             text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 80),
  price_paise       integer NOT NULL CHECK (price_paise >= 0),
  category          text NOT NULL,
  condition         text NOT NULL,
  details           text CHECK (details IS NULL OR char_length(details) <= 500),
  photo_labels      text[] NOT NULL DEFAULT '{}',
  status            text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'sold', 'withdrawn', 'expired')),
  created_at        timestamptz NOT NULL DEFAULT now(),
  sold_at           timestamptz,
  CHECK ((status = 'sold') = (sold_at IS NOT NULL))
);
CREATE INDEX listings_browse_idx ON content.listings (status, created_at DESC);
CREATE INDEX listings_seller_idx ON content.listings (seller_author_id);

-- One DM per (listing, buyer) (chat module).
CREATE TABLE content.dm_conversations (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id        uuid NOT NULL REFERENCES content.listings (id),
  buyer_author_id   uuid NOT NULL,
  seller_author_id  uuid NOT NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  last_message_at   timestamptz,
  UNIQUE (listing_id, buyer_author_id),
  CHECK (buyer_author_id <> seller_author_id)
);
CREATE INDEX dm_conversations_buyer_idx ON content.dm_conversations (buyer_author_id);
CREATE INDEX dm_conversations_seller_idx ON content.dm_conversations (seller_author_id);

CREATE TABLE content.dm_messages (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id   uuid NOT NULL REFERENCES content.dm_conversations (id),
  sender_author_id  uuid NOT NULL,
  text              varchar(1000) NOT NULL CHECK (char_length(text) >= 1),
  sent_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX dm_messages_conversation_idx ON content.dm_messages (conversation_id, sent_at);

-- Per-participant read cursor: unread = messages from the other side after last_read_at.
CREATE TABLE content.dm_reads (
  conversation_id  uuid NOT NULL REFERENCES content.dm_conversations (id),
  author_id        uuid NOT NULL,
  last_read_at     timestamptz NOT NULL,
  PRIMARY KEY (conversation_id, author_id)
);

-- Nothing is ever deleted (sold listings are hidden, not removed), so no DELETE.
GRANT SELECT, INSERT, UPDATE ON content.listings, content.dm_conversations, content.dm_messages, content.dm_reads
  TO circle_content;
