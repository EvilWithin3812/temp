-- The admin page's AWS cost, read from Cost Explorer at most once a day and shared by every API
-- instance (Cost Explorer bills $0.01 per call; each Lambda reading it for itself cost ~$1 a day).
-- One row. Numbers only: nothing about people.
CREATE TABLE stats.aws_cost (
  id            boolean PRIMARY KEY DEFAULT true CHECK (id),
  month_usd     double precision,
  forecast_usd  double precision,
  read_at       timestamptz NOT NULL
);

GRANT SELECT, INSERT, UPDATE ON stats.aws_cost TO circle_identity;
