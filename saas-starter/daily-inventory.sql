-- Optional, separate from the interactive inventory_reports table.
-- One approved closing balance per membership and UTC date.
CREATE TABLE daily_inventory (
  membership_id integer NOT NULL REFERENCES team_members(id) ON DELETE CASCADE,
  owner_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  team_id integer NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  day date NOT NULL,
  units integer NOT NULL CHECK (units BETWEEN 0 AND 10000),
  target jsonb NOT NULL CHECK (jsonb_typeof(target) = 'object'),
  submission_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  approved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  lease uuid,
  lease_until timestamptz,
  run_id text UNIQUE CHECK (run_id ~ '^run_[0-9a-f]{32}$'),
  outcome text CHECK (outcome IN ('succeeded','failed','cancelled','timed_out')),
  stockouts integer CHECK (stockouts BETWEEN 0 AND 100000),
  shortfall integer CHECK (shortfall BETWEEN 0 AND 60000000),
  PRIMARY KEY (membership_id, day),
  CHECK ((lease IS NULL) = (lease_until IS NULL)),
  CHECK (outcome IS NULL OR (lease IS NULL AND run_id IS NOT NULL)),
  CHECK ((outcome IS NOT DISTINCT FROM 'succeeded') = (stockouts IS NOT NULL)),
  CHECK ((stockouts IS NULL) = (shortfall IS NULL)),
  CHECK (shortfall BETWEEN stockouts AND stockouts * greatest(0,600 - units))
);
