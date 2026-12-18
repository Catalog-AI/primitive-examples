-- Apply after the starter's users and team_members migrations.
CREATE TABLE inventory_reports (
  request_id uuid PRIMARY KEY,
  submission_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  owner_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  membership_id integer NOT NULL REFERENCES team_members(id) ON DELETE CASCADE,
  stock integer NOT NULL CHECK (stock BETWEEN 0 AND 10000),
  seed integer NOT NULL CHECK (seed BETWEEN 1 AND 2147483646),
  trials integer NOT NULL CHECK (trials BETWEEN 1 AND 1000000),
  monthly boolean NOT NULL DEFAULT false,
  run_id text UNIQUE CHECK (run_id ~ '^[a-zA-Z0-9_-]{1,128}$'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX inventory_reports_by_owner ON inventory_reports(owner_id, created_at DESC);
