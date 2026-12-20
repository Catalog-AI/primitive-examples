-- One Primitive project and environment per inbox. A completion can arrive
-- before the submission response, so run_id is intentionally not a foreign key.
CREATE TABLE inventory_completions (
  event_id text PRIMARY KEY CHECK (event_id ~ '^evt_[0-9]{1,20}$'),
  run_id text UNIQUE NOT NULL CHECK (run_id ~ '^run_[0-9a-f]{32}$'),
  status text NOT NULL CHECK (status IN ('succeeded', 'failed', 'timed_out', 'cancelled')),
  occurred_at timestamptz NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX inventory_completions_by_age ON inventory_completions(received_at);
