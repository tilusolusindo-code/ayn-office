-- GIS Registry V3 exact selected-mandate read authorization prototype.
-- Disposable PostgreSQL 17.12 acceptance only; not a numbered migration.
-- No geometry is read or served by this function.
BEGIN;
SET LOCAL search_path=ayn_office,pg_catalog;

CREATE FUNCTION gis_can_read_dataset_version(
  p_workspace_id text,
  p_selected_mandate_id text,
  p_dataset_id uuid,
  p_version_id uuid
) RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=pg_catalog,ayn_office,pg_temp
SET row_security=on
AS $$
DECLARE
  actor record;
  locked_workspace text;
  allowed boolean:=false;
  old_workspace text:=current_setting('ayn.gis_read_workspace',true);
  old_dataset text:=current_setting('ayn.gis_read_dataset',true);
  old_version text:=current_setting('ayn.gis_read_version',true);
  old_mandate text:=current_setting('ayn.gis_read_mandate',true);
BEGIN
  IF p_workspace_id IS NULL OR p_selected_mandate_id IS NULL
     OR p_dataset_id IS NULL OR p_version_id IS NULL THEN
    RETURN false;
  END IF;

  -- Context is established by the definer, never trusted from caller-supplied GUCs.
  PERFORM set_config('ayn.gis_read_workspace',p_workspace_id,true);
  SELECT a.id,a.subject,a.workspace_id INTO actor
  FROM ayn_office.staging_actor(true) a
  WHERE a.id=p_selected_mandate_id AND a.workspace_id=p_workspace_id;
  IF NOT FOUND THEN
    PERFORM set_config('ayn.gis_read_workspace',coalesce(old_workspace,''),true);
    RETURN false;
  END IF;

  -- GIS grant/revoke/archive and G09 mandate lifecycle mutations serialize on
  -- this workspace row. Revalidate the exact selected active mandate afterward.
  SELECT w.id INTO locked_workspace
  FROM ayn_office.workspaces w
  WHERE w.id=p_workspace_id
  FOR SHARE;
  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM ayn_office.staging_actor(true) a
    WHERE a.id=actor.id AND a.subject=actor.subject
      AND a.workspace_id=p_workspace_id
  ) THEN
    PERFORM set_config('ayn.gis_read_workspace',coalesce(old_workspace,''),true);
    RETURN false;
  END IF;

  PERFORM set_config('ayn.gis_read_dataset',p_dataset_id::text,true);
  PERFORM set_config('ayn.gis_read_version',p_version_id::text,true);
  PERFORM set_config('ayn.gis_read_mandate',actor.id,true);

  SELECT EXISTS (
    SELECT 1
    FROM ayn_office.gis_datasets d
    JOIN ayn_office.gis_dataset_versions v
      ON v.workspace_id=d.workspace_id AND v.dataset_id=d.dataset_id
    WHERE d.workspace_id=p_workspace_id
      AND d.dataset_id=p_dataset_id
      AND v.version_id=p_version_id
      AND v.reuse_status IN ('permission_granted','open_license_verified')
      AND v.permitted_operations @> ARRAY['view_service']::text[]
      AND v.intended_operations @> ARRAY['view_service']::text[]
      AND EXISTS (
        SELECT 1 FROM ayn_office.gis_mandate_dataset_scope_events g
        WHERE g.workspace_id=p_workspace_id
          AND g.target_mandate_id=actor.id
          AND g.dataset_id=p_dataset_id AND g.version_id=p_version_id
          AND g.action='granted' AND g.scope_kind='all_features'
          AND NOT EXISTS (
            SELECT 1 FROM ayn_office.gis_mandate_dataset_scope_events r
            WHERE r.workspace_id=g.workspace_id AND r.action='revoked'
              AND r.grant_event_id=g.event_id
          )
      )
      AND EXISTS (
        SELECT 1 FROM ayn_office.gis_dataset_decisions approved
        WHERE approved.workspace_id=p_workspace_id
          AND approved.dataset_id=p_dataset_id AND approved.version_id=p_version_id
          AND approved.action='approved_for_uat' AND approved.decision_no=2
      )
      AND NOT EXISTS (
        SELECT 1 FROM ayn_office.gis_dataset_decisions archived
        WHERE archived.workspace_id=p_workspace_id
          AND archived.dataset_id=p_dataset_id
          AND archived.version_id IS NULL AND archived.action='archived'
      )
  ) INTO allowed;

  PERFORM set_config('ayn.gis_read_workspace',coalesce(old_workspace,''),true);
  PERFORM set_config('ayn.gis_read_dataset',coalesce(old_dataset,''),true);
  PERFORM set_config('ayn.gis_read_version',coalesce(old_version,''),true);
  PERFORM set_config('ayn.gis_read_mandate',coalesce(old_mandate,''),true);
  RETURN allowed;
END;
$$;

REVOKE ALL ON FUNCTION gis_can_read_dataset_version(text,text,uuid,uuid) FROM PUBLIC;
GRANT CREATE ON SCHEMA ayn_office TO ayn_gis_read_definer;
ALTER FUNCTION ayn_office.gis_can_read_dataset_version(text,text,uuid,uuid)
  OWNER TO ayn_gis_read_definer;
REVOKE CREATE ON SCHEMA ayn_office FROM ayn_gis_read_definer;
GRANT EXECUTE ON FUNCTION ayn_office.gis_can_read_dataset_version(text,text,uuid,uuid)
  TO ayn_staging_iam_agenda;

COMMIT;
