-- GIS Registry V3 exact selected-mandate read authorization prototype.
-- Disposable PostgreSQL 17.12 acceptance only; not a numbered migration.
-- No geometry is read or served by this function.
BEGIN;
SET LOCAL search_path=ayn_office,pg_catalog;

-- Dedicated read-only SECURITY DEFINER owner. It is not a member of either
-- command-definer role and has no write privilege on GIS registry tables.
CREATE ROLE ayn_gis_read_definer
  NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
GRANT USAGE ON SCHEMA ayn_office TO ayn_gis_read_definer;
GRANT EXECUTE ON FUNCTION ayn_office.epoch_seconds(),
  ayn_office.verified_staging_subject(),
  ayn_office.staging_actor(boolean)
TO ayn_gis_read_definer;
GRANT SELECT ON ayn_office.sessions, ayn_office.mandates,
  ayn_office.active_mandates, ayn_office.access_delegation_rules
TO ayn_gis_read_definer;

-- The definer can validate only the session identified by the authenticated
-- subject/token GUCs and only mandates in the requested workspace.
CREATE POLICY gis_read_session ON ayn_office.sessions
  FOR SELECT TO ayn_gis_read_definer
  USING (
    subject=nullif(current_setting('ayn.subject',true),'')
    AND current_setting('ayn.session_token',true) ~ '^[0-9a-f]{64}$'
    AND id_hash=encode(sha256(convert_to(current_setting('ayn.session_token',true),'UTF8')),'hex')
  );
CREATE POLICY gis_read_mandate_chain ON ayn_office.mandates
  FOR SELECT TO ayn_gis_read_definer
  USING (workspace_id=nullif(current_setting('ayn.gis_read_workspace',true),''));

GRANT SELECT ON ayn_office.workspaces TO ayn_gis_read_definer;
GRANT UPDATE (id) ON ayn_office.workspaces TO ayn_gis_read_definer;
CREATE POLICY gis_read_workspace_select ON ayn_office.workspaces
  FOR SELECT TO ayn_gis_read_definer
  USING (
    id=nullif(current_setting('ayn.gis_read_workspace',true),'')
    AND EXISTS (SELECT 1 FROM ayn_office.staging_actor(true) a WHERE a.workspace_id=workspaces.id)
  );
CREATE POLICY gis_read_workspace_lock ON ayn_office.workspaces
  FOR UPDATE TO ayn_gis_read_definer
  USING (
    id=nullif(current_setting('ayn.gis_read_workspace',true),'')
    AND EXISTS (SELECT 1 FROM ayn_office.staging_actor(true) a WHERE a.workspace_id=workspaces.id)
  ) WITH CHECK (false);

GRANT SELECT ON ayn_office.gis_datasets, ayn_office.gis_dataset_versions,
  ayn_office.gis_dataset_decisions, ayn_office.gis_mandate_dataset_scope_events
TO ayn_gis_read_definer;
CREATE POLICY gis_read_dataset_exact ON ayn_office.gis_datasets
  FOR SELECT TO ayn_gis_read_definer
  USING (
    workspace_id=nullif(current_setting('ayn.gis_read_workspace',true),'')
    AND dataset_id::text=nullif(current_setting('ayn.gis_read_dataset',true),'')
  );
CREATE POLICY gis_read_version_exact ON ayn_office.gis_dataset_versions
  FOR SELECT TO ayn_gis_read_definer
  USING (
    workspace_id=nullif(current_setting('ayn.gis_read_workspace',true),'')
    AND dataset_id::text=nullif(current_setting('ayn.gis_read_dataset',true),'')
    AND version_id::text=nullif(current_setting('ayn.gis_read_version',true),'')
  );
CREATE POLICY gis_read_decision_exact ON ayn_office.gis_dataset_decisions
  FOR SELECT TO ayn_gis_read_definer
  USING (
    workspace_id=nullif(current_setting('ayn.gis_read_workspace',true),'')
    AND dataset_id::text=nullif(current_setting('ayn.gis_read_dataset',true),'')
    AND (version_id::text=nullif(current_setting('ayn.gis_read_version',true),'')
      OR (version_id IS NULL AND action='archived'))
  );
