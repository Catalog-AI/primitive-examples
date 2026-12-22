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

-- Upgrade a table with the existing daily_inventory_frozen trigger by
-- applying the following ALTER and function replacement in one transaction.
-- Prior settlements and older writers can leave the amount unknown.
ALTER TABLE daily_inventory ADD COLUMN cost_micro_usd bigint
  CHECK (cost_micro_usd IS NULL OR
    (outcome IS NOT NULL AND cost_micro_usd BETWEEN 0 AND 9007199254740991));

-- A later callback must read the same approval that created the run.
-- Leave leases mutable. A run ID and its final result can each be set once.
CREATE OR REPLACE FUNCTION protect_daily_inventory() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.membership_id, NEW.owner_id, NEW.team_id, NEW.day, NEW.units,
      NEW.target, NEW.submission_id, NEW.approved_at)
     IS DISTINCT FROM
     (OLD.membership_id, OLD.owner_id, OLD.team_id, OLD.day, OLD.units,
      OLD.target, OLD.submission_id, OLD.approved_at)
     OR (OLD.run_id IS NOT NULL AND NEW.run_id IS DISTINCT FROM OLD.run_id)
     OR (OLD.outcome IS NOT NULL AND
         (NEW.outcome, NEW.stockouts, NEW.shortfall, NEW.cost_micro_usd) IS DISTINCT FROM
         (OLD.outcome, OLD.stockouts, OLD.shortfall, OLD.cost_micro_usd))
  THEN
    RAISE EXCEPTION 'Cannot change a daily inventory approval, bound run or saved result'
      USING ERRCODE = '23514', CONSTRAINT = 'daily_inventory_frozen';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER daily_inventory_frozen
BEFORE UPDATE ON daily_inventory
FOR EACH ROW EXECUTE FUNCTION protect_daily_inventory();
