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

-- Additional synthetic chain: a separate root and assistant own an event-lead target.
-- This lets the test revoke a target ancestor without revoking the authenticated GIS actor.
INSERT INTO ayn_office.identities(subject,email,created_at) VALUES
 ('gis-concurrency-chain-owner','gis-concurrency-chain-owner@example.invalid',ayn_office.epoch_seconds()),
 ('gis-concurrency-chain-assistant','gis-concurrency-chain-assistant@example.invalid',ayn_office.epoch_seconds())
ON CONFLICT (subject) DO NOTHING;
INSERT INTO ayn_office.access_events(workspace_id,id,name)
VALUES ('gis-concurrency-workspace','gis-concurrency-chain-event','Synthetic chain event')
ON CONFLICT (workspace_id,id) DO NOTHING;
INSERT INTO ayn_office.mandates(
 id,subject,workspace_id,event_id,division_id,role,parent_id,starts_at,expires_at
) VALUES
 ('gis-concurrency-chain-owner-mandate','gis-concurrency-chain-owner','gis-concurrency-workspace',
  NULL,NULL,'owner',NULL,ayn_office.epoch_seconds()-60,ayn_office.epoch_seconds()+3600),
 ('gis-concurrency-chain-assistant-mandate','gis-concurrency-chain-assistant','gis-concurrency-workspace',
  NULL,NULL,'assistant','gis-concurrency-chain-owner-mandate',ayn_office.epoch_seconds()-60,ayn_office.epoch_seconds()+3000),
 ('gis-concurrency-chain-event-lead-mandate','gis-concurrency-target','gis-concurrency-workspace',
  'gis-concurrency-chain-event',NULL,'event_lead','gis-concurrency-chain-assistant-mandate',
  ayn_office.epoch_seconds()-60,ayn_office.epoch_seconds()+2400)
ON CONFLICT (id) DO NOTHING;
INSERT INTO ayn_office.mandates(
 id,subject,workspace_id,event_id,division_id,role,parent_id,starts_at,expires_at
) VALUES
 ('gis-concurrency-expired-target-mandate','gis-concurrency-target','gis-concurrency-workspace',
  NULL,NULL,'assistant','gis-concurrency-owner-mandate',
  ayn_office.epoch_seconds()-3600,ayn_office.epoch_seconds()-60)
ON CONFLICT (id) DO NOTHING;
UPDATE ayn_office.mandates
SET revoked_at=ayn_office.epoch_seconds()-1
WHERE id='gis-concurrency-target2-mandate' AND revoked_at IS NULL;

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

GRANT CREATE ON SCHEMA ayn_office TO ayn_gis_target_lookup_definer;

