BEGIN;
SET LOCAL search_path=ayn_office,pg_catalog;

-- No historical classification is inferred or backfilled. Rows are only
-- inserted by a separately approved provenance steward; no app write grant.
CREATE TABLE finance_annual_cash_classifications (
  workspace_id text NOT NULL,
  entry_id text NOT NULL,
  entry_version integer NOT NULL CHECK (entry_version>0),
  classification text NOT NULL CHECK (classification IN ('external','internal_transfer')),
  paired_entry_id text,
  paired_entry_version integer CHECK (paired_entry_version>0),
  evidence_ref text NOT NULL CHECK (evidence_ref ~ '^[A-Za-z0-9_-]{8,100}$'),
  verified_by text NOT NULL REFERENCES mandates(id),
  verified_at_ms bigint NOT NULL CHECK (verified_at_ms>=0),
  PRIMARY KEY(workspace_id,entry_id,entry_version),
  FOREIGN KEY(workspace_id,entry_id,entry_version)
    REFERENCES finance_entry_audit(workspace_id,entry_id,version),
  FOREIGN KEY(workspace_id,paired_entry_id,paired_entry_version)
    REFERENCES finance_entry_audit(workspace_id,entry_id,version),
  CHECK ((classification='external' AND paired_entry_id IS NULL AND paired_entry_version IS NULL)
    OR (classification='internal_transfer' AND paired_entry_id IS NOT NULL AND paired_entry_id<>entry_id
      AND paired_entry_version IS NOT NULL))
);

-- Preserve versioned evidence. Corrections need a separately approved
-- supersession workflow; the reporting role cannot write or replace evidence.
ALTER TABLE finance_annual_cash_classifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON finance_annual_cash_classifications FROM PUBLIC;
GRANT SELECT ON finance_annual_cash_classifications TO ayn_staging_iam_agenda;
CREATE POLICY finance_annual_cash_classification_read ON finance_annual_cash_classifications
  FOR SELECT TO ayn_staging_iam_agenda USING (EXISTS (
    SELECT 1 FROM staging_finance_actor() a WHERE a.workspace_id=finance_annual_cash_classifications.workspace_id
  ));
COMMIT;
