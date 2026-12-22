BEGIN;
SET LOCAL search_path = ayn_office, pg_catalog;

GRANT INSERT ON invitations TO ayn_staging_iam_agenda;
GRANT UPDATE (revoked_at) ON invitations TO ayn_staging_iam_agenda;
GRANT UPDATE (expires_at) ON mandates TO ayn_staging_iam_agenda;
CREATE POLICY staging_delegation_insert ON invitations
  FOR INSERT TO ayn_staging_iam_agenda WITH CHECK (true);

-- The invitation repository checks whether the parent program or event closed.
GRANT SELECT (workspace_id,id,program_id,status) ON pora_events TO ayn_staging_iam_agenda;
GRANT SELECT (workspace_id,id,status) ON pora_programs TO ayn_staging_iam_agenda;
GRANT SELECT (workspace_id,event_id,closed_at,actor_mandate_id)
  ON pora_event_access_closures TO ayn_staging_iam_agenda;
CREATE POLICY staging_delegation_read ON pora_events
  FOR SELECT TO ayn_staging_iam_agenda USING (true);
CREATE POLICY staging_delegation_read ON pora_programs
  FOR SELECT TO ayn_staging_iam_agenda USING (true);
CREATE POLICY staging_delegation_audit ON pora_event_access_closures
  FOR SELECT TO ayn_staging_iam_agenda USING (true);
COMMIT;
