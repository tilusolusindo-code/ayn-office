-- DISPOSABLE PostgreSQL 17.12 CI ONLY.
-- Proves a separate, narrowly-owned SECURITY DEFINER primitive can read and
-- lock exactly one caller-requested mandate without broadening the GIS definer
-- role's subject-scoped mandate RLS policy. This is a prototype, not production SQL.
BEGIN;

CREATE ROLE ayn_gis_target_lookup_definer
  NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;

GRANT USAGE ON SCHEMA ayn_office TO ayn_gis_target_lookup_definer;
GRANT EXECUTE ON FUNCTION ayn_office.epoch_seconds(),
  ayn_office.verified_staging_subject(),
  ayn_office.staging_actor(boolean)
TO ayn_gis_target_lookup_definer;
GRANT SELECT ON ayn_office.sessions, ayn_office.mandates,
  ayn_office.active_mandates, ayn_office.access_delegation_rules
TO ayn_gis_target_lookup_definer;
GRANT UPDATE (id) ON ayn_office.mandates TO ayn_gis_target_lookup_definer;

-- The target-lookup role has its own session verification policy. It does not
-- inherit membership in the broader GIS definer role.
CREATE POLICY gis_target_lookup_session_read ON ayn_office.sessions
  FOR SELECT TO ayn_gis_target_lookup_definer
  USING (
    subject = nullif(current_setting('ayn.subject',true),'')
    AND current_setting('ayn.session_token',true) ~ '^[0-9a-f]{64}$'
    AND id_hash = encode(sha256(convert_to(current_setting('ayn.session_token',true),'UTF8')),'hex')
  );

-- Ordinary visibility remains subject-scoped. Cross-subject visibility exists
-- only while this role's single private function sets one exact ID + workspace.
CREATE POLICY gis_target_lookup_mandate_read ON ayn_office.mandates
  FOR SELECT TO ayn_gis_target_lookup_definer
  USING (
    subject = ayn_office.verified_staging_subject()
    OR (
      id = nullif(current_setting('ayn.gis_target_mandate_id',true),'')
      AND workspace_id = nullif(current_setting('ayn.gis_target_workspace_id',true),'')
      AND current_setting('ayn.gis_target_lookup',true) = '1'
    )
  );
CREATE POLICY gis_target_lookup_mandate_lock ON ayn_office.mandates
  FOR UPDATE TO ayn_gis_target_lookup_definer
  USING (
    subject = ayn_office.verified_staging_subject()
    OR (
      id = nullif(current_setting('ayn.gis_target_mandate_id',true),'')
      AND workspace_id = nullif(current_setting('ayn.gis_target_workspace_id',true),'')
      AND current_setting('ayn.gis_target_lookup',true) = '1'
    )
  )
  WITH CHECK (false);

