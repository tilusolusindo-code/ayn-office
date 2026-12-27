-- PROPOSAL ONLY — GIS Registry V3 least-privilege function owners and RLS.
-- Apply after schema, command, scope, read-authorization and geometry proposal files.
-- No staging or production execution without explicit Product Owner approval.
BEGIN;

CREATE ROLE ayn_gis_registry_definer
  NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;

CREATE ROLE ayn_gis_target_lookup_definer
  NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
GRANT USAGE ON SCHEMA ayn_office TO ayn_gis_registry_definer;
GRANT SELECT ON ayn_office.sessions TO ayn_gis_registry_definer;
GRANT SELECT ON ayn_office.mandates TO ayn_gis_registry_definer;
GRANT SELECT ON ayn_office.active_mandates, ayn_office.access_delegation_rules
  TO ayn_gis_registry_definer;
GRANT UPDATE (id) ON ayn_office.mandates TO ayn_gis_registry_definer;
GRANT EXECUTE ON FUNCTION ayn_office.epoch_seconds(),
  ayn_office.verified_staging_subject(),
  ayn_office.staging_actor(boolean)
TO ayn_gis_registry_definer;

GRANT USAGE ON SCHEMA ayn_office TO ayn_gis_target_lookup_definer;
GRANT EXECUTE ON FUNCTION ayn_office.epoch_seconds(),
  ayn_office.verified_staging_subject(),
  ayn_office.staging_actor(boolean)
TO ayn_gis_target_lookup_definer;
GRANT SELECT ON ayn_office.sessions, ayn_office.mandates,
  ayn_office.access_delegation_rules
TO ayn_gis_target_lookup_definer;
GRANT SELECT ON ayn_office.active_mandates
  TO ayn_gis_target_lookup_definer;
GRANT UPDATE (id) ON ayn_office.mandates TO ayn_gis_target_lookup_definer;
CREATE POLICY gis_target_lookup_session_read ON ayn_office.sessions
  FOR SELECT TO ayn_gis_target_lookup_definer
  USING (
    subject = nullif(current_setting('ayn.subject',true),'')
    AND current_setting('ayn.session_token',true) ~ '^[0-9a-f]{64}$'
    AND id_hash = encode(sha256(convert_to(current_setting('ayn.session_token',true),'UTF8')),'hex')
  );
CREATE POLICY gis_target_lookup_mandate_read ON ayn_office.mandates
  FOR SELECT TO ayn_gis_target_lookup_definer
  USING (
    subject = ayn_office.verified_staging_subject()
    OR (
      id = nullif(current_setting('ayn.gis_target_mandate_id',true),'')
      AND workspace_id = nullif(current_setting('ayn.gis_target_workspace_id',true),'')
      AND current_setting('ayn.gis_target_lookup',true)='1'
    )
  );
CREATE POLICY gis_target_lookup_mandate_lock ON ayn_office.mandates
  FOR UPDATE TO ayn_gis_target_lookup_definer
  USING (
    subject = ayn_office.verified_staging_subject()
    OR (
      id = nullif(current_setting('ayn.gis_target_mandate_id',true),'')
      AND workspace_id = nullif(current_setting('ayn.gis_target_workspace_id',true),'')
      AND current_setting('ayn.gis_target_lookup',true)='1'
    )
  )
  WITH CHECK (false);

-- Session RLS is deliberately independent of verified_staging_subject() to
-- avoid recursive RLS evaluation on sessions itself. A matching 256-bit
-- session token digest is still required; a caller-selected subject alone
-- cannot expose a session row.
CREATE POLICY gis_definer_session_read ON ayn_office.sessions
  FOR SELECT TO ayn_gis_registry_definer
  USING (
    subject = nullif(current_setting('ayn.subject',true),'')
    AND current_setting('ayn.session_token',true) ~ '^[0-9a-f]{64}$'
    AND id_hash = encode(sha256(convert_to(current_setting('ayn.session_token',true),'UTF8')),'hex')
  );

-- The recursive active_mandates view can see only mandates belonging to the
-- subject authenticated by the session row above.
CREATE POLICY gis_definer_mandate_read ON ayn_office.mandates
  FOR SELECT TO ayn_gis_registry_definer
  USING (subject = ayn_office.verified_staging_subject());
CREATE POLICY gis_definer_mandate_lock ON ayn_office.mandates
  FOR UPDATE TO ayn_gis_registry_definer
  USING (subject = ayn_office.verified_staging_subject())
  WITH CHECK (false);

