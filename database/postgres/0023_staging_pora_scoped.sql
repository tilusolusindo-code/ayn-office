BEGIN;
SET LOCAL search_path=ayn_office,pg_catalog;

CREATE FUNCTION staging_pora_manager(target_workspace text) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog,ayn_office AS $$
  SELECT EXISTS(SELECT 1 FROM staging_actor() a WHERE a.workspace_id=target_workspace
    AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL)
$$;

CREATE FUNCTION staging_pora_event(target_workspace text,target_event text) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog,ayn_office AS $$
  SELECT staging_pora_manager(target_workspace) OR EXISTS(
    SELECT 1 FROM staging_actor() a WHERE a.workspace_id=target_workspace
      AND a.event_id=target_event AND a.role IN ('event_lead','division_lead','member'))
$$;

CREATE FUNCTION staging_pora_committee_write(target_workspace text,target_event text,target_actor text) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog,ayn_office AS $$
  SELECT EXISTS(
    SELECT 1 FROM staging_actor() a
    JOIN pora_events e ON e.workspace_id=a.workspace_id AND e.id=target_event
    JOIN pora_programs p ON p.workspace_id=e.workspace_id AND p.id=e.program_id
    WHERE a.workspace_id=target_workspace AND a.id=target_actor
      AND (staging_pora_manager(target_workspace) OR (a.role='event_lead' AND a.event_id=target_event))
      AND e.status IN ('planned','active') AND p.status IN ('planned','active'))
$$;

REVOKE ALL ON FUNCTION staging_pora_manager(text),staging_pora_event(text,text),staging_pora_committee_write(text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION staging_pora_manager(text),staging_pora_event(text,text),staging_pora_committee_write(text,text,text)
  TO ayn_staging_iam_agenda;

-- Privileged work is limited to existing trigger bodies, whose parent writes are checked by RLS.
-- Keep EXECUTE revoked from PUBLIC and deny direct audit and IAM projection inserts.
ALTER FUNCTION record_pora_program() SECURITY DEFINER;
ALTER FUNCTION record_pora_event() SECURITY DEFINER;
ALTER FUNCTION apply_pora_division() SECURITY DEFINER;

GRANT SELECT ON pora_programs,pora_events,pora_division_audit TO ayn_staging_iam_agenda;
GRANT SELECT (workspace_id,event_id,status) ON pora_event_reports TO ayn_staging_iam_agenda;
GRANT INSERT ON pora_programs,pora_events,pora_division_audit TO ayn_staging_iam_agenda;
GRANT UPDATE (name,description,status,version,updated_by_mandate_id,updated_at) ON pora_programs TO ayn_staging_iam_agenda;
GRANT UPDATE (name,description,venue,starts_at_ms,ends_at_ms,status,version,updated_by_mandate_id,updated_at,synthetic_location_id)
  ON pora_events TO ayn_staging_iam_agenda;

-- These are restrictive so the legacy delegation read policies cannot widen them.
CREATE POLICY staging_pora_event_scope ON pora_events AS RESTRICTIVE
  FOR SELECT TO ayn_staging_iam_agenda USING (staging_pora_event(workspace_id,id));
CREATE POLICY staging_pora_program_scope ON pora_programs AS RESTRICTIVE
  FOR SELECT TO ayn_staging_iam_agenda USING (staging_pora_manager(workspace_id) OR EXISTS(
    SELECT 1 FROM pora_events e WHERE e.workspace_id=pora_programs.workspace_id AND e.program_id=pora_programs.id));
CREATE POLICY staging_pora_program_insert ON pora_programs FOR INSERT TO ayn_staging_iam_agenda
  WITH CHECK (staging_pora_manager(workspace_id) AND created_by_mandate_id=(SELECT id FROM staging_actor())
    AND updated_by_mandate_id=created_by_mandate_id);
CREATE POLICY staging_pora_program_update ON pora_programs FOR UPDATE TO ayn_staging_iam_agenda
  USING (staging_pora_manager(workspace_id))
  WITH CHECK (staging_pora_manager(workspace_id) AND updated_by_mandate_id=(SELECT id FROM staging_actor()));
CREATE POLICY staging_pora_event_insert ON pora_events FOR INSERT TO ayn_staging_iam_agenda
  WITH CHECK (staging_pora_manager(workspace_id) AND created_by_mandate_id=(SELECT id FROM staging_actor())
    AND updated_by_mandate_id=created_by_mandate_id);
CREATE POLICY staging_pora_event_update ON pora_events FOR UPDATE TO ayn_staging_iam_agenda
  USING (staging_pora_manager(workspace_id))
  WITH CHECK (staging_pora_manager(workspace_id) AND updated_by_mandate_id=(SELECT id FROM staging_actor()));
CREATE POLICY staging_pora_division_history ON pora_division_audit FOR SELECT TO ayn_staging_iam_agenda
  USING (staging_pora_event(workspace_id,event_id) AND EXISTS(SELECT 1 FROM staging_actor() a
    WHERE a.division_id IS NULL OR a.division_id=pora_division_audit.division_id));
CREATE POLICY staging_pora_division_insert ON pora_division_audit FOR INSERT TO ayn_staging_iam_agenda
  WITH CHECK (staging_pora_committee_write(workspace_id,event_id,actor_mandate_id));
CREATE POLICY staging_pora_report_count ON pora_event_reports FOR SELECT TO ayn_staging_iam_agenda
  USING (staging_pora_manager(workspace_id));

COMMIT;
