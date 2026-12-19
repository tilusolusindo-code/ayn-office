CREATE TABLE demo_seed_registry (
  seed_batch_id TEXT PRIMARY KEY NOT NULL,
  workspace_id TEXT NOT NULL,
  origin TEXT NOT NULL CHECK (origin='ayn-synthetic-v1'),
  epoch INTEGER NOT NULL CHECK (epoch>0)
) STRICT;

CREATE TABLE demo_operator_audit (
  id INTEGER PRIMARY KEY,
  seed_batch_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('seed','clean','restore')),
  occurred_at INTEGER NOT NULL
) STRICT;
