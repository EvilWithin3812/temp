-- Short-lived state: sessions, sign-in flows and rate-limit counters (formerly in Redis).
-- They live in identity because they tie a browser, an IP or a sign-in to an account, so only
-- circle_identity may touch them; circle_content gets nothing. Rows carry their own expiry and the
-- app ignores expired rows; signing in sweeps them (apps/api/src/db/sweepExpired.ts).

-- A session: only the SHA-256 hash of the cookie token is stored, never the token.
CREATE TABLE identity.sessions (
  token_hash  text PRIMARY KEY,
  account_id  uuid NOT NULL REFERENCES identity.accounts (id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL,
  expires_at  timestamptz NOT NULL
);
CREATE INDEX sessions_account_id ON identity.sessions (account_id);
CREATE INDEX sessions_expires_at ON identity.sessions (expires_at);

-- A Microsoft sign-in in progress, keyed by its random `state`. Taken (deleted) once.
CREATE TABLE identity.sign_in_flows (
  state       text PRIMARY KEY,
  nonce       text NOT NULL,
  verifier    text NOT NULL,
  expires_at  timestamptz NOT NULL
);
CREATE INDEX sign_in_flows_expires_at ON identity.sign_in_flows (expires_at);

-- Fixed-window counters. The key names the limit and a SHA-256 of the IP or account id, never the raw value.
CREATE TABLE identity.rate_limits (
  key          text PRIMARY KEY,
  hits         int NOT NULL,
  window_ends  timestamptz NOT NULL
);
CREATE INDEX rate_limits_window_ends ON identity.rate_limits (window_ends);

GRANT SELECT, INSERT, UPDATE, DELETE ON identity.sessions, identity.sign_in_flows, identity.rate_limits TO circle_identity;
