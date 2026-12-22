-- Disposable PGlite extension; apply only after campaign-register.sql.
CREATE TABLE ayn_campaign_fixture.completions (
  workspace_id text NOT NULL,
  campaign_id text NOT NULL,
  entry_id text NOT NULL,
  request_id text NOT NULL CHECK (request_id ~ '^fixture-[a-z0-9-]{1,60}$'),
  actor_mandate_id text NOT NULL REFERENCES ayn_office.mandates(id),
  actor_subject text NOT NULL REFERENCES ayn_office.identities(subject),
  planned_version integer NOT NULL CHECK (planned_version>0 AND planned_version<2147483647),
  occurred_ms bigint NOT NULL,
  recorded_ms bigint NOT NULL CHECK (recorded_ms>=occurred_ms),
  evidence_ref text CHECK (evidence_ref ~ '^fixture-[a-z0-9-]{1,60}$'),
  PRIMARY KEY (workspace_id,campaign_id,entry_id),
  UNIQUE (workspace_id,campaign_id,request_id),
  FOREIGN KEY (workspace_id,campaign_id,entry_id)
    REFERENCES ayn_campaign_fixture.entries(workspace_id,campaign_id,id)
);
REVOKE ALL ON ayn_campaign_fixture.completions FROM PUBLIC;
GRANT SELECT, INSERT ON ayn_campaign_fixture.completions TO ayn_staging_iam_agenda;
