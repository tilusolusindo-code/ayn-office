-- Isolated acceptance for immutable, version-bound GIS geometry payload storage.
-- Runs only in disposable PostgreSQL 17.12 CI after the V3 proposal files.
DO $$
DECLARE
  rel oid := 'ayn_office.gis_dataset_geometry_payloads'::regclass;
  role_name text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_class WHERE oid=rel AND relrowsecurity AND relforcerowsecurity) THEN
    RAISE EXCEPTION 'Geometry payload table must enable and FORCE RLS';
  END IF;
  IF has_table_privilege('ayn_staging_iam_agenda',rel,'SELECT')
     OR has_table_privilege('ayn_staging_iam_agenda',rel,'INSERT')
     OR has_table_privilege('ayn_staging_iam_agenda',rel,'UPDATE')
     OR has_table_privilege('ayn_staging_iam_agenda',rel,'DELETE') THEN
    RAISE EXCEPTION 'Application role must have no direct geometry payload privileges';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policy WHERE polrelid=rel AND polname='gis_ingest_payload_insert')
     OR NOT EXISTS (SELECT 1 FROM pg_policy WHERE polrelid=rel AND polname='gis_read_geometry_payload_exact') THEN
    RAISE EXCEPTION 'Expected exact-context ingestion and read RLS policies';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid=rel AND tgname='gis_geometry_payload_immutable' AND NOT tgisinternal
  ) THEN RAISE EXCEPTION 'Missing immutable geometry payload trigger'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid=rel AND contype='u'
      AND pg_get_constraintdef(oid) LIKE '%workspace_id, dataset_id, version_id%'
  ) THEN RAISE EXCEPTION 'One immutable payload per dataset version must be enforced'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid=rel AND contype='f'
      AND confrelid='ayn_office.gis_dataset_versions'::regclass
  ) THEN RAISE EXCEPTION 'Payload must reference an exact registered dataset version'; END IF;

  FOREACH role_name IN ARRAY ARRAY['ayn_gis_ingest_definer','ayn_gis_read_definer'] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_roles WHERE rolname=role_name AND NOT rolsuper
        AND NOT rolbypassrls AND NOT rolcanlogin
    ) THEN RAISE EXCEPTION 'GIS function owner % must be NOLOGIN/NOSUPERUSER/NOBYPASSRLS',role_name; END IF;
    IF EXISTS (
      SELECT 1 FROM pg_auth_members am
      JOIN pg_roles granted ON granted.oid=am.roleid
      JOIN pg_roles member ON member.oid=am.member
      WHERE member.rolname=role_name
       OR (granted.rolname=role_name AND (am.set_option OR am.inherit_option))
    ) THEN RAISE EXCEPTION 'GIS function owner % must have no usable role memberships (an ADMIN-only creator grant is allowed)',role_name; END IF;
  END LOOP;
  IF pg_get_userbyid((SELECT proowner FROM pg_proc
      WHERE oid='ayn_office.gis_store_geometry_payload(text,uuid,uuid,jsonb,text,integer,integer,text,integer,text)'::regprocedure))
      <> 'ayn_gis_ingest_definer' THEN RAISE EXCEPTION 'Ingestion function owner mismatch'; END IF;
  IF pg_get_userbyid((SELECT proowner FROM pg_proc
      WHERE oid='ayn_office.gis_read_geometry_payload(text,text,uuid,uuid)'::regprocedure))
      <> 'ayn_gis_read_definer' THEN RAISE EXCEPTION 'Read function owner mismatch'; END IF;
  IF NOT has_function_privilege('ayn_staging_iam_agenda',
      'ayn_office.gis_store_geometry_payload(text,uuid,uuid,jsonb,text,integer,integer,text,integer,text)','EXECUTE')
     OR NOT has_function_privilege('ayn_staging_iam_agenda',
      'ayn_office.gis_read_geometry_payload(text,text,uuid,uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'Application role must execute only the controlled GIS payload functions';
  END IF;
  IF has_table_privilege('ayn_gis_ingest_definer',rel,'UPDATE')
     OR has_table_privilege('ayn_gis_ingest_definer',rel,'DELETE')
     OR has_table_privilege('ayn_gis_read_definer',rel,'INSERT')
     OR has_table_privilege('ayn_gis_read_definer',rel,'UPDATE')
     OR has_table_privilege('ayn_gis_read_definer',rel,'DELETE') THEN
    RAISE EXCEPTION 'GIS ingestion/read owners have excessive payload table privileges';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class WHERE oid='ayn_office.gis_geometry_access_audit'::regclass AND relrowsecurity AND relforcerowsecurity)
     OR NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='ayn_office.gis_geometry_access_audit'::regclass
       AND tgname='gis_geometry_audit_immutable' AND NOT tgisinternal) THEN
    RAISE EXCEPTION 'Geometry access audit must be append-only and RLS protected';
  END IF;
END
$$;
