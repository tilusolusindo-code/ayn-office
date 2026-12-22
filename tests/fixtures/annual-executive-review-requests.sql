-- Disposable local schema. Apply after annual-executive-artifacts.sql.
CREATE TABLE ayn_analytics_rehearsal.annual_review_requests (
  workspace_id text NOT NULL,
  artifact_id text NOT NULL,
  requester text NOT NULL REFERENCES ayn_office.identities(subject),
  requested_at_ms bigint NOT NULL,
  PRIMARY KEY (workspace_id,artifact_id),
  FOREIGN KEY (workspace_id,artifact_id)
    REFERENCES ayn_analytics_rehearsal.annual_drafts(workspace_id,artifact_id)
);
REVOKE ALL ON ayn_analytics_rehearsal.annual_review_requests FROM PUBLIC;
GRANT SELECT,INSERT ON ayn_analytics_rehearsal.annual_review_requests TO ayn_staging_iam_agenda;
