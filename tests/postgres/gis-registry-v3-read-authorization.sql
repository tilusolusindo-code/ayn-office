-- Exact selected-mandate, workspace, dataset, version and grant read authorization.
-- Disposable PostgreSQL 17.12 only. Run after shared concurrency setup.
BEGIN;

DO $read_owner_assert$
BEGIN
  IF pg_get_userbyid((SELECT proowner FROM pg_catalog.pg_proc WHERE oid='ayn_office.gis_can_read_dataset_version(text,text,uuid,uuid)'::regprocedure)) <> 'ayn_gis_read_definer' THEN
    RAISE EXCEPTION 'GIS read authorization function must have its dedicated read-only owner';
  END IF;
  IF has_function_privilege('ayn_gis_read_definer','ayn_office.gis_grant_dataset_scope(text,uuid,uuid,text,uuid,uuid,text)','EXECUTE') THEN
    RAISE EXCEPTION 'GIS read definer must not execute grant commands';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_roles
    WHERE rolname='ayn_gis_read_definer'
      AND NOT rolcanlogin AND NOT rolsuper AND NOT rolbypassrls
      AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolinherit
  ) THEN
    RAISE EXCEPTION 'GIS read definer must be a non-login, least-privilege role';
  END IF;
  IF pg_catalog.pg_has_role('ayn_staging_iam_agenda','ayn_gis_read_definer','MEMBER') THEN
    RAISE EXCEPTION 'Worker role must not be able to SET ROLE to GIS read definer';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_auth_members am
    JOIN pg_catalog.pg_roles granted ON granted.oid=am.roleid
    JOIN pg_catalog.pg_roles member ON member.oid=am.member
    WHERE member.rolname='ayn_gis_read_definer'
       OR (granted.rolname='ayn_gis_read_definer' AND (am.set_option OR am.inherit_option))
  ) THEN
    RAISE EXCEPTION 'GIS read definer must have no usable role memberships (an ADMIN-only creator grant is allowed)';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='ayn_office'
      AND c.relname IN ('gis_datasets','gis_dataset_versions','gis_dataset_decisions','gis_mandate_dataset_scope_events')
      AND pg_catalog.pg_get_userbyid(c.relowner)='ayn_gis_read_definer'
  ) THEN
    RAISE EXCEPTION 'GIS read definer must not own registry tables';
  END IF;
  IF has_table_privilege('ayn_gis_read_definer','ayn_office.gis_datasets','INSERT')
     OR has_table_privilege('ayn_gis_read_definer','ayn_office.gis_datasets','UPDATE')
     OR has_table_privilege('ayn_gis_read_definer','ayn_office.gis_datasets','DELETE')
     OR has_table_privilege('ayn_gis_read_definer','ayn_office.gis_dataset_versions','INSERT')
     OR has_table_privilege('ayn_gis_read_definer','ayn_office.gis_dataset_versions','UPDATE')
     OR has_table_privilege('ayn_gis_read_definer','ayn_office.gis_dataset_versions','DELETE') THEN
    RAISE EXCEPTION 'GIS read definer must not have registry write privileges';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_proc p,
         LATERAL pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) acl
    WHERE p.oid='ayn_office.gis_can_read_dataset_version(text,text,uuid,uuid)'::regprocedure
      AND acl.grantee=0 AND acl.privilege_type='EXECUTE'
  ) OR NOT has_function_privilege(
    'ayn_staging_iam_agenda',
    'ayn_office.gis_can_read_dataset_version(text,text,uuid,uuid)',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'Read authorization function EXECUTE ACL is not least-privilege';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_proc p
    WHERE p.oid='ayn_office.gis_can_read_dataset_version(text,text,uuid,uuid)'::regprocedure
      AND p.prosecdef
      AND 'row_security=on'=ANY(p.proconfig)
      AND EXISTS (SELECT 1 FROM unnest(p.proconfig) cfg WHERE cfg LIKE 'search_path=pg_catalog%')
  ) THEN
    RAISE EXCEPTION 'Read authorization function must pin search_path and enable row_security';
  END IF;
END;
$read_owner_assert$;

