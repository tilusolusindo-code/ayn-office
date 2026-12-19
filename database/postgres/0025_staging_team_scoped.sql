BEGIN;
SET LOCAL search_path=ayn_office,pg_catalog;

CREATE FUNCTION staging_team_access(target_assignee text,selected boolean,reviewer boolean DEFAULT false)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,ayn_office AS $$
  SELECT EXISTS(
    SELECT 1 FROM staging_actor(selected) a JOIN mandates m ON m.id=target_assignee
    WHERE (NOT reviewer AND a.id=m.id)
      OR (m.parent_id=a.id AND m.workspace_id=a.workspace_id
        AND (a.event_id IS NULL OR a.event_id=m.event_id)
        AND (a.division_id IS NULL OR a.division_id=m.division_id)
        AND EXISTS(SELECT 1 FROM access_delegation_rules r WHERE r.parent_role=a.role AND r.child_role=m.role)))
$$;

CREATE FUNCTION staging_team_task(target_task text,require_open boolean,reviewer boolean DEFAULT false)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,ayn_office AS $$
  SELECT EXISTS(SELECT 1 FROM team_tasks t WHERE t.id=target_task
    AND staging_team_access(t.assignee_mandate_id,true,reviewer)
    AND (NOT require_open OR (t.status<>'completed' AND EXISTS(
      SELECT 1 FROM active_mandates a WHERE a.id=t.assignee_mandate_id))))
$$;

