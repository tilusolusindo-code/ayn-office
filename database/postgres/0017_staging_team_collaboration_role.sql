BEGIN;
SET LOCAL search_path=ayn_office,pg_catalog;
GRANT UPDATE (assignee_mandate_id,assignment_generation,due_at) ON team_tasks TO ayn_staging_iam_agenda;
GRANT INSERT ON team_task_transfers,team_task_comments,team_task_comment_audit,team_task_comment_notifications TO ayn_staging_iam_agenda;
GRANT SELECT (task_id,version) ON team_task_transfers TO ayn_staging_iam_agenda;
GRANT SELECT ON team_task_comments,team_task_comment_notifications,visible_team_comment_notifications TO ayn_staging_iam_agenda;
GRANT UPDATE (read_at) ON team_task_comment_notifications TO ayn_staging_iam_agenda;

CREATE POLICY staging_team_transfer_result ON team_task_transfers FOR SELECT TO ayn_staging_iam_agenda USING (true);
CREATE POLICY staging_team_transfer_insert ON team_task_transfers FOR INSERT TO ayn_staging_iam_agenda WITH CHECK (true);
CREATE POLICY staging_team_comment_read ON team_task_comments FOR SELECT TO ayn_staging_iam_agenda USING (true);
CREATE POLICY staging_team_comment_insert ON team_task_comments FOR INSERT TO ayn_staging_iam_agenda WITH CHECK (true);
CREATE POLICY staging_team_comment_audit ON team_task_comment_audit FOR INSERT TO ayn_staging_iam_agenda WITH CHECK (true);
CREATE POLICY staging_team_comment_notices_read ON team_task_comment_notifications FOR SELECT TO ayn_staging_iam_agenda USING (true);
CREATE POLICY staging_team_comment_notices_insert ON team_task_comment_notifications FOR INSERT TO ayn_staging_iam_agenda WITH CHECK (true);
CREATE POLICY staging_team_comment_notices_update ON team_task_comment_notifications
  FOR UPDATE TO ayn_staging_iam_agenda USING (true) WITH CHECK (true);
COMMIT;
