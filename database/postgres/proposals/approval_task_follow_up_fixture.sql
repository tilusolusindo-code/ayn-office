-- DO NOT APPLY to staging or production. Disposable rehearsal only.
BEGIN;
CREATE SCHEMA ayn_workflow_rehearsal;
REVOKE ALL ON SCHEMA ayn_workflow_rehearsal FROM PUBLIC;
CREATE TABLE ayn_workflow_rehearsal.approval_task_receipts (
  approval_id text PRIMARY KEY REFERENCES ayn_office.approval_requests(id),
  task_id text UNIQUE NOT NULL REFERENCES ayn_office.team_tasks(id),
  reviewer_id text NOT NULL REFERENCES ayn_office.mandates(id),
  source_version integer NOT NULL CHECK (source_version>0),
  payload_digest text NOT NULL CHECK (payload_digest ~ '^[a-f0-9]{64}$'),
  recorded_at bigint NOT NULL
);
ALTER TABLE ayn_workflow_rehearsal.approval_task_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ayn_workflow_rehearsal.approval_task_receipts FROM PUBLIC;
GRANT USAGE ON SCHEMA ayn_workflow_rehearsal TO ayn_staging_iam_agenda;
GRANT SELECT,INSERT ON ayn_workflow_rehearsal.approval_task_receipts TO ayn_staging_iam_agenda;
CREATE POLICY receipt_read ON ayn_workflow_rehearsal.approval_task_receipts FOR SELECT TO ayn_staging_iam_agenda
  USING (EXISTS(SELECT 1 FROM ayn_office.staging_actor() a
    JOIN ayn_office.approval_requests p ON p.reviewer_mandate_id=a.id
    JOIN ayn_office.active_approval_routes r ON r.requester_id=p.requester_mandate_id AND r.reviewer_id=a.id
    WHERE a.id=approval_task_receipts.reviewer_id AND a.workspace_id ~ '^fixture-[a-z0-9-]{1,60}$'
      AND p.id=approval_task_receipts.approval_id AND p.version=approval_task_receipts.source_version AND p.status='approved'));
CREATE POLICY receipt_insert ON ayn_workflow_rehearsal.approval_task_receipts FOR INSERT TO ayn_staging_iam_agenda
  WITH CHECK (EXISTS(SELECT 1 FROM ayn_office.staging_actor() a
    JOIN ayn_office.approval_requests p ON p.reviewer_mandate_id=a.id
    JOIN ayn_office.active_approval_routes r ON r.requester_id=p.requester_mandate_id AND r.reviewer_id=a.id
    JOIN ayn_office.team_tasks t ON t.created_by_mandate_id=a.id AND t.assignee_mandate_id=p.requester_mandate_id
    WHERE a.id=approval_task_receipts.reviewer_id AND a.workspace_id ~ '^fixture-[a-z0-9-]{1,60}$' AND p.id=approval_task_receipts.approval_id
      AND p.version=approval_task_receipts.source_version AND p.status='approved' AND t.id=approval_task_receipts.task_id AND t.version=1 AND t.status='assigned'));
COMMIT;