CREATE FUNCTION ayn_office.gis_test_read_exact_target(
  p_workspace_id text,
  p_target_mandate_id text
) RETURNS TABLE (
  mandate_id text,
  target_subject text,
  target_role text,
  parent_mandate_id text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, ayn_office, pg_temp
SET row_security = on
AS $$
DECLARE
  actor record;
  target record;
BEGIN
  -- Authenticate and authorize the caller before setting any cross-subject context.
  SELECT a.id,a.subject,a.workspace_id,a.role,a.event_id,a.division_id
    INTO actor
  FROM ayn_office.staging_actor(true) a
  WHERE a.workspace_id=p_workspace_id
    AND a.role IN ('owner','assistant')
    AND a.event_id IS NULL AND a.division_id IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'GIS registry access denied' USING ERRCODE='42501';
  END IF;
  IF p_target_mandate_id IS NULL OR length(btrim(p_target_mandate_id))=0 THEN
    RAISE EXCEPTION 'GIS target mandate required' USING ERRCODE='22023';
  END IF;

  -- This function's owner is the only role receiving the exact-target policy.
  -- Context is set only after actor verification and is always cleared before return.
  PERFORM set_config('ayn.gis_target_mandate_id',p_target_mandate_id,true);
  PERFORM set_config('ayn.gis_target_workspace_id',p_workspace_id,true);
  PERFORM set_config('ayn.gis_target_lookup','1',true);

  SELECT m.id,m.subject,m.role,m.parent_id,m.workspace_id
    INTO target
  FROM ayn_office.mandates m
  WHERE m.id=p_target_mandate_id
    AND m.workspace_id=p_workspace_id
  FOR UPDATE;

  PERFORM set_config('ayn.gis_target_mandate_id','',true);
  PERFORM set_config('ayn.gis_target_workspace_id','',true);
  PERFORM set_config('ayn.gis_target_lookup','',true);

  IF NOT FOUND THEN
    RAISE EXCEPTION 'GIS target mandate unavailable' USING ERRCODE='42501';
  END IF;

  mandate_id:=target.id;
  target_subject:=target.subject;
  target_role:=target.role;
  parent_mandate_id:=target.parent_id;
  RETURN NEXT;
END;
$$;

ALTER FUNCTION ayn_office.gis_test_read_exact_target(text,text)
  OWNER TO ayn_gis_target_lookup_definer;
REVOKE ALL ON FUNCTION ayn_office.gis_test_read_exact_target(text,text)
  FROM PUBLIC, ayn_staging_iam_agenda;
GRANT EXECUTE ON FUNCTION ayn_office.gis_test_read_exact_target(text,text)
  TO ayn_gis_registry_definer;

-- The application role cannot use the private primitive or enumerate a
-- cross-subject target, even when it forges all three custom GUC values.
SET LOCAL ROLE ayn_staging_iam_agenda;
SELECT set_config('ayn.subject','gis-concurrency-owner',true);
SELECT set_config('ayn.session_token',repeat('a',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-owner-mandate',true);
SELECT set_config('ayn.gis_target_mandate_id','gis-concurrency-target-mandate',true);
SELECT set_config('ayn.gis_target_workspace_id','gis-concurrency-workspace',true);
SELECT set_config('ayn.gis_target_lookup','1',true);
DO $app_denial$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM ayn_office.mandates
  WHERE id='gis-concurrency-target-mandate';
  IF n<>0 THEN RAISE EXCEPTION 'Application role read a cross-subject target mandate'; END IF;
  IF has_function_privilege(current_user,
      'ayn_office.gis_test_read_exact_target(text,text)','EXECUTE') THEN
    RAISE EXCEPTION 'Application role can execute the private target lookup primitive';
  END IF;
END;
$app_denial$;
RESET ROLE;

-- The existing GIS definer role can invoke only the narrow primitive. It gets
-- one exact target row; after return, no target context remains for enumeration.
SET LOCAL ROLE ayn_gis_registry_definer;
SELECT set_config('ayn.subject','gis-concurrency-owner',true);
SELECT set_config('ayn.session_token',repeat('a',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-owner-mandate',true);
DO $exact_lookup$
DECLARE got record; n integer;
BEGIN
  SELECT * INTO got
  FROM ayn_office.gis_test_read_exact_target(
    'gis-concurrency-workspace','gis-concurrency-target-mandate'
  );
  IF got.mandate_id IS DISTINCT FROM 'gis-concurrency-target-mandate'
     OR got.target_subject IS DISTINCT FROM 'gis-concurrency-target'
     OR got.target_role IS DISTINCT FROM 'assistant'
     OR got.parent_mandate_id IS DISTINCT FROM 'gis-concurrency-owner-mandate' THEN
    RAISE EXCEPTION 'Exact target lookup returned unexpected data';
  END IF;

  SELECT count(*) INTO n FROM ayn_office.mandates
  WHERE id='gis-concurrency-target-mandate';
  IF n<>0 THEN RAISE EXCEPTION 'Target context was not cleared after lookup'; END IF;

  BEGIN
    PERFORM * FROM ayn_office.gis_test_read_exact_target(
      'another-workspace','gis-concurrency-target-mandate'
    );
    RAISE EXCEPTION 'Wrong-workspace target lookup unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END;
$exact_lookup$;
RESET ROLE;

-- The dedicated owner is not a login, bypass role, or member of another role;
-- the GIS definer role has no membership in it either.
DO $role_assert$
DECLARE r record;
BEGIN
  SELECT rolcanlogin,rolsuper,rolbypassrls INTO r
  FROM pg_catalog.pg_roles WHERE rolname='ayn_gis_target_lookup_definer';
  IF r.rolcanlogin OR r.rolsuper OR r.rolbypassrls THEN
    RAISE EXCEPTION 'Target lookup owner has unsafe role attributes';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_auth_members am
    JOIN pg_catalog.pg_roles granted ON granted.oid=am.roleid
    JOIN pg_catalog.pg_roles member ON member.oid=am.member
    WHERE granted.rolname='ayn_gis_target_lookup_definer'
       OR member.rolname='ayn_gis_target_lookup_definer'
  ) THEN
    RAISE EXCEPTION 'Target lookup owner must have no role memberships';
  END IF;
  IF pg_get_userbyid((
      SELECT proowner FROM pg_catalog.pg_proc
      WHERE oid='ayn_office.gis_test_read_exact_target(text,text)'::regprocedure
    )) <> 'ayn_gis_target_lookup_definer' THEN
    RAISE EXCEPTION 'Exact target primitive has unexpected owner';
  END IF;
END;
$role_assert$;

ROLLBACK;