SELECT set_config('ayn.subject','gis-concurrency-owner',true);
SELECT set_config('ayn.session_token',repeat('a',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-owner-mandate',true);
SET LOCAL ROLE ayn_staging_iam_agenda;
DO $grant$
DECLARE result_text text;
BEGIN
  SELECT result INTO result_text FROM ayn_office.gis_grant_dataset_scope(
    'gis-concurrency-workspace',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeea1',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeea2',
    'gis-concurrency-target-mandate',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2',
    'exact_read_authorization'
  );
  IF result_text<>'granted' THEN RAISE EXCEPTION 'Expected synthetic grant, got %',result_text; END IF;
END;
$grant$;
RESET ROLE;

INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at)
VALUES (
  encode(sha256(convert_to(repeat('b',64),'UTF8')),'hex'),
  'gis-concurrency-target',ayn_office.epoch_seconds(),ayn_office.epoch_seconds()+1800
)
ON CONFLICT (id_hash) DO NOTHING;

SELECT set_config('ayn.subject','gis-concurrency-target',true);
SELECT set_config('ayn.session_token',repeat('b',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-target-mandate',true);
SELECT set_config('ayn.gis_read_workspace','forged-workspace',true);
SELECT set_config('ayn.gis_read_dataset','ffffffff-ffff-4fff-8fff-ffffffffffff',true);
SET LOCAL ROLE ayn_staging_iam_agenda;
DO $allow$
DECLARE allowed boolean;
BEGIN
  SELECT ayn_office.gis_can_read_dataset_version(
    'gis-concurrency-workspace','gis-concurrency-target-mandate',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2'
  ) INTO allowed;
  IF allowed IS DISTINCT FROM true THEN RAISE EXCEPTION 'Exact active grant should authorize read'; END IF;
  IF current_setting('ayn.gis_read_workspace',true)<>'forged-workspace'
     OR current_setting('ayn.gis_read_dataset',true)<>'ffffffff-ffff-4fff-8fff-ffffffffffff' THEN
    RAISE EXCEPTION 'Read function did not restore caller context';
  END IF;
  SELECT ayn_office.gis_can_read_dataset_version(
    'gis-concurrency-workspace','gis-concurrency-target2-mandate',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2'
  ) INTO allowed;
  IF allowed IS DISTINCT FROM false THEN RAISE EXCEPTION 'Different selected mandate must be denied'; END IF;
  SELECT ayn_office.gis_can_read_dataset_version(
    'other-workspace','gis-concurrency-target-mandate',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2'
  ) INTO allowed;
  IF allowed IS DISTINCT FROM false THEN RAISE EXCEPTION 'Workspace mismatch must be denied'; END IF;
  SELECT ayn_office.gis_can_read_dataset_version(
    'gis-concurrency-workspace','gis-concurrency-target-mandate',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeff'
  ) INTO allowed;
  IF allowed IS DISTINCT FROM false THEN RAISE EXCEPTION 'Version mismatch must be denied'; END IF;
END;
$allow$;
DO $no_direct$
DECLARE n bigint;
BEGIN
  SELECT count(*) INTO n FROM ayn_office.gis_datasets;
  IF n<>0 THEN RAISE EXCEPTION 'Grantee directly enumerated GIS datasets'; END IF;
  SELECT count(*) INTO n FROM ayn_office.gis_dataset_versions;
  IF n<>0 THEN RAISE EXCEPTION 'Grantee directly enumerated GIS versions'; END IF;
  SELECT count(*) INTO n FROM ayn_office.gis_dataset_version_evidence;
  IF n<>0 THEN RAISE EXCEPTION 'Grantee directly enumerated GIS evidence'; END IF;
  SELECT count(*) INTO n FROM ayn_office.gis_dataset_decisions;
  IF n<>0 THEN RAISE EXCEPTION 'Grantee directly enumerated GIS decisions'; END IF;
  SELECT count(*) INTO n FROM ayn_office.gis_mandate_dataset_scope_events;
  IF n<>0 THEN RAISE EXCEPTION 'Grantee directly enumerated GIS scope events'; END IF;
END;
$no_direct$;

-- Revoke the exact grant as the owner, then prove the same selected mandate
-- loses authorization without changing its session or selected mandate.
RESET ROLE;
SELECT set_config('ayn.subject','gis-concurrency-owner',true);
SELECT set_config('ayn.session_token',repeat('a',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-owner-mandate',true);
SET LOCAL ROLE ayn_staging_iam_agenda;
DO $revoke$
DECLARE result_text text;
BEGIN
  SELECT result INTO result_text FROM ayn_office.gis_revoke_dataset_scope(
    'gis-concurrency-workspace',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeea3',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeea4',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeea1',
    'read_authorization_revocation'
  );
  IF result_text<>'revoked' THEN RAISE EXCEPTION 'Expected exact grant revoke, got %',result_text; END IF;
END;
$revoke$;
RESET ROLE;
SELECT set_config('ayn.subject','gis-concurrency-target',true);
SELECT set_config('ayn.session_token',repeat('b',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-target-mandate',true);
SET LOCAL ROLE ayn_staging_iam_agenda;
DO $revoked_read$
DECLARE allowed boolean;
BEGIN
  SELECT ayn_office.gis_can_read_dataset_version(
    'gis-concurrency-workspace','gis-concurrency-target-mandate',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2'
  ) INTO allowed;
  IF allowed IS DISTINCT FROM false THEN RAISE EXCEPTION 'Revoked exact grant must deny subsequent read'; END IF;
END;
$revoked_read$;
ROLLBACK;
