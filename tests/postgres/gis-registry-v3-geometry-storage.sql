-- Isolated structural acceptance for immutable, version-bound GIS geometry storage.
-- Runs only in disposable PostgreSQL 17.12 CI after the V3 schema proposal.
DO $$
DECLARE
  rel oid := 'ayn_office.gis_dataset_geometry_payloads'::regclass;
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
  IF EXISTS (
    SELECT 1 FROM pg_policy WHERE polrelid=rel
  ) THEN
    RAISE EXCEPTION 'Geometry payload table must remain default-deny until authorized read/write functions exist';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid=rel AND tgname='gis_geometry_payload_immutable' AND NOT tgisinternal
  ) THEN
    RAISE EXCEPTION 'Missing immutable geometry payload trigger';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid=rel AND contype='u'
      AND pg_get_constraintdef(oid) LIKE '%workspace_id, dataset_id, version_id%'
  ) THEN
    RAISE EXCEPTION 'One immutable payload per dataset version must be enforced';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid=rel AND contype='f'
      AND confrelid='ayn_office.gis_dataset_versions'::regclass
  ) THEN
    RAISE EXCEPTION 'Payload must reference an exact registered dataset version';
  END IF;
END
$$;