CREATE FUNCTION ayn_office.gis_test_read_exact_target(
  p_workspace_id text,
  p_target_mandate_id text
) RETURNS TABLE (
  mandate_id text,
  target_subject text,
  target_role text,
  parent_mandate_id text,
  delegation_depth integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, ayn_office, pg_temp
SET row_security = on
AS $$
DECLARE
  actor record;
  current_mandate record;
  child_mandate record;
  current_id text;
  initial_target_subject text;
  initial_target_role text;
  initial_target_parent text;
  chain_ids text[] := ARRAY[]::text[];
  depth integer := 0;
  target_found boolean := false;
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

  -- Caller has already acquired the workspace lock through
  -- gis_require_registry_actor(). All mandate-changing application paths
  -- serialize on this same workspace lock.
  current_id:=p_target_mandate_id;
  LOOP
    IF current_id=ANY(chain_ids) OR depth>=16 THEN
      RAISE EXCEPTION 'GIS target delegation chain invalid' USING ERRCODE='42501';
    END IF;
    chain_ids:=array_append(chain_ids,current_id);
    depth:=depth+1;

    -- Expose and lock exactly this one mandate ID for this iteration.
    PERFORM set_config('ayn.gis_target_mandate_id',current_id,true);
    PERFORM set_config('ayn.gis_target_workspace_id',p_workspace_id,true);
    PERFORM set_config('ayn.gis_target_lookup','1',true);
    SELECT m.id,m.subject,m.workspace_id,m.event_id,m.division_id,m.role,
           m.parent_id,m.starts_at,m.expires_at,m.revoked_at
      INTO current_mandate
    FROM ayn_office.mandates m
    WHERE m.id=current_id AND m.workspace_id=p_workspace_id
    FOR UPDATE;
    target_found:=FOUND;
    IF depth=1 AND target_found THEN
      initial_target_subject:=current_mandate.subject;
      initial_target_role:=current_mandate.role;
      initial_target_parent:=current_mandate.parent_id;
    END IF;
    PERFORM set_config('ayn.gis_target_mandate_id','',true);
    PERFORM set_config('ayn.gis_target_workspace_id','',true);
    PERFORM set_config('ayn.gis_target_lookup','',true);

    IF NOT target_found
       OR current_mandate.revoked_at IS NOT NULL
       OR current_mandate.starts_at>ayn_office.epoch_seconds()
       OR current_mandate.expires_at<=ayn_office.epoch_seconds() THEN
      RAISE EXCEPTION 'GIS target mandate unavailable' USING ERRCODE='42501';
    END IF;

    IF current_mandate.parent_id IS NULL THEN
      IF current_mandate.role<>'owner'
         OR current_mandate.event_id IS NOT NULL
         OR current_mandate.division_id IS NOT NULL THEN
        RAISE EXCEPTION 'GIS target delegation root invalid' USING ERRCODE='42501';
      END IF;
      EXIT;
    END IF;

    child_mandate:=current_mandate;
    current_id:=current_mandate.parent_id;
    PERFORM set_config('ayn.gis_target_mandate_id',current_id,true);
    PERFORM set_config('ayn.gis_target_workspace_id',p_workspace_id,true);
    PERFORM set_config('ayn.gis_target_lookup','1',true);
    SELECT m.id,m.subject,m.workspace_id,m.event_id,m.division_id,m.role,
           m.parent_id,m.starts_at,m.expires_at,m.revoked_at
      INTO current_mandate
    FROM ayn_office.mandates m
    WHERE m.id=current_id AND m.workspace_id=p_workspace_id;
    target_found:=FOUND;
    PERFORM set_config('ayn.gis_target_mandate_id','',true);
    PERFORM set_config('ayn.gis_target_workspace_id','',true);
    PERFORM set_config('ayn.gis_target_lookup','',true);

    IF NOT target_found
       OR current_mandate.revoked_at IS NOT NULL
       OR current_mandate.starts_at>ayn_office.epoch_seconds()
       OR current_mandate.expires_at<=ayn_office.epoch_seconds()
       OR child_mandate.expires_at>current_mandate.expires_at
       OR (current_mandate.event_id IS NOT NULL
           AND child_mandate.event_id IS DISTINCT FROM current_mandate.event_id)
       OR (current_mandate.division_id IS NOT NULL
           AND child_mandate.division_id IS DISTINCT FROM current_mandate.division_id)
       OR NOT EXISTS (
         SELECT 1 FROM ayn_office.access_delegation_rules r
         WHERE r.parent_role=current_mandate.role
           AND r.child_role=child_mandate.role
       ) THEN
      RAISE EXCEPTION 'GIS target delegation chain inactive' USING ERRCODE='42501';
    END IF;

    -- The parent is read only to validate the edge. The next loop iteration
    -- locks it; workspace serialization prevents mandate changes in between.
  END LOOP;

  -- Revalidate the authenticated actor after all chain rows were locked/read.
  IF NOT EXISTS (
    SELECT 1 FROM ayn_office.staging_actor(true) a
    WHERE a.id=actor.id AND a.subject=actor.subject
      AND a.workspace_id=p_workspace_id
      AND a.role IN ('owner','assistant')
      AND a.event_id IS NULL AND a.division_id IS NULL
  ) THEN
    RAISE EXCEPTION 'GIS registry access denied' USING ERRCODE='42501';
  END IF;

  mandate_id:=p_target_mandate_id;
  target_subject:=initial_target_subject;
  target_role:=initial_target_role;
  parent_mandate_id:=initial_target_parent;
  delegation_depth:=depth-1;
  RETURN NEXT;
END;
$$;

ALTER FUNCTION ayn_office.gis_test_read_exact_target(text,text)
  OWNER TO ayn_gis_target_lookup_definer;
REVOKE CREATE ON SCHEMA ayn_office FROM ayn_gis_target_lookup_definer;
REVOKE ALL ON FUNCTION ayn_office.gis_test_read_exact_target(text,text)
  FROM PUBLIC, ayn_staging_iam_agenda;
GRANT EXECUTE ON FUNCTION ayn_office.gis_test_read_exact_target(text,text)
  TO ayn_gis_registry_definer;

-- The application runtime cannot execute the private primitive. Its existing
-- broad mandates SELECT grant is pre-existing (0009) and is deliberately not
-- expanded or misrepresented as denied by this prototype.
SET LOCAL ROLE ayn_staging_iam_agenda;
DO $app_denial$
BEGIN
  IF has_function_privilege(current_user,
      'ayn_office.gis_test_read_exact_target(text,text)','EXECUTE') THEN
    RAISE EXCEPTION 'Application role can execute the private target lookup primitive';
  END IF;
END;
$app_denial$;
RESET ROLE;

-- Even if a caller forges the target GUC values, the GIS definer role's own
-- subject-scoped mandate policy still cannot expose another subject's row.
SET LOCAL ROLE ayn_gis_registry_definer;
SELECT set_config('ayn.subject','gis-concurrency-owner',true);
SELECT set_config('ayn.session_token',repeat('a',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-owner-mandate',true);
SELECT set_config('ayn.gis_target_mandate_id','gis-concurrency-target-mandate',true);
SELECT set_config('ayn.gis_target_workspace_id','gis-concurrency-workspace',true);
SELECT set_config('ayn.gis_target_lookup','1',true);
DO $definer_isolation$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM ayn_office.mandates
  WHERE id='gis-concurrency-target-mandate';
  IF n<>0 THEN RAISE EXCEPTION 'GIS definer role bypassed its subject-scoped mandate policy'; END IF;
END;
$definer_isolation$;

-- Positive exact-target checks: direct assistant and a two-edge event-lead chain.
DO $positive_lookup$
DECLARE got record;
BEGIN
  SELECT * INTO got FROM ayn_office.gis_test_read_exact_target(
    'gis-concurrency-workspace','gis-concurrency-target-mandate'
  );
  IF got.mandate_id<>'gis-concurrency-target-mandate'
     OR got.target_subject<>'gis-concurrency-target'
     OR got.target_role<>'assistant'
     OR got.parent_mandate_id<>'gis-concurrency-owner-mandate'
     OR got.delegation_depth<>1 THEN
    RAISE EXCEPTION 'Direct assistant exact-target lookup returned unexpected data: %',row_to_json(got);
  END IF;

  SELECT * INTO got FROM ayn_office.gis_test_read_exact_target(
    'gis-concurrency-workspace','gis-concurrency-chain-event-lead-mandate'
  );
  IF got.mandate_id<>'gis-concurrency-chain-event-lead-mandate'
     OR got.target_role<>'event_lead'
     OR got.parent_mandate_id<>'gis-concurrency-chain-assistant-mandate'
     OR got.delegation_depth<>2 THEN
    RAISE EXCEPTION 'Delegated event-lead chain lookup returned unexpected data: %',row_to_json(got);
  END IF;
END;
$positive_lookup$;

-- Negative matrix: unknown ID, wrong workspace, directly revoked target,
-- expired target, and a target whose intermediate ancestor is revoked.
DO $negative_lookup$
DECLARE denied boolean;
BEGIN
  denied:=false;
  BEGIN
    PERFORM * FROM ayn_office.gis_test_read_exact_target(
      'gis-concurrency-workspace','does-not-exist'
    );
  EXCEPTION WHEN insufficient_privilege THEN denied:=true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'Unknown target unexpectedly authorized'; END IF;

  denied:=false;
  BEGIN
    PERFORM * FROM ayn_office.gis_test_read_exact_target(
      'another-workspace','gis-concurrency-target-mandate'
    );
  EXCEPTION WHEN insufficient_privilege THEN denied:=true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'Wrong-workspace target unexpectedly authorized'; END IF;

  denied:=false;
  BEGIN
    PERFORM * FROM ayn_office.gis_test_read_exact_target(
      'gis-concurrency-workspace','gis-concurrency-target2-mandate'
    );
  EXCEPTION WHEN insufficient_privilege THEN denied:=true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'Revoked target unexpectedly authorized'; END IF;

  denied:=false;
  BEGIN
    PERFORM * FROM ayn_office.gis_test_read_exact_target(
      'gis-concurrency-workspace','gis-concurrency-expired-target-mandate'
    );
  EXCEPTION WHEN insufficient_privilege THEN denied:=true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'Expired target unexpectedly authorized'; END IF;

END;
$negative_lookup$;

-- Change the synthetic ancestor as the disposable database owner, then return
-- to the GIS definer caller for the authorization assertion.
RESET ROLE;
UPDATE ayn_office.mandates SET revoked_at=ayn_office.epoch_seconds()
WHERE id='gis-concurrency-chain-assistant-mandate' AND revoked_at IS NULL;
SET LOCAL ROLE ayn_gis_registry_definer;
DO $revoked_ancestor_lookup$
DECLARE denied boolean:=false;
BEGIN
  BEGIN
    PERFORM * FROM ayn_office.gis_test_read_exact_target(
      'gis-concurrency-workspace','gis-concurrency-chain-event-lead-mandate'
    );
  EXCEPTION WHEN insufficient_privilege THEN denied:=true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'Target with revoked intermediate ancestor unexpectedly authorized'; END IF;
END;
$revoked_ancestor_lookup$;

-- Verify all transaction-local exact-target context has been cleared.
DO $context_cleanup$
BEGIN
  IF coalesce(current_setting('ayn.gis_target_lookup',true),'')<>''
     OR coalesce(current_setting('ayn.gis_target_mandate_id',true),'')<>''
     OR coalesce(current_setting('ayn.gis_target_workspace_id',true),'')<>'' THEN
    RAISE EXCEPTION 'Exact-target lookup context leaked after function return';
  END IF;
END;
$context_cleanup$;

-- The private target-lookup owner can invoke only the narrow primitive. It gets
-- one exact target row; after return, no target context remains for enumeration.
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
