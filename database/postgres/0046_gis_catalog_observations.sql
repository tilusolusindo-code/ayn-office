BEGIN;
SET LOCAL search_path=ayn_office,pg_catalog;

-- Native retained observations of the current authorized catalog counts. They
-- do not claim source revisions, point history, or an official boundary.
CREATE TABLE gis_catalog_observations (
  workspace_id text NOT NULL REFERENCES workspaces(id),
  id uuid NOT NULL,
  mandate_id text NOT NULL REFERENCES mandates(id),
  from_ms bigint NOT NULL,
  until_ms bigint NOT NULL,
  captured_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  cells jsonb NOT NULL CHECK (jsonb_typeof(cells)='array' AND jsonb_array_length(cells)=3),
  PRIMARY KEY(workspace_id,id)
);
ALTER TABLE gis_catalog_observations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON gis_catalog_observations FROM PUBLIC;
GRANT SELECT ON gis_catalog_observations TO ayn_staging_iam_agenda;
GRANT INSERT(workspace_id,id,mandate_id,from_ms,until_ms) ON gis_catalog_observations TO ayn_staging_iam_agenda;
CREATE POLICY gis_catalog_observation_read ON gis_catalog_observations FOR SELECT
  TO ayn_staging_iam_agenda USING (
    EXISTS(SELECT 1 FROM staging_actor() m WHERE m.workspace_id=gis_catalog_observations.workspace_id
      AND m.role IN ('owner','assistant') AND m.event_id IS NULL AND m.division_id IS NULL)
  );
CREATE POLICY gis_catalog_observation_append ON gis_catalog_observations FOR INSERT
  TO ayn_staging_iam_agenda WITH CHECK (
    EXISTS(SELECT 1 FROM staging_actor() m WHERE m.workspace_id=gis_catalog_observations.workspace_id
      AND m.id=gis_catalog_observations.mandate_id AND m.role IN ('owner','assistant')
      AND m.event_id IS NULL AND m.division_id IS NULL)
  );

-- Even a direct role INSERT can neither provide aggregate values nor forge
-- the capture time. Source reads still run under the caller's native RLS.
CREATE FUNCTION derive_gis_catalog_observation() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,ayn_office,pg_temp AS $$
DECLARE actor_email text;
BEGIN
  SELECT i.email INTO actor_email FROM staging_actor() m JOIN identities i ON i.subject=m.subject
  WHERE m.workspace_id=NEW.workspace_id AND m.id=NEW.mandate_id AND m.role IN ('owner','assistant')
    AND m.event_id IS NULL AND m.division_id IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Catalog observation scope unavailable'; END IF;
  SELECT jsonb_agg(jsonb_build_object('catalogId',c.catalog_id,'poraEvents',c.pora_events,'officeAgenda',c.office_agenda)
    ORDER BY c.catalog_id) INTO NEW.cells
  FROM gis_catalog_activity_counts(NEW.workspace_id,NEW.mandate_id,actor_email,NEW.from_ms,NEW.until_ms) c;
  IF NEW.cells IS NULL THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid catalog observation range'; END IF;
  NEW.captured_at:=statement_timestamp();
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION derive_gis_catalog_observation() FROM PUBLIC;
CREATE TRIGGER derive_gis_catalog_observation BEFORE INSERT ON gis_catalog_observations
  FOR EACH ROW EXECUTE FUNCTION derive_gis_catalog_observation();

COMMIT;
