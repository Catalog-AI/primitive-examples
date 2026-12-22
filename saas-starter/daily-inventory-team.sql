-- Optional policy for one closing balance per team and UTC day.
-- Apply in a single transaction after daily-inventory.sql. The lock covers
-- the backfill and trigger installation. Existing duplicates abort the change.
-- First pause old backfills. Dates lost before installation cannot be recovered
-- here. Keep those dates blocked in the application pending reconciliation.
LOCK TABLE daily_inventory IN SHARE ROW EXCLUSIVE MODE;

-- No user, membership, input, key, run or result survives in this table.
-- Team deletion clears its dates. Membership deletion must leave them intact.
CREATE TABLE daily_inventory_team_dates (
  team_id integer NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  day date NOT NULL,
  PRIMARY KEY (team_id, day)
);

INSERT INTO daily_inventory_team_dates (team_id, day)
SELECT team_id, day FROM daily_inventory;

CREATE FUNCTION claim_daily_inventory_date() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO daily_inventory_team_dates (team_id, day)
  VALUES (NEW.team_id, NEW.day);
  RETURN NEW;
END;
$$;

-- AFTER INSERT skips same-membership ON CONFLICT DO NOTHING retries.
-- A conflicting team date rolls back the new approval in the same transaction.
CREATE TRIGGER claim_daily_inventory_date
AFTER INSERT ON daily_inventory
FOR EACH ROW EXECUTE FUNCTION claim_daily_inventory_date();