REVOKE ALL ON FUNCTION staging_team_access(text,boolean,boolean),staging_team_task(text,boolean,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION staging_team_access(text,boolean,boolean),staging_team_task(text,boolean,boolean) TO ayn_staging_iam_agenda;

-- Internal side effects run only from their existing triggers, without direct audit grants.
ALTER FUNCTION record_team_task() SECURITY DEFINER;
ALTER FUNCTION record_team_task_notification() SECURITY DEFINER;
ALTER FUNCTION record_team_checklist() SECURITY DEFINER;
ALTER FUNCTION record_team_comment() SECURITY DEFINER;
ALTER FUNCTION record_team_transfer() SECURITY DEFINER;
ALTER FUNCTION record_team_attachment() SECURITY DEFINER;

REVOKE UPDATE(id) ON team_tasks FROM ayn_staging_iam_agenda;
GRANT SELECT (created_by_mandate_id,title,description,due_at,version,created_at) ON team_tasks TO ayn_staging_iam_agenda;
GRANT UPDATE (status,version,updated_by_mandate_id) ON team_tasks TO ayn_staging_iam_agenda;
GRANT INSERT ON team_tasks,team_task_checklist,team_task_comments,team_task_transfers TO ayn_staging_iam_agenda;
GRANT SELECT ON team_task_transitions,team_task_checklist,team_task_comments,team_task_notifications,
  team_task_comment_notifications,visible_team_task_notifications,visible_team_comment_notifications TO ayn_staging_iam_agenda;
GRANT SELECT (task_id,version) ON team_task_transfers TO ayn_staging_iam_agenda;
GRANT UPDATE (state,actor_mandate_id) ON team_task_checklist TO ayn_staging_iam_agenda;
GRANT UPDATE (read_at) ON team_task_notifications,team_task_comment_notifications TO ayn_staging_iam_agenda;

ALTER POLICY staging_attachment_task ON team_tasks USING (staging_team_access(assignee_mandate_id,false));
ALTER POLICY staging_attachment_task_lock ON team_tasks
  USING (staging_team_access(assignee_mandate_id,true))
  WITH CHECK (staging_team_access(assignee_mandate_id,true) AND updated_by_mandate_id=(SELECT id FROM staging_actor()));
CREATE POLICY staging_scoped_team_task_insert ON team_tasks FOR INSERT TO ayn_staging_iam_agenda
  WITH CHECK (staging_team_access(assignee_mandate_id,true,true)
    AND created_by_mandate_id=(SELECT id FROM staging_actor()) AND updated_by_mandate_id=created_by_mandate_id
    AND status='assigned' AND version=1 AND assignment_generation=1 AND EXISTS(
      SELECT 1 FROM active_mandates m WHERE m.id=assignee_mandate_id AND due_at<=m.expires_at));

ALTER POLICY staging_attachment_read ON team_task_attachments USING (EXISTS(
  SELECT 1 FROM team_tasks t WHERE t.id=team_task_attachments.task_id));
ALTER POLICY staging_attachment_insert ON team_task_attachments WITH CHECK (
  author_mandate_id=(SELECT id FROM staging_actor()) AND staging_team_task(task_id,true)
  AND EXISTS(SELECT 1 FROM team_tasks t WHERE t.id=team_task_attachments.task_id
    AND t.assignment_generation=team_task_attachments.assignment_generation));
ALTER POLICY staging_attachment_audit_read ON team_task_attachment_audit USING (
  actor_mandate_id=(SELECT id FROM staging_actor()) AND staging_team_task(task_id,false));
ALTER POLICY staging_attachment_audit_insert ON team_task_attachment_audit WITH CHECK (
  action='downloaded' AND actor_mandate_id=(SELECT id FROM staging_actor()) AND staging_team_task(task_id,false)
  AND EXISTS(SELECT 1 FROM team_task_attachments f JOIN team_tasks t ON t.id=f.task_id
    WHERE f.id=attachment_id AND t.id=team_task_attachment_audit.task_id
      AND t.assignment_generation=team_task_attachment_audit.assignment_generation));

CREATE POLICY staging_scoped_team_checklist_read ON team_task_checklist FOR SELECT TO ayn_staging_iam_agenda
  USING (EXISTS(SELECT 1 FROM team_tasks t WHERE t.id=team_task_checklist.task_id));
CREATE POLICY staging_scoped_team_checklist_insert ON team_task_checklist FOR INSERT TO ayn_staging_iam_agenda
  WITH CHECK (actor_mandate_id=(SELECT id FROM staging_actor()) AND staging_team_task(task_id,true,true)
    AND state='open' AND EXISTS(SELECT 1 FROM team_tasks t WHERE t.id=team_task_checklist.task_id
      AND t.status IN ('assigned','in_progress') AND t.version+1=created_version));
CREATE POLICY staging_scoped_team_checklist_update ON team_task_checklist FOR UPDATE TO ayn_staging_iam_agenda
  USING (state<>'removed' AND staging_team_task(task_id,true))
  WITH CHECK (actor_mandate_id=(SELECT id FROM staging_actor()) AND EXISTS(
    SELECT 1 FROM team_tasks t WHERE t.id=team_task_checklist.task_id
      AND ((state='removed' AND staging_team_task(task_id,true,true) AND t.status IN ('assigned','in_progress'))
        OR (state IN ('open','done') AND t.status='in_progress' AND t.assignee_mandate_id=actor_mandate_id))));
CREATE POLICY staging_scoped_team_comment_read ON team_task_comments FOR SELECT TO ayn_staging_iam_agenda
  USING (EXISTS(SELECT 1 FROM team_tasks t WHERE t.id=team_task_comments.task_id));
CREATE POLICY staging_scoped_team_comment_insert ON team_task_comments FOR INSERT TO ayn_staging_iam_agenda
  WITH CHECK (author_mandate_id=(SELECT id FROM staging_actor()) AND staging_team_task(task_id,true)
    AND EXISTS(SELECT 1 FROM team_tasks t WHERE t.id=team_task_comments.task_id
      AND t.assignment_generation=team_task_comments.assignment_generation));
CREATE POLICY staging_scoped_team_transfer_result ON team_task_transfers FOR SELECT TO ayn_staging_iam_agenda
  USING (actor_mandate_id=(SELECT id FROM staging_actor()) AND staging_team_task(task_id,false,true));
CREATE POLICY staging_scoped_team_transfer ON team_task_transfers FOR INSERT TO ayn_staging_iam_agenda
  WITH CHECK (actor_mandate_id=(SELECT id FROM staging_actor()) AND staging_team_task(task_id,false,true)
    AND staging_team_access(new_assignee_id,true,true) AND EXISTS(
      SELECT 1 FROM team_tasks t JOIN mandates previous ON previous.id=t.assignee_mandate_id
      JOIN active_mandates replacement ON replacement.id=new_assignee_id
      WHERE t.id=team_task_transfers.task_id AND t.status<>'completed'
        AND t.assignee_mandate_id=previous_assignee_id AND t.version+1=team_task_transfers.version
        AND t.assignment_generation+1=team_task_transfers.assignment_generation
        AND t.status=previous_status AND t.due_at=previous_due_at AND new_due_at<=replacement.expires_at
        AND previous.subject<>replacement.subject AND previous.workspace_id=replacement.workspace_id
        AND previous.role=replacement.role AND previous.event_id IS NOT DISTINCT FROM replacement.event_id
        AND previous.division_id IS NOT DISTINCT FROM replacement.division_id));

CREATE POLICY staging_scoped_team_notice_read ON team_task_notifications FOR SELECT TO ayn_staging_iam_agenda
  USING (recipient_subject=verified_staging_subject() AND recipient_mandate_id IN (SELECT id FROM staging_actor(false))
    AND EXISTS(SELECT 1 FROM team_tasks t WHERE t.id=team_task_notifications.task_id
      AND t.assignee_mandate_id=team_task_notifications.assignee_mandate_id
      AND t.assignment_generation=team_task_notifications.assignment_generation));
CREATE POLICY staging_scoped_team_notice_update ON team_task_notifications FOR UPDATE TO ayn_staging_iam_agenda
  USING (recipient_subject=verified_staging_subject() AND recipient_mandate_id IN (SELECT id FROM staging_actor(false))
    AND EXISTS(SELECT 1 FROM team_tasks t WHERE t.id=team_task_notifications.task_id
      AND t.assignee_mandate_id=team_task_notifications.assignee_mandate_id
      AND t.assignment_generation=team_task_notifications.assignment_generation))
  WITH CHECK (recipient_subject=verified_staging_subject() AND recipient_mandate_id IN (SELECT id FROM staging_actor(false))
    AND EXISTS(SELECT 1 FROM team_tasks t WHERE t.id=team_task_notifications.task_id
      AND t.assignee_mandate_id=team_task_notifications.assignee_mandate_id
      AND t.assignment_generation=team_task_notifications.assignment_generation));
CREATE POLICY staging_scoped_team_comment_notice_read ON team_task_comment_notifications FOR SELECT TO ayn_staging_iam_agenda
  USING (recipient_subject=verified_staging_subject() AND recipient_mandate_id IN (SELECT id FROM staging_actor(false))
    AND EXISTS(SELECT 1 FROM team_task_comments c JOIN team_tasks t ON t.id=c.task_id
      WHERE c.id=team_task_comment_notifications.comment_id
        AND t.assignee_mandate_id=team_task_comment_notifications.assignee_mandate_id
        AND t.assignment_generation=c.assignment_generation));
CREATE POLICY staging_scoped_team_comment_notice_update ON team_task_comment_notifications FOR UPDATE TO ayn_staging_iam_agenda
  USING (recipient_subject=verified_staging_subject() AND recipient_mandate_id IN (SELECT id FROM staging_actor(false))
    AND EXISTS(SELECT 1 FROM team_task_comments c JOIN team_tasks t ON t.id=c.task_id
      WHERE c.id=team_task_comment_notifications.comment_id
        AND t.assignee_mandate_id=team_task_comment_notifications.assignee_mandate_id
        AND t.assignment_generation=c.assignment_generation))
  WITH CHECK (recipient_subject=verified_staging_subject() AND recipient_mandate_id IN (SELECT id FROM staging_actor(false))
    AND EXISTS(SELECT 1 FROM team_task_comments c JOIN team_tasks t ON t.id=c.task_id
      WHERE c.id=team_task_comment_notifications.comment_id
        AND t.assignee_mandate_id=team_task_comment_notifications.assignee_mandate_id
        AND t.assignment_generation=c.assignment_generation));

COMMIT;
