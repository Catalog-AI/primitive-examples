CREATE TABLE reports (
  id TEXT PRIMARY KEY NOT NULL,
  owner TEXT NOT NULL,
  stock INTEGER NOT NULL CHECK (stock BETWEEN 0 AND 10000),
  phase TEXT NOT NULL DEFAULT 'ready'
    CHECK (phase IN ('ready','unconfirmed','waiting','done','failed','revoked')),
  trials INTEGER NOT NULL DEFAULT 0,
  seed INTEGER NOT NULL DEFAULT 41,
  stockouts INTEGER NOT NULL DEFAULT 0,
  shortfall INTEGER NOT NULL DEFAULT 0,
  workspace TEXT,
  project TEXT,
  version TEXT,
  approved_until INTEGER,
  run_id TEXT UNIQUE,
  CHECK ((workspace IS NULL AND project IS NULL AND version IS NULL AND approved_until IS NULL)
      OR (workspace IS NOT NULL AND project IS NOT NULL AND version IS NOT NULL AND approved_until IS NOT NULL))
) STRICT;
