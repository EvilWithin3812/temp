-- Accounts (identity), Buy & Sell listings, and Buy & Sell DMs.
-- gen_random_uuid() is built in from PostgreSQL 13.

CREATE TABLE accounts (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  enrollment  text NOT NULL UNIQUE,
  email       text NOT NULL UNIQUE,
  full_name   text NOT NULL,
  name_style  text NOT NULL DEFAULT 'first' CHECK (name_style IN ('first', 'first_initial')),
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- Listing state machine: active → sold | withdrawn | expired; expired → active (market module).
CREATE TABLE listings (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_account_id  uuid NOT NULL REFERENCES accounts (id),
  title              text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 80),
  price_paise        integer NOT NULL CHECK (price_paise >= 0),
  category           text NOT NULL,
  condition          text NOT NULL,
  details            text CHECK (details IS NULL OR char_length(details) <= 500),
  photo_labels       text[] NOT NULL DEFAULT '{}',
  status             text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'sold', 'withdrawn', 'expired')),
  created_at         timestamptz NOT NULL DEFAULT now(),
  sold_at            timestamptz,
  CHECK ((status = 'sold') = (sold_at IS NOT NULL))
);
CREATE INDEX listings_browse_idx ON listings (status, created_at DESC);
CREATE INDEX listings_seller_idx ON listings (seller_account_id);

-- One DM per (listing, buyer) (chat module).
CREATE TABLE dm_conversations (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id         uuid NOT NULL REFERENCES listings (id),
  buyer_account_id   uuid NOT NULL REFERENCES accounts (id),
  seller_account_id  uuid NOT NULL REFERENCES accounts (id),
  created_at         timestamptz NOT NULL DEFAULT now(),
  last_message_at    timestamptz,
  UNIQUE (listing_id, buyer_account_id),
  CHECK (buyer_account_id <> seller_account_id)
);
CREATE INDEX dm_conversations_buyer_idx ON dm_conversations (buyer_account_id);
CREATE INDEX dm_conversations_seller_idx ON dm_conversations (seller_account_id);

CREATE TABLE dm_messages (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id    uuid NOT NULL REFERENCES dm_conversations (id),
  sender_account_id  uuid NOT NULL REFERENCES accounts (id),
  text               varchar(1000) NOT NULL CHECK (char_length(text) >= 1),
  sent_at            timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX dm_messages_conversation_idx ON dm_messages (conversation_id, sent_at);

-- Per-participant read cursor: unread = messages from the other side after last_read_at.
CREATE TABLE dm_reads (
  conversation_id  uuid NOT NULL REFERENCES dm_conversations (id),
  account_id       uuid NOT NULL REFERENCES accounts (id),
  last_read_at     timestamptz NOT NULL,
  PRIMARY KEY (conversation_id, account_id)
);
