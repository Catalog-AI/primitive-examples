-- Apply after schema.sql, before enabling submissions. Cover old writers too.
BEGIN;
LOCK TABLE inventory_reports IN SHARE ROW EXCLUSIVE MODE;

-- A removed membership must take its report with it, but a stale Resume
-- must never create another submission key for that request.
CREATE TABLE IF NOT EXISTS inventory_report_requests (
  request_id uuid PRIMARY KEY,
  owner_id integer REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS inventory_requests_by_owner
  ON inventory_report_requests(owner_id, created_at DESC);

INSERT INTO inventory_report_requests(request_id, owner_id, created_at)
  SELECT request_id, owner_id, created_at FROM inventory_reports
  ON CONFLICT (request_id) DO NOTHING;

CREATE OR REPLACE FUNCTION reserve_inventory_request() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO inventory_report_requests(request_id, owner_id, created_at)
    VALUES (NEW.request_id, NEW.owner_id, NEW.created_at)
    ON CONFLICT (request_id) DO NOTHING;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER reserve_inventory_request
BEFORE INSERT ON inventory_reports
FOR EACH ROW EXECUTE FUNCTION reserve_inventory_request();
COMMIT;