-- Workspace reads/row locks are restricted to the currently selected,
-- active workspace-wide mandate for the verified subject.
GRANT SELECT ON ayn_office.workspaces TO ayn_gis_registry_definer;
GRANT UPDATE (id) ON ayn_office.workspaces TO ayn_gis_registry_definer;
CREATE POLICY gis_definer_workspace_read ON ayn_office.workspaces
  FOR SELECT TO ayn_gis_registry_definer
  USING (EXISTS (
    SELECT 1 FROM ayn_office.staging_actor(true) a
    WHERE a.workspace_id=workspaces.id
      AND a.role IN ('owner','assistant')
      AND a.event_id IS NULL AND a.division_id IS NULL
  ));
CREATE POLICY gis_definer_workspace_lock ON ayn_office.workspaces
  FOR UPDATE TO ayn_gis_registry_definer
  USING (EXISTS (
    SELECT 1 FROM ayn_office.staging_actor(true) a
    WHERE a.workspace_id=workspaces.id
      AND a.role IN ('owner','assistant')
      AND a.event_id IS NULL AND a.division_id IS NULL
  ))
  WITH CHECK (false);

-- GIS command functions need SELECT/INSERT; UPDATE is granted only so
-- SELECT ... FOR UPDATE can serialize command operations. The false CHECK
-- prevents actual row mutation through this lock-only privilege.
GRANT SELECT, INSERT ON
  ayn_office.gis_datasets,
  ayn_office.gis_dataset_versions,
  ayn_office.gis_dataset_decisions,
  ayn_office.gis_dataset_version_evidence,
  ayn_office.gis_mandate_dataset_scope_events
TO ayn_gis_registry_definer;
GRANT UPDATE (workspace_id) ON
  ayn_office.gis_datasets,
  ayn_office.gis_dataset_versions,
  ayn_office.gis_mandate_dataset_scope_events
TO ayn_gis_registry_definer;

DO $policies$
DECLARE relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY[
    'gis_datasets','gis_dataset_versions','gis_dataset_decisions',
    'gis_dataset_version_evidence','gis_mandate_dataset_scope_events'
  ] LOOP
    EXECUTE format(
      'CREATE POLICY gis_definer_read ON ayn_office.%1$I FOR SELECT TO ayn_gis_registry_definer USING (EXISTS (SELECT 1 FROM ayn_office.staging_actor(true) a WHERE a.workspace_id=%1$I.workspace_id AND a.role IN (''owner'',''assistant'') AND a.event_id IS NULL AND a.division_id IS NULL))',
      relation
    );
    EXECUTE format(
      'CREATE POLICY gis_definer_insert ON ayn_office.%1$I FOR INSERT TO ayn_gis_registry_definer WITH CHECK (EXISTS (SELECT 1 FROM ayn_office.staging_actor(true) a WHERE a.workspace_id=%1$I.workspace_id AND a.role IN (''owner'',''assistant'') AND a.event_id IS NULL AND a.division_id IS NULL))',
      relation
    );
  END LOOP;
  FOREACH relation IN ARRAY ARRAY[
    'gis_datasets','gis_dataset_versions','gis_mandate_dataset_scope_events'
  ] LOOP
    EXECUTE format(
      'CREATE POLICY gis_definer_lock ON ayn_office.%1$I FOR UPDATE TO ayn_gis_registry_definer USING (EXISTS (SELECT 1 FROM ayn_office.staging_actor(true) a WHERE a.workspace_id=%1$I.workspace_id AND a.role IN (''owner'',''assistant'') AND a.event_id IS NULL AND a.division_id IS NULL)) WITH CHECK (false)',
      relation
    );
  END LOOP;
END
$policies$;

-- Ownership transfer is deliberately limited to the 12 reviewed
-- SECURITY DEFINER functions. The history-mutation trigger remains invoker.
GRANT EXECUTE ON FUNCTION ayn_office.gis_lookup_exact_target_chain(text,text)
  TO ayn_gis_registry_definer;

-- Supabase's `postgres` is not a superuser: ALTER ... OWNER TO needs SET on the new owner, which role creation does not grant
-- (createrole_self_grant is empty). The membership below is temporary, non-inheriting and revoked right after the transfer.
GRANT ayn_gis_target_lookup_definer TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT CREATE ON SCHEMA ayn_office TO ayn_gis_target_lookup_definer;
ALTER FUNCTION ayn_office.gis_lookup_exact_target_chain(text,text)
  OWNER TO ayn_gis_target_lookup_definer;
REVOKE CREATE ON SCHEMA ayn_office FROM ayn_gis_target_lookup_definer;
REVOKE ayn_gis_target_lookup_definer FROM CURRENT_USER;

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

GRANT ayn_gis_registry_definer TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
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

REVOKE CREATE ON SCHEMA ayn_office FROM ayn_gis_registry_definer;
REVOKE ayn_gis_registry_definer FROM CURRENT_USER;
COMMIT;
