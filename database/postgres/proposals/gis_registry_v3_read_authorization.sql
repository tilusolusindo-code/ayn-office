-- GIS Registry V3 exact selected-mandate read authorization prototype.
-- Disposable PostgreSQL 17.12 acceptance only; not a numbered migration.
-- No geometry is read or served by this function.
BEGIN;
SET LOCAL search_path=ayn_office,pg_catalog;

-- Separate read-only SECURITY DEFINER owner. It sees mandate ancestry only
-- inside one function call and registry rows only through exact transaction context.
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
CREATE POLICY gis_read_session ON ayn_office.sessions
  FOR SELECT TO ayn_gis_read_definer
  USING (
    subject=nullif(current_setting('ayn.subject',true),'')
    AND current_setting('ayn.session_token',true) ~ '^[0-9a-f]{64}
-- SECURITY DEFINER functions. The history-mutation trigger remains invoker.
GRANT CREATE ON SCHEMA ayn_office TO ayn_gis_target_lookup_definer;
ALTER FUNCTION ayn_office.gis_lookup_exact_target_chain(text,text)
  OWNER TO ayn_gis_target_lookup_definer;
REVOKE CREATE ON SCHEMA ayn_office FROM ayn_gis_target_lookup_definer;
GRANT EXECUTE ON FUNCTION ayn_office.gis_lookup_exact_target_chain(text,text)
  TO ayn_gis_registry_definer;

GRANT CREATE ON SCHEMA ayn_office TO ayn_gis_registry_definer;
ALTER FUNCTION ayn_office.gis_assert_mandate_workspace(text,text,text) OWNER TO ayn_gis_registry_definer;
ALTER FUNCTION ayn_office.gis_registry_insert_guard() OWNER TO ayn_gis_registry_definer;
ALTER FUNCTION ayn_office.gis_require_registry_actor(text) OWNER TO ayn_gis_registry_definer;
ALTER FUNCTION ayn_office.gis_lock_command_request(text,uuid) OWNER TO ayn_gis_registry_definer;
ALTER FUNCTION ayn_office.gis_create_dataset(text,uuid,text,text,text,text,text,text,text) OWNER TO ayn_gis_registry_definer;
ALTER FUNCTION ayn_office.gis_submit_dataset_version(text,uuid,uuid,uuid,text,date,text,text,text,text,text,text,timestamptz,timestamptz,text,text,text,text[],text[],text,date,date,text,text,integer,text,text,integer,text,text) OWNER TO ayn_gis_registry_definer;
ALTER FUNCTION ayn_office.gis_record_dataset_version_evidence(text,uuid,uuid,text,uuid,text,text,text,text) OWNER TO ayn_gis_registry_definer;
ALTER FUNCTION ayn_office.gis_decide_dataset_version(text,uuid,uuid,uuid,text,text,jsonb) OWNER TO ayn_gis_registry_definer;
ALTER FUNCTION ayn_office.gis_archive_dataset(text,uuid,uuid,text) OWNER TO ayn_gis_registry_definer;
ALTER FUNCTION ayn_office.gis_require_registry_actor_pair(text,text) OWNER TO ayn_gis_registry_definer;
ALTER FUNCTION ayn_office.gis_grant_dataset_scope(text,uuid,uuid,text,uuid,uuid,text) OWNER TO ayn_gis_registry_definer;
ALTER FUNCTION ayn_office.gis_revoke_dataset_scope(text,uuid,uuid,uuid,text) OWNER TO ayn_gis_registry_definer;
GRANT EXECUTE ON FUNCTION
  ayn_office.gis_assert_mandate_workspace(text,text,text),
  ayn_office.gis_registry_insert_guard(),
  ayn_office.gis_require_registry_actor(text),
  ayn_office.gis_lock_command_request(text,uuid),
  ayn_office.gis_create_dataset(text,uuid,text,text,text,text,text,text,text),
  ayn_office.gis_submit_dataset_version(text,uuid,uuid,uuid,text,date,text,text,text,text,text,text,timestamptz,timestamptz,text,text,text,text[],text[],text,date,date,text,text,integer,text,text,integer,text,text),
  ayn_office.gis_record_dataset_version_evidence(text,uuid,uuid,text,uuid,text,text,text,text),
  ayn_office.gis_decide_dataset_version(text,uuid,uuid,uuid,text,text,jsonb),
  ayn_office.gis_archive_dataset(text,uuid,uuid,text),
  ayn_office.gis_require_registry_actor_pair(text,text),
  ayn_office.gis_grant_dataset_scope(text,uuid,uuid,text,uuid,uuid,text),
  ayn_office.gis_revoke_dataset_scope(text,uuid,uuid,uuid,text)
TO ayn_gis_registry_definer;

REVOKE CREATE ON SCHEMA ayn_office FROM ayn_gis_registry_definer;

DO $assert$
DECLARE r record; n integer := 0;
BEGIN
  SELECT rolsuper,rolbypassrls,rolcanlogin INTO r
  FROM pg_catalog.pg_roles WHERE rolname='ayn_gis_registry_definer';
  IF r.rolsuper OR r.rolbypassrls OR r.rolcanlogin THEN
    RAISE EXCEPTION 'GIS definer role must be NOLOGIN, NOSUPERUSER, NOBYPASSRLS';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_auth_members am
    JOIN pg_catalog.pg_roles granted ON granted.oid=am.roleid
    JOIN pg_catalog.pg_roles member ON member.oid=am.member
    WHERE granted.rolname='ayn_gis_registry_definer'
       OR member.rolname='ayn_gis_registry_definer'
  ) THEN
    RAISE EXCEPTION 'GIS definer role must have no role memberships';
  END IF;
  FOR r IN
    SELECT p.proname,pg_get_userbyid(p.proowner) AS owner,
           p.prosecdef,p.proconfig
    FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace ns ON ns.oid=p.pronamespace
    WHERE ns.nspname='ayn_office'
      AND p.proname IN (
        'gis_assert_mandate_workspace','gis_registry_insert_guard',
        'gis_require_registry_actor','gis_lock_command_request',
        'gis_create_dataset','gis_submit_dataset_version',
        'gis_record_dataset_version_evidence','gis_decide_dataset_version',
        'gis_archive_dataset','gis_require_registry_actor_pair',
        'gis_grant_dataset_scope','gis_revoke_dataset_scope'
      )
  LOOP
    IF r.owner <> 'ayn_gis_registry_definer' OR NOT r.prosecdef THEN
      RAISE EXCEPTION 'Unexpected GIS definer owner/security flag for %: % / %',r.proname,r.owner,r.prosecdef;
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM unnest(coalesce(r.proconfig,ARRAY[]::text[])) cfg
      WHERE cfg LIKE 'search_path=pg_catalog%'
    ) THEN
      RAISE EXCEPTION 'Missing pinned pg_catalog search_path for %',r.proname;
    END IF;
    n := n+1;
  END LOOP;
  IF n <> 12 THEN RAISE EXCEPTION 'Expected 12 registry-owned SECURITY DEFINER functions; found %',n; END IF;
  IF pg_get_userbyid((
      SELECT proowner FROM pg_catalog.pg_proc
      WHERE oid='ayn_office.gis_lookup_exact_target_chain(text,text)'::regprocedure
    )) <> 'ayn_gis_target_lookup_definer' THEN
    RAISE EXCEPTION 'Exact-target chain helper must have its dedicated owner';
  END IF;
  IF has_function_privilege('ayn_staging_iam_agenda',
      'ayn_office.gis_lookup_exact_target_chain(text,text)','EXECUTE') THEN
    RAISE EXCEPTION 'Application role must not execute exact-target chain helper';
  END IF;
  IF has_function_privilege('ayn_gis_registry_definer',
      'ayn_office.gis_lookup_exact_target_chain(text,text)','EXECUTE')=false THEN
    RAISE EXCEPTION 'GIS command definer must be able to call exact-target helper';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_auth_members am
    JOIN pg_catalog.pg_roles granted ON granted.oid=am.roleid
    JOIN pg_catalog.pg_roles member ON member.oid=am.member
    WHERE granted.rolname='ayn_gis_target_lookup_definer'
       OR member.rolname='ayn_gis_target_lookup_definer'
  ) THEN
    RAISE EXCEPTION 'Exact-target definer role must have no role memberships';
  END IF;
  IF pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid='ayn_office.gis_reject_history_mutation()'::regprocedure)) = 'ayn_gis_registry_definer' THEN
    RAISE EXCEPTION 'History mutation trigger must remain invoker-context';
  END IF;
END
$assert$;

COMMIT;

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
