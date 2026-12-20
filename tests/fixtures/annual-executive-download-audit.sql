-- Disposable fixture only, after annual-executive-artifacts.sql.
CREATE TABLE ayn_analytics_rehearsal.annual_download_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id text NOT NULL,
  artifact_id text NOT NULL,
  actor_subject text NOT NULL REFERENCES ayn_office.identities(subject),
  requested_format text NOT NULL CHECK (requested_format IN ('pdf','xlsx')),
  prepared_at_ms bigint NOT NULL,
  FOREIGN KEY (workspace_id,artifact_id)
    REFERENCES ayn_analytics_rehearsal.annual_finals(workspace_id,artifact_id)
);
REVOKE ALL ON ayn_analytics_rehearsal.annual_download_audit FROM PUBLIC;
GRANT INSERT ON ayn_analytics_rehearsal.annual_download_audit TO ayn_staging_iam_agenda;
