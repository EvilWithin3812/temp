-- Rides and seat requests (rides module), and ride DMs (chat module). Content schema, author ids
-- only, no foreign keys into identity (same rules as 002 and 003).

-- Ride state machine: open ⇄ full, open/full ⇄ closed, → cancelled, → completed (rides module).
-- seats_total counts the owner: full when the owner + accepted riders fill it.
CREATE TABLE content.rides (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_author_id  uuid NOT NULL,
  direction        text NOT NULL CHECK (direction IN ('leaving', 'returning')),
  destination      text NOT NULL CHECK (char_length(destination) BETWEEN 1 AND 60),
  depart_at        timestamptz NOT NULL,
  window_end       timestamptz CHECK (window_end IS NULL OR window_end >= depart_at),
  seats_total      integer NOT NULL CHECK (seats_total BETWEEN 1 AND 6),
  note             text CHECK (note IS NULL OR char_length(note) <= 200),
  meet_point       text,
  status           text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'full', 'closed', 'cancelled', 'completed')),
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX rides_upcoming_idx ON content.rides (depart_at) WHERE status IN ('open', 'full', 'closed');
CREATE INDEX rides_owner_idx ON content.rides (owner_author_id);

-- Seat request state machine (rides module): requested → accepted | declined | withdrawn;
-- accepted → left (the rider leaves before departure, freeing the seat);
-- declined | withdrawn | left → requested (ask again while the ride is open). One per (ride, rider).
-- declined_because_full: declined automatically when the last seat was taken.
-- decided_at: when the request last left `requested` (accepted, declined, withdrawn, or left: for
-- a `left` row it is the time the rider left); reset to null on asking again.
CREATE TABLE content.ride_requests (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ride_id               uuid NOT NULL REFERENCES content.rides (id),
  rider_author_id       uuid NOT NULL,
  status                text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'accepted', 'declined', 'withdrawn', 'left')),
  declined_because_full boolean NOT NULL DEFAULT false,
  created_at            timestamptz NOT NULL DEFAULT now(),
  decided_at            timestamptz,
  UNIQUE (ride_id, rider_author_id),
  CHECK (NOT declined_because_full OR status = 'declined')
);
CREATE INDEX ride_requests_rider_idx ON content.ride_requests (rider_author_id);

-- DMs about a ride: the rider (starter) messages the owner. Exactly one subject id, matching the kind.
ALTER TABLE content.dm_conversations ADD COLUMN ride_id uuid REFERENCES content.rides (id);
ALTER TABLE content.dm_conversations
  DROP CONSTRAINT dm_conversations_subject_kind_check,
  DROP CONSTRAINT dm_conversations_subject_check,
  ADD CONSTRAINT dm_conversations_subject_kind_check CHECK (subject_kind IN ('listing', 'match', 'ride')),
  ADD CONSTRAINT dm_conversations_subject_check CHECK (
    (subject_kind = 'listing' AND listing_id IS NOT NULL AND match_id IS NULL AND ride_id IS NULL)
    OR (subject_kind = 'match' AND match_id IS NOT NULL AND listing_id IS NULL AND ride_id IS NULL)
    OR (subject_kind = 'ride' AND ride_id IS NOT NULL AND listing_id IS NULL AND match_id IS NULL)
  );

-- One DM per (ride, rider).
CREATE UNIQUE INDEX dm_conversations_ride_starter_key
  ON content.dm_conversations (ride_id, starter_author_id) WHERE ride_id IS NOT NULL;

-- Nothing is ever deleted (finished rides drop out of the list), so no DELETE.
GRANT SELECT, INSERT, UPDATE ON content.rides, content.ride_requests TO circle_content;
