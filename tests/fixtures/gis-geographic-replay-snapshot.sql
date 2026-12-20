-- Derived-only synthetic statistics store. Apply after GIS ledger and registry
-- on disposable PGlite. No raw coordinates or electoral records are stored here.
CREATE TABLE ayn_gis_fixture.geographic_replay_snapshots (
  workspace_id text NOT NULL CHECK (workspace_id ~ '^fixture-[a-z0-9-]{1,60}$'),
  request_id text NOT NULL CHECK (request_id ~ '^[a-f0-9]{64}$'),
  from_wib date NOT NULL,
  until_wib date NOT NULL CHECK (from_wib < until_wib),
  facts_cutoff timestamptz NOT NULL,
  definition text NOT NULL CHECK (definition='fixture-activity-boundary-replay-v1'),
  fact_hash text NOT NULL CHECK (fact_hash ~ '^[a-f0-9]{64}$'),
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload)='object'),
  processed_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  PRIMARY KEY(workspace_id,request_id)
);
REVOKE ALL ON ayn_gis_fixture.geographic_replay_snapshots FROM PUBLIC;
GRANT SELECT,INSERT ON ayn_gis_fixture.geographic_replay_snapshots TO ayn_gis_fixture_registrar;
-- The replay service reads but cannot append, update, or delete source facts.
GRANT SELECT ON ayn_gis_fixture.location_facts TO ayn_gis_fixture_registrar;
