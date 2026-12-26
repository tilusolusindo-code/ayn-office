-- Isolated ACL/RLS smoke checks for GIS Registry V3.
-- Executed only against the disposable PostgreSQL 17.12 CI database.
BEGIN;
SET LOCAL ROLE ayn_staging_iam_agenda;

DO $gis_acl$
DECLARE
  table_name text;
  role_bypass boolean;
  role_super boolean;
  visible_rows bigint;
BEGIN
  SELECT rolbypassrls,rolsuper INTO role_bypass,role_super
  FROM pg_catalog.pg_roles WHERE rolname=current_user;
  IF role_bypass OR role_super THEN
    RAISE EXCEPTION 'Application role must not bypass RLS or be superuser';
  END IF;

  FOREACH table_name IN ARRAY ARRAY[
    'gis_datasets','gis_dataset_versions','gis_dataset_decisions',
    'gis_dataset_version_evidence','gis_mandate_dataset_scope_events'
  ] LOOP
    IF NOT has_table_privilege(current_user,'ayn_office.'||table_name,'SELECT') THEN
      RAISE EXCEPTION 'Application role lacks SELECT on %',table_name;
    END IF;
    IF has_table_privilege(current_user,'ayn_office.'||table_name,'INSERT')
       OR has_table_privilege(current_user,'ayn_office.'||table_name,'UPDATE')
       OR has_table_privilege(current_user,'ayn_office.'||table_name,'DELETE') THEN
      RAISE EXCEPTION 'Application role has direct write privilege on %',table_name;
    END IF;
    EXECUTE format('SELECT count(*) FROM ayn_office.%I',table_name) INTO visible_rows;
    IF visible_rows <> 0 THEN
      RAISE EXCEPTION 'RLS must fail closed without verified session context: % exposed % rows',table_name,visible_rows;
    END IF;
  END LOOP;

  IF has_function_privilege(current_user,'ayn_office.gis_require_registry_actor(text)','EXECUTE')
     OR has_function_privilege(current_user,'ayn_office.gis_require_registry_actor_pair(text,text)','EXECUTE')
     OR has_function_privilege(current_user,'ayn_office.gis_lock_command_request(text,uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'Private GIS helper function is executable by application role';
  END IF;

  IF NOT has_function_privilege(current_user,'ayn_office.gis_create_dataset(text,uuid,text,text,text,text,text,text,text)','EXECUTE')
     OR NOT has_function_privilege(current_user,'ayn_office.gis_grant_dataset_scope(text,uuid,uuid,text,uuid,uuid,text)','EXECUTE')
     OR NOT has_function_privilege(current_user,'ayn_office.gis_revoke_dataset_scope(text,uuid,uuid,uuid,text)','EXECUTE') THEN
    RAISE EXCEPTION 'Expected GIS command function grants are missing';
  END IF;
END;
$gis_acl$;

ROLLBACK;
