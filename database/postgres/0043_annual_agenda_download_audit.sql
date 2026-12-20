BEGIN;
SET LOCAL search_path=ayn_office,pg_catalog;

-- The audit proves a scoped final response was prepared, not client receipt.
CREATE TABLE annual_agenda_download_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id text NOT NULL,
  artifact_id text NOT NULL,
  actor_subject text NOT NULL REFERENCES identities(subject),
  mandate_id text NOT NULL REFERENCES mandates(id),
  format text NOT NULL CHECK (format IN ('pdf','xlsx')),
  prepared_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  FOREIGN KEY (workspace_id,artifact_id) REFERENCES annual_agenda_finals(workspace_id,artifact_id)
);
ALTER TABLE annual_agenda_download_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON annual_agenda_download_audit FROM PUBLIC;
GRANT INSERT(workspace_id,artifact_id,actor_subject,mandate_id,format) ON annual_agenda_download_audit TO ayn_staging_iam_agenda;
CREATE POLICY annual_audit_record ON annual_agenda_download_audit FOR INSERT TO ayn_staging_iam_agenda
  WITH CHECK (EXISTS (
    SELECT 1 FROM annual_agenda_actor() a JOIN annual_agenda_finals f ON f.workspace_id=a.workspace_id
    WHERE f.workspace_id=annual_agenda_download_audit.workspace_id
      AND f.artifact_id=annual_agenda_download_audit.artifact_id
      AND a.subject=annual_agenda_download_audit.actor_subject
      AND a.id=annual_agenda_download_audit.mandate_id
  ));
COMMIT;
