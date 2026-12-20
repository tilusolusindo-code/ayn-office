-- Local rehearsal only; not a managed migration or a stage/prod data source.
CREATE SCHEMA ayn_gis_fixture;
REVOKE ALL ON SCHEMA ayn_gis_fixture FROM PUBLIC;

CREATE TABLE ayn_gis_fixture.location_facts (
  workspace_id text NOT NULL CHECK (workspace_id ~ '^fixture-[a-z0-9-]{1,60}$'),
  source text NOT NULL CHECK (source IN ('pora','office_agenda','campaign')),
  activity_id text NOT NULL CHECK (activity_id ~ '^fixture-[a-z0-9-]{1,60}$'),
  revision integer NOT NULL CHECK (revision BETWEEN 1 AND 1000000),
  previous_revision integer,
  occurred_at_ms bigint NOT NULL,
  recorded_at_ms bigint NOT NULL CHECK (recorded_at_ms >= occurred_at_ms),
  source_ref text NOT NULL CHECK (source_ref ~ '^fixture-[a-z0-9-]{1,60}$'),
  precision_m integer CHECK (precision_m BETWEEN 1 AND 100000),
  location jsonb NOT NULL,
  correction_reason text CHECK (correction_reason IN ('coordinate','administrative_code','withheld','restored')),
  PRIMARY KEY (workspace_id,source,activity_id,revision),
  FOREIGN KEY (workspace_id,source,activity_id,previous_revision)
    REFERENCES ayn_gis_fixture.location_facts (workspace_id,source,activity_id,revision),
  CHECK ((revision=1 AND previous_revision IS NULL AND correction_reason IS NULL)
      OR (revision>1 AND previous_revision IS NOT NULL AND previous_revision=revision-1 AND correction_reason IS NOT NULL)),
  CHECK (jsonb_typeof(location)='object' AND (location->>'kind') IS NOT NULL AND
    ((location->>'kind'='recorded' AND precision_m IS NOT NULL) OR
     (location->>'kind'='missing' AND precision_m IS NULL)))
);
CREATE INDEX gis_fixture_location_period ON ayn_gis_fixture.location_facts(workspace_id,occurred_at_ms,recorded_at_ms);
CREATE ROLE ayn_gis_fixture_writer NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
REVOKE ALL ON ayn_gis_fixture.location_facts FROM PUBLIC;
GRANT USAGE ON SCHEMA ayn_gis_fixture TO ayn_gis_fixture_writer;
GRANT INSERT, SELECT ON ayn_gis_fixture.location_facts TO ayn_gis_fixture_writer;
