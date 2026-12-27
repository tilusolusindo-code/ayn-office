-- Disposable PostgreSQL 17.12 CI assertions for the proposal's definer roles.
-- The role and RLS DDL lives in database/postgres/proposals/gis_registry_v3_security_owners.sql.
BEGIN;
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
    WHERE member.rolname='ayn_gis_registry_definer'
       OR (granted.rolname='ayn_gis_registry_definer' AND (am.set_option OR am.inherit_option))
  ) THEN
    RAISE EXCEPTION 'GIS definer role must have no usable role memberships (an ADMIN-only creator grant is allowed)';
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
    WHERE member.rolname='ayn_gis_target_lookup_definer'
       OR (granted.rolname='ayn_gis_target_lookup_definer' AND (am.set_option OR am.inherit_option))
  ) THEN
    RAISE EXCEPTION 'Exact-target definer role must have no usable role memberships (an ADMIN-only creator grant is allowed)';
  END IF;
  IF pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid='ayn_office.gis_reject_history_mutation()'::regprocedure)) = 'ayn_gis_registry_definer' THEN
    RAISE EXCEPTION 'History mutation trigger must remain invoker-context';
  END IF;
END
$assert$;

COMMIT;
