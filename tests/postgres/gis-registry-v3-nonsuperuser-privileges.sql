-- GIS Registry V3 ownership/privilege acceptance for a NON-SUPERUSER migration executor.
-- Run as a harness superuser AFTER the baseline and the six V3 proposals were applied by :executor.
-- Usage: psql -v ON_ERROR_STOP=1 -v executor=ayn_migrator -f this-file
-- Disposable database only. Creates and drops one LOGIN probe role that stands in for the runtime application login.
\set ON_ERROR_STOP on
BEGIN;
CREATE ROLE ayn_gis_probe_runtime LOGIN NOSUPERUSER NOCREATEROLE NOCREATEDB NOBYPASSRLS;
GRANT ayn_staging_iam_agenda TO ayn_gis_probe_runtime; -- same shape as the real runtime login (member of the app group)

SELECT set_config('gis.executor',:'executor',true);
DO $assert$
DECLARE
  executor text := current_setting('gis.executor');
  r record; n int; probe text := 'ayn_gis_probe_runtime';
  definers text[] := ARRAY['ayn_gis_registry_definer','ayn_gis_target_lookup_definer','ayn_gis_read_definer','ayn_gis_ingest_definer'];
  d text;
BEGIN
  -- 1. The executor is genuinely not a superuser (otherwise nothing below proves anything).
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=executor AND (rolsuper OR rolbypassrls)) THEN
    RAISE EXCEPTION 'executor % must be NOSUPERUSER NOBYPASSRLS for this acceptance',executor;
  END IF;

  -- 2. Definer roles: hardened attributes, member of nothing, and no SET/INHERIT path from anyone (executor included).
  FOREACH d IN ARRAY definers LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname=d AND NOT rolcanlogin AND NOT rolsuper AND NOT rolbypassrls
        AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolinherit AND NOT rolreplication) THEN
      RAISE EXCEPTION 'definer % has unexpected attributes',d;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_auth_members am JOIN pg_roles m ON m.oid=am.member WHERE m.rolname=d) THEN
      RAISE EXCEPTION 'definer % must not be a member of any role',d;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_auth_members am JOIN pg_roles g ON g.oid=am.roleid
        WHERE g.rolname=d AND (am.set_option OR am.inherit_option)) THEN
      RAISE EXCEPTION 'a lingering SET/INHERIT membership to % remains (temporary migration membership was not revoked)',d;
    END IF;
    IF pg_has_role(executor,d,'SET') OR pg_has_role(executor,d,'USAGE') THEN
      RAISE EXCEPTION 'executor % can still SET ROLE / inherit % after migration',executor,d;
    END IF;
    IF pg_has_role(probe,d,'MEMBER') OR pg_has_role(probe,d,'SET') THEN
      RAISE EXCEPTION 'runtime login can reach definer %',d;
    END IF;
  END LOOP;
  IF pg_has_role(probe,executor,'MEMBER') OR pg_has_role(probe,executor,'SET') THEN
    RAISE EXCEPTION 'runtime login can reach the migration executor';
  END IF;

  -- 3. Ownership map: exactly 16 SECURITY DEFINER functions with the designed owners; trigger functions stay invoker/executor-owned.
  FOR r IN SELECT * FROM (VALUES
    ('gis_assert_mandate_workspace','ayn_gis_registry_definer'),('gis_registry_insert_guard','ayn_gis_registry_definer'),
    ('gis_require_registry_actor','ayn_gis_registry_definer'),('gis_lock_command_request','ayn_gis_registry_definer'),
    ('gis_create_dataset','ayn_gis_registry_definer'),('gis_submit_dataset_version','ayn_gis_registry_definer'),
    ('gis_record_dataset_version_evidence','ayn_gis_registry_definer'),('gis_decide_dataset_version','ayn_gis_registry_definer'),
    ('gis_archive_dataset','ayn_gis_registry_definer'),('gis_require_registry_actor_pair','ayn_gis_registry_definer'),
    ('gis_grant_dataset_scope','ayn_gis_registry_definer'),('gis_revoke_dataset_scope','ayn_gis_registry_definer'),
    ('gis_lookup_exact_target_chain','ayn_gis_target_lookup_definer'),
    ('gis_can_read_dataset_version','ayn_gis_read_definer'),('gis_read_geometry_payload','ayn_gis_read_definer'),
    ('gis_store_geometry_payload','ayn_gis_ingest_definer')) AS t(fn,owner)
  LOOP
    SELECT count(*) INTO n FROM pg_proc p JOIN pg_namespace s ON s.oid=p.pronamespace
     WHERE s.nspname='ayn_office' AND p.proname=r.fn AND p.prosecdef AND pg_get_userbyid(p.proowner)=r.owner
       AND p.proconfig IS NOT NULL AND EXISTS (SELECT 1 FROM unnest(p.proconfig) c WHERE c LIKE 'search_path=pg\_catalog%')
       AND NOT EXISTS (SELECT 1 FROM unnest(p.proconfig) c WHERE c ~ '(^|[ ,=])public([ ,]|$)');
    IF n<>1 THEN RAISE EXCEPTION 'function % must be SECURITY DEFINER owned by % with a pinned search_path (found %)',r.fn,r.owner,n; END IF;
  END LOOP;
  SELECT count(*) INTO n FROM pg_proc p JOIN pg_namespace s ON s.oid=p.pronamespace
   WHERE s.nspname='ayn_office' AND p.proname LIKE 'gis\_%' AND p.prosecdef;
  IF n<>16 THEN RAISE EXCEPTION 'expected exactly 16 SECURITY DEFINER gis_ functions, found %',n; END IF;
  SELECT count(*) INTO n FROM pg_proc p JOIN pg_namespace s ON s.oid=p.pronamespace
   WHERE s.nspname='ayn_office' AND p.proname IN ('gis_reject_history_mutation','gis_reject_geometry_payload_mutation','gis_reject_geometry_audit_mutation')
     AND NOT p.prosecdef AND pg_get_userbyid(p.proowner)=executor;
  IF n<>3 THEN RAISE EXCEPTION 'history-mutation trigger functions must stay invoker-context and executor-owned'; END IF;

  -- 4. EXECUTE grantees are exactly the designed set; never PUBLIC/anon/authenticated/service_role.
  FOR r IN SELECT p.proname,
      (SELECT string_agg(coalesce(nullif(a.grantee,0)::regrole::text,'PUBLIC'),',' ORDER BY coalesce(nullif(a.grantee,0)::regrole::text,'PUBLIC'))
         FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.privilege_type='EXECUTE') AS grantees,
      pg_get_userbyid(p.proowner) AS owner, p.proname AS fn
    FROM pg_proc p JOIN pg_namespace s ON s.oid=p.pronamespace
   WHERE s.nspname='ayn_office' AND p.proname LIKE 'gis\_%' AND p.proname<>'gis_catalog_activity_counts'
  LOOP
    IF r.grantees ~ '(^|,)(PUBLIC|anon|authenticated|service_role)(,|$)' THEN RAISE EXCEPTION '% grants EXECUTE too widely: %',r.fn,r.grantees; END IF;
  END LOOP;
  FOR r IN SELECT * FROM (VALUES
    ('gis_create_dataset',true),('gis_submit_dataset_version',true),('gis_record_dataset_version_evidence',true),
    ('gis_decide_dataset_version',true),('gis_archive_dataset',true),('gis_grant_dataset_scope',true),('gis_revoke_dataset_scope',true),
    ('gis_can_read_dataset_version',true),('gis_read_geometry_payload',true),('gis_store_geometry_payload',true),
    ('gis_assert_mandate_workspace',false),('gis_registry_insert_guard',false),('gis_require_registry_actor',false),
    ('gis_lock_command_request',false),('gis_require_registry_actor_pair',false),('gis_lookup_exact_target_chain',false),
    ('gis_reject_history_mutation',false),('gis_reject_geometry_payload_mutation',false),('gis_reject_geometry_audit_mutation',false)
  ) AS t(fn,app_callable)
  LOOP
    SELECT count(*) INTO n FROM pg_proc p JOIN pg_namespace s ON s.oid=p.pronamespace
     WHERE s.nspname='ayn_office' AND p.proname=r.fn AND has_function_privilege(probe,p.oid,'EXECUTE')=r.app_callable;
    IF n<>1 THEN RAISE EXCEPTION 'runtime login EXECUTE on % must be %',r.fn,r.app_callable; END IF;
  END LOOP;

  -- 5. Runtime login has no direct table access to V3 tables (everything goes through the functions); RLS on everywhere.
  FOR r IN SELECT c.oid, c.relname, c.relrowsecurity, c.relforcerowsecurity FROM pg_class c JOIN pg_namespace s ON s.oid=c.relnamespace
    WHERE s.nspname='ayn_office' AND c.relkind='r' AND c.relname IN ('gis_datasets','gis_dataset_versions','gis_dataset_decisions',
      'gis_dataset_version_evidence','gis_mandate_dataset_scope_events','gis_dataset_geometry_payloads','gis_geometry_access_audit')
  LOOP
    IF NOT r.relrowsecurity THEN RAISE EXCEPTION 'RLS disabled on %',r.relname; END IF;
    IF has_table_privilege(probe,r.oid,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') THEN
      RAISE EXCEPTION 'runtime login must not hold write privileges on %',r.relname;
    END IF;
    IF r.relname IN ('gis_dataset_geometry_payloads','gis_geometry_access_audit')
       AND (has_table_privilege(probe,r.oid,'SELECT') OR NOT r.relforcerowsecurity) THEN
      RAISE EXCEPTION '% must be FORCE RLS with no direct runtime SELECT',r.relname;
    END IF;
  END LOOP;
  SELECT count(*) INTO n FROM pg_class c JOIN pg_namespace s ON s.oid=c.relnamespace
   WHERE s.nspname='ayn_office' AND c.relkind='r' AND c.relname LIKE 'gis\_%' AND c.relname<>'gis_catalog_observations' AND NOT c.relrowsecurity;
  IF n<>0 THEN RAISE EXCEPTION 'every V3 table must have RLS enabled'; END IF;
END
$assert$;

-- 6. SET ROLE is actually refused (not just reported by catalog helpers).
SET LOCAL SESSION AUTHORIZATION ayn_gis_probe_runtime; -- SET ROLE is checked against the session user, so impersonate the login itself
DO $deny$
DECLARE d text;
BEGIN
  FOREACH d IN ARRAY ARRAY['ayn_gis_registry_definer','ayn_gis_target_lookup_definer','ayn_gis_read_definer','ayn_gis_ingest_definer',current_setting('gis.executor')] LOOP
    BEGIN
      EXECUTE format('SET LOCAL ROLE %I',d);
      RAISE EXCEPTION 'runtime login was able to SET ROLE %',d;
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
  END LOOP;
END
$deny$;
RESET SESSION AUTHORIZATION;
ROLLBACK; -- removes the probe role; nothing persists
\echo PASS: non-superuser ownership/privilege acceptance (16 SECURITY DEFINER owners, no lingering SET, runtime cannot SET ROLE)