CREATE POLICY gis_read_scope_exact ON ayn_office.gis_mandate_dataset_scope_events
  FOR SELECT TO ayn_gis_read_definer
  USING (
    workspace_id=nullif(current_setting('ayn.gis_read_workspace',true),'')
    AND dataset_id::text=nullif(current_setting('ayn.gis_read_dataset',true),'')
    AND version_id::text=nullif(current_setting('ayn.gis_read_version',true),'')
    AND target_mandate_id=nullif(current_setting('ayn.gis_read_mandate',true),'')
  );

CREATE POLICY gis_read_mandate_chain ON ayn_office.mandates
  FOR SELECT TO ayn_gis_read_definer
  USING (workspace_id=nullif(current_setting('ayn.gis_read_workspace',true),''));
GRANT SELECT ON ayn_office.workspaces TO ayn_gis_read_definer;
GRANT UPDATE (id) ON ayn_office.workspaces TO ayn_gis_read_definer;
CREATE POLICY gis_read_workspace_select ON ayn_office.workspaces
  FOR SELECT TO ayn_gis_read_definer
  USING (
    id=nullif(current_setting('ayn.gis_read_workspace',true),'')
    AND EXISTS (SELECT 1 FROM ayn_office.staging_actor(true) a WHERE a.workspace_id=workspaces.id)
  );
CREATE POLICY gis_read_workspace_lock ON ayn_office.workspaces
  FOR UPDATE TO ayn_gis_read_definer
  USING (
    id=nullif(current_setting('ayn.gis_read_workspace',true),'')
    AND EXISTS (SELECT 1 FROM ayn_office.staging_actor(true) a WHERE a.workspace_id=workspaces.id)
  ) WITH CHECK (false);
GRANT SELECT ON ayn_office.gis_datasets, ayn_office.gis_dataset_versions,
  ayn_office.gis_dataset_decisions, ayn_office.gis_mandate_dataset_scope_events
TO ayn_gis_read_definer;
CREATE POLICY gis_read_dataset_exact ON ayn_office.gis_datasets
  FOR SELECT TO ayn_gis_read_definer
  USING (
    workspace_id=nullif(current_setting('ayn.gis_read_workspace',true),'')
    AND dataset_id::text=nullif(current_setting('ayn.gis_read_dataset',true),'')
  );
CREATE POLICY gis_read_version_exact ON ayn_office.gis_dataset_versions
  FOR SELECT TO ayn_gis_read_definer
  USING (
    workspace_id=nullif(current_setting('ayn.gis_read_workspace',true),'')
    AND dataset_id::text=nullif(current_setting('ayn.gis_read_dataset',true),'')
    AND version_id::text=nullif(current_setting('ayn.gis_read_version',true),'')
  );
CREATE POLICY gis_read_decision_exact ON ayn_office.gis_dataset_decisions
  FOR SELECT TO ayn_gis_read_definer
  USING (
    workspace_id=nullif(current_setting('ayn.gis_read_workspace',true),'')
    AND dataset_id::text=nullif(current_setting('ayn.gis_read_dataset',true),'')
    AND (version_id::text=nullif(current_setting('ayn.gis_read_version',true),'')
      OR (version_id IS NULL AND action='archived'))
  );
CREATE POLICY gis_read_scope_exact ON ayn_office.gis_mandate_dataset_scope_events
  FOR SELECT TO ayn_gis_read_definer
  USING (
    workspace_id=nullif(current_setting('ayn.gis_read_workspace',true),'')
    AND dataset_id::text=nullif(current_setting('ayn.gis_read_dataset',true),'')
    AND version_id::text=nullif(current_setting('ayn.gis_read_version',true),'')
    AND target_mandate_id=nullif(current_setting('ayn.gis_read_mandate',true),'')
  );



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
