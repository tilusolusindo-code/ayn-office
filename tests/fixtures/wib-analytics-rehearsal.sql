-- Disposable local test schema only. Not a database migration, grant or cloud resource.
CREATE SCHEMA ayn_analytics_rehearsal;
REVOKE ALL ON SCHEMA ayn_analytics_rehearsal FROM PUBLIC;

CREATE TABLE ayn_analytics_rehearsal.snapshots (
  workspace_id text NOT NULL CHECK (workspace_id ~ '^fixture-[a-z0-9-]{1,60}$'),
  business_date date NOT NULL CHECK (business_date >= DATE '2000-01-01' AND business_date < DATE '2100-01-01'),
  metric_version text NOT NULL CHECK (metric_version ~ '^v[1-9][0-9]{0,5}$'),
  window_from_ms bigint NOT NULL,
  window_to_ms bigint NOT NULL,
  captured_at_ms bigint NOT NULL,
  watermark_ms bigint NOT NULL,
  source_revision text NOT NULL CHECK (source_revision ~ '^fixture-[a-z0-9-]{1,60}$'),
  agenda_count int NOT NULL CHECK (agenda_count >= 0),
  PRIMARY KEY (workspace_id, business_date, metric_version),
  CHECK (window_to_ms = window_from_ms + 86400000),
  CHECK (window_to_ms <= watermark_ms AND watermark_ms <= captured_at_ms)
);

CREATE TABLE ayn_analytics_rehearsal.reports (
  workspace_id text NOT NULL,
  business_date date NOT NULL,
  metric_version text NOT NULL,
  published_at_ms bigint NOT NULL,
  PRIMARY KEY (workspace_id, business_date, metric_version),
  FOREIGN KEY (workspace_id, business_date, metric_version)
    REFERENCES ayn_analytics_rehearsal.snapshots (workspace_id, business_date, metric_version)
);
REVOKE ALL ON ALL TABLES IN SCHEMA ayn_analytics_rehearsal FROM PUBLIC;

CREATE ROLE ayn_analytics_rehearsal_writer NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
GRANT USAGE ON SCHEMA ayn_analytics_rehearsal TO ayn_analytics_rehearsal_writer;
GRANT SELECT, INSERT ON ALL TABLES IN SCHEMA ayn_analytics_rehearsal TO ayn_analytics_rehearsal_writer;

-- A manifest enumerates all expected synthetic rows for one closed WIB day.
-- The job role can reconcile the ledger, but cannot author completeness claims.
CREATE TABLE ayn_analytics_rehearsal.source_manifests (
  workspace_id text NOT NULL CHECK (workspace_id ~ '^fixture-[a-z0-9-]{1,60}$'),
  business_date date NOT NULL CHECK (business_date >= DATE '2000-01-01' AND business_date < DATE '2100-01-01'),
  revision int NOT NULL CHECK (revision BETWEEN 1 AND 1000000),
  announced_at_ms bigint NOT NULL,
  completed_through_ms bigint NOT NULL CHECK (completed_through_ms <= announced_at_ms),
  expected_ids jsonb NOT NULL CHECK (jsonb_typeof(expected_ids)='array' AND jsonb_array_length(expected_ids)<=1000),
  PRIMARY KEY (workspace_id,business_date,revision)
);

CREATE TABLE ayn_analytics_rehearsal.source_agenda_rows (
  workspace_id text NOT NULL,
  business_date date NOT NULL,
  revision int NOT NULL,
  agenda_id text NOT NULL CHECK (agenda_id ~ '^fixture-[a-z0-9-]{1,60}$'),
  starts_at_ms bigint NOT NULL,
  received_at_ms bigint NOT NULL,
  visibility text NOT NULL CHECK (visibility IN ('office','principal')),
  status text NOT NULL CHECK (status IN ('scheduled','cancelled')),
  PRIMARY KEY (workspace_id,business_date,revision,agenda_id),
  FOREIGN KEY (workspace_id,business_date,revision)
    REFERENCES ayn_analytics_rehearsal.source_manifests (workspace_id,business_date,revision)
);
REVOKE ALL ON ayn_analytics_rehearsal.source_manifests,ayn_analytics_rehearsal.source_agenda_rows FROM PUBLIC;
GRANT SELECT ON ayn_analytics_rehearsal.source_manifests,ayn_analytics_rehearsal.source_agenda_rows TO ayn_analytics_rehearsal_writer;
