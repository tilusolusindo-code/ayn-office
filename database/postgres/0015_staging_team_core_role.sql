BEGIN;
SET LOCAL search_path=ayn_office,pg_catalog;

REVOKE UPDATE(id) ON team_tasks FROM ayn_staging_iam_agenda;
DROP POLICY staging_attachment_task_lock ON team_tasks;
GRANT SELECT (created_by_mandate_id,title,description,due_at,version,created_at) ON team_tasks TO ayn_staging_iam_agenda;
GRANT UPDATE (status,version,updated_by_mandate_id) ON team_tasks TO ayn_staging_iam_agenda;
GRANT INSERT ON team_tasks,team_task_audit,team_task_checklist,team_checklist_audit,team_task_notifications TO ayn_staging_iam_agenda;
GRANT SELECT ON team_task_transitions,team_task_checklist,team_task_notifications,visible_team_task_notifications TO ayn_staging_iam_agenda;
GRANT UPDATE (state,actor_mandate_id) ON team_task_checklist TO ayn_staging_iam_agenda;
GRANT UPDATE (read_at) ON team_task_notifications TO ayn_staging_iam_agenda;

CREATE POLICY staging_team_insert ON team_tasks FOR INSERT TO ayn_staging_iam_agenda WITH CHECK (true);
CREATE POLICY staging_team_update ON team_tasks FOR UPDATE TO ayn_staging_iam_agenda USING (true) WITH CHECK (true);
CREATE POLICY staging_team_audit ON team_task_audit FOR INSERT TO ayn_staging_iam_agenda WITH CHECK (true);
CREATE POLICY staging_team_checklist_read ON team_task_checklist FOR SELECT TO ayn_staging_iam_agenda USING (true);
CREATE POLICY staging_team_checklist_insert ON team_task_checklist FOR INSERT TO ayn_staging_iam_agenda WITH CHECK (true);
CREATE POLICY staging_team_checklist_update ON team_task_checklist FOR UPDATE TO ayn_staging_iam_agenda USING (true) WITH CHECK (true);
CREATE POLICY staging_team_checklist_audit ON team_checklist_audit FOR INSERT TO ayn_staging_iam_agenda WITH CHECK (true);
CREATE POLICY staging_team_notifications_read ON team_task_notifications FOR SELECT TO ayn_staging_iam_agenda USING (true);
CREATE POLICY staging_team_notifications_insert ON team_task_notifications FOR INSERT TO ayn_staging_iam_agenda WITH CHECK (true);
CREATE POLICY staging_team_notifications_update ON team_task_notifications FOR UPDATE TO ayn_staging_iam_agenda USING (true) WITH CHECK (true);
COMMIT;
