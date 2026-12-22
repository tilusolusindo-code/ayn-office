-- Synthetic-only PGlite rehearsal, never apply to staging or production.
CREATE SCHEMA IF NOT EXISTS ayn_gis_fixture;
REVOKE ALL ON SCHEMA ayn_gis_fixture FROM PUBLIC;

CREATE TABLE ayn_gis_fixture.boundary_version_events (
  workspace_id text NOT NULL CHECK (workspace_id ~ '^fixture-[a-z0-9-]{1,60}$'),
  dataset_id text NOT NULL CHECK (dataset_id ~ '^fixture-[a-z0-9-]{1,60}$'),
  version_id text NOT NULL CHECK (version_id ~ '^fixture-[a-z0-9-]{1,60}$'),
  seq smallint NOT NULL CHECK (seq BETWEEN 1 AND 4),
  previous_seq smallint,
  actor_mandate_id text NOT NULL REFERENCES ayn_office.mandates(id),
  actor_subject text NOT NULL REFERENCES ayn_office.identities(subject),
  recorded_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  envelope jsonb,
  decision_ref text CHECK (decision_ref ~ '^fixture-[a-z0-9-]{1,60}$'),
  PRIMARY KEY (workspace_id,dataset_id,version_id,seq),
  FOREIGN KEY (workspace_id,dataset_id,version_id,previous_seq)
    REFERENCES ayn_gis_fixture.boundary_version_events(workspace_id,dataset_id,version_id,seq),
  CHECK ((seq=1 AND previous_seq IS NULL AND envelope IS NOT NULL AND decision_ref IS NULL
          AND jsonb_typeof(envelope)='object')
      OR (seq>1 AND previous_seq IS NOT NULL AND previous_seq=seq-1 AND envelope IS NULL AND decision_ref IS NOT NULL))
);

CREATE ROLE ayn_gis_fixture_registrar NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
REVOKE ALL ON ayn_gis_fixture.boundary_version_events FROM PUBLIC;
GRANT USAGE ON SCHEMA ayn_gis_fixture,ayn_office TO ayn_gis_fixture_registrar;
GRANT SELECT ON ayn_office.identities,ayn_office.sessions,ayn_office.mandates,
  ayn_office.access_delegation_rules,ayn_office.active_mandates TO ayn_gis_fixture_registrar;
GRANT SELECT,INSERT ON ayn_gis_fixture.boundary_version_events TO ayn_gis_fixture_registrar;
GRANT EXECUTE ON FUNCTION ayn_office.epoch_seconds() TO ayn_gis_fixture_registrar;
-- IAM base tables have RLS; these read grants are for the disposable fixture only.
CREATE POLICY boundary_fixture_identity ON ayn_office.identities TO ayn_gis_fixture_registrar USING (true);
CREATE POLICY boundary_fixture_session ON ayn_office.sessions TO ayn_gis_fixture_registrar USING (true);
CREATE POLICY boundary_fixture_mandate ON ayn_office.mandates TO ayn_gis_fixture_registrar USING (true);
