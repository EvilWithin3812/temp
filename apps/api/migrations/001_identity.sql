-- Identity lives apart from content (docs/PRODUCT.md → Privacy), enforced by Postgres roles:
--   circle_identity: the only role that can read identity.*
--   circle_content:  content.* only; can never see who anyone is.
-- No passwords here. Local Postgres uses trust auth; hosted databases set them out of band.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'circle_identity') THEN
    CREATE ROLE circle_identity LOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'circle_content') THEN
    CREATE ROLE circle_content LOGIN;
  END IF;
END
$$;

-- ── identity ────────────────────────────────────────────────────────────────
CREATE SCHEMA identity;
REVOKE ALL ON SCHEMA identity FROM PUBLIC;
GRANT USAGE ON SCHEMA identity TO circle_identity;

CREATE TABLE identity.accounts (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ms_oid          text NOT NULL UNIQUE,
  kind            text NOT NULL CHECK (kind IN ('student', 'staff')),
  status          text NOT NULL DEFAULT 'unverified'
                  CHECK (status IN ('unverified', 'active', 'suspended', 'deactivated')),
  full_name       text NULL,
  enrollment      text NULL UNIQUE,
  programme_code  text NULL,
  batch_year      int  NULL,
  -- Only the masked form is ever stored; the shape makes a raw email impossible to save.
  masked_email    text NOT NULL CHECK (masked_email ~ '^.••••••@bennett\.edu\.in$'),
  ride_name_style text NOT NULL DEFAULT 'first' CHECK (ride_name_style IN ('first', 'first_initial')),
  visibility      jsonb NOT NULL DEFAULT '{"photo":true,"course":true,"year":true,"interests":false}',
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT accounts_kind_fields CHECK (
    (kind = 'student' AND enrollment IS NOT NULL AND programme_code IS NOT NULL AND batch_year IS NOT NULL)
    OR (kind = 'staff' AND enrollment IS NULL AND programme_code IS NULL AND batch_year IS NULL)
  ),
  -- Once confirmed, an account always has a name.
  CONSTRAINT accounts_named_when_confirmed CHECK (status IN ('unverified', 'deactivated') OR full_name IS NOT NULL)
);

-- The only bridge from a person to their content. Content tables carry author_id, never account_id.
CREATE TABLE identity.author_links (
  account_id uuid PRIMARY KEY REFERENCES identity.accounts (id),
  author_id  uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE ON identity.accounts TO circle_identity;
GRANT SELECT, INSERT ON identity.author_links TO circle_identity;

-- ── content ─────────────────────────────────────────────────────────────────
CREATE SCHEMA content;
REVOKE ALL ON SCHEMA content FROM PUBLIC;
GRANT USAGE ON SCHEMA content TO circle_content;
ALTER DEFAULT PRIVILEGES IN SCHEMA content GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO circle_content;
ALTER DEFAULT PRIVILEGES IN SCHEMA content GRANT USAGE, SELECT ON SEQUENCES TO circle_content;
