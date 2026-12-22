BEGIN;
SET LOCAL search_path = ayn_office, pg_catalog;

GRANT SELECT (id,assignee_mandate_id,assignment_generation,status) ON team_tasks TO ayn_staging_iam_agenda;
GRANT UPDATE (id) ON team_tasks TO ayn_staging_iam_agenda;
CREATE POLICY staging_attachment_task ON team_tasks
  FOR SELECT TO ayn_staging_iam_agenda USING (true);
-- The repository locks the task to serialize the storage limit and reassignment.
CREATE POLICY staging_attachment_task_lock ON team_tasks
  FOR UPDATE TO ayn_staging_iam_agenda USING (true) WITH CHECK (false);

GRANT SELECT,INSERT ON team_task_attachments TO ayn_staging_iam_agenda;
GRANT SELECT (id),INSERT ON team_task_attachment_audit TO ayn_staging_iam_agenda;
CREATE POLICY staging_attachment_read ON team_task_attachments
  FOR SELECT TO ayn_staging_iam_agenda USING (true);
CREATE POLICY staging_attachment_insert ON team_task_attachments
  FOR INSERT TO ayn_staging_iam_agenda WITH CHECK (true);
CREATE POLICY staging_attachment_audit_read ON team_task_attachment_audit
  FOR SELECT TO ayn_staging_iam_agenda USING (true);
CREATE POLICY staging_attachment_audit_insert ON team_task_attachment_audit
  FOR INSERT TO ayn_staging_iam_agenda WITH CHECK (true);
COMMIT;
