-- Local G08 rehearsal only. This store keeps screened synthetic area releases,
-- never source microdata, raw small cells, or recorded-activity projections.
CREATE TABLE ayn_gis_fixture.area_aggregate_releases (
  workspace_id text NOT NULL CHECK (workspace_id ~ '^fixture-[a-z0-9-]{1,60}$'),
  layer text NOT NULL CHECK (layer IN ('registered_electors','polling_places','population')),
  release_id text NOT NULL CHECK (release_id ~ '^fixture-[a-z0-9-]{1,60}$'),
  version_id text NOT NULL CHECK (version_id ~ '^fixture-[a-z0-9-]{1,60}$'),
  dataset_id text NOT NULL CHECK (dataset_id ~ '^fixture-[a-z0-9-]{1,60}$'),
  boundary_seq smallint NOT NULL DEFAULT 3 CHECK (boundary_seq=3),
  approved_by text NOT NULL REFERENCES ayn_office.mandates(id),
  stored_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  screened jsonb NOT NULL CHECK (jsonb_typeof(screened)='object'),
  PRIMARY KEY(workspace_id,layer,release_id),
  FOREIGN KEY(workspace_id,dataset_id,version_id,boundary_seq)
    REFERENCES ayn_gis_fixture.boundary_version_events(workspace_id,dataset_id,version_id,seq)
);
REVOKE ALL ON ayn_gis_fixture.area_aggregate_releases FROM PUBLIC;
GRANT SELECT,INSERT ON ayn_gis_fixture.area_aggregate_releases TO ayn_gis_fixture_registrar;
