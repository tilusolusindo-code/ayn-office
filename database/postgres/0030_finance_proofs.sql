BEGIN;
SET LOCAL search_path=ayn_office,pg_catalog;

CREATE TABLE finance_proofs (
  workspace_id TEXT NOT NULL,
  entry_id TEXT NOT NULL,
  uploader_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  content_type TEXT NOT NULL CHECK (content_type IN ('application/pdf','image/png','image/jpeg')),
  byte_count INTEGER NOT NULL CHECK (byte_count BETWEEN 1 AND 5242880),
  digest TEXT NOT NULL CHECK (digest ~ '^[0-9a-f]{64}$'),
  storage_key TEXT NOT NULL UNIQUE CHECK (storage_key ~ '^finance/[0-9a-f-]{36}$'),
  uploaded_at BIGINT NOT NULL,
  PRIMARY KEY(workspace_id,entry_id),
  FOREIGN KEY(workspace_id,entry_id) REFERENCES finance_entries(workspace_id,id)
);
CREATE TABLE finance_proof_reads (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  entry_id TEXT NOT NULL,
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  read_at BIGINT NOT NULL,
  FOREIGN KEY(workspace_id,entry_id) REFERENCES finance_proofs(workspace_id,entry_id)
);
CREATE INDEX finance_proof_read_history ON finance_proof_reads(workspace_id,entry_id,read_at);

CREATE VIEW finance_proof_access WITH (security_invoker=true) AS
SELECT f.workspace_id,f.id AS entry_id,a.id AS mandate_id,a.subject=m.subject AS own,
  (a.subject=m.subject AND (f.status IN ('pending','approved') OR f.book_kind='personal')) AS can_upload
FROM staging_claim_actor() a JOIN finance_entries f ON f.workspace_id=a.workspace_id
JOIN mandates m ON m.id=f.submitted_by
WHERE f.direction='expense' AND (a.role<>'assistant' OR (f.kind='reimbursement' AND a.subject=m.subject));

-- Recheck after acquiring the same entry lock used by a competing ledger decision.
CREATE FUNCTION guard_finance_proof_upload() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,ayn_office AS $$
BEGIN
  PERFORM 1 FROM finance_entries f JOIN mandates m ON m.id=f.submitted_by
  JOIN staging_claim_actor() a ON a.workspace_id=f.workspace_id AND a.subject=m.subject
  WHERE f.workspace_id=NEW.workspace_id AND f.id=NEW.entry_id AND a.id=NEW.uploader_mandate_id
    AND f.direction='expense' AND (f.status IN ('pending','approved') OR f.book_kind='personal')
    AND (a.role<>'assistant' OR f.kind='reimbursement')
    AND (f.book_kind<>'personal' OR (a.role='owner' AND f.personal_subject=a.subject))
  FOR UPDATE OF f;
  IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM staging_claim_actor() a
    WHERE a.id=NEW.uploader_mandate_id AND a.workspace_id=NEW.workspace_id) THEN RETURN NULL; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER guard_finance_proof_upload BEFORE INSERT ON finance_proofs
  FOR EACH ROW EXECUTE FUNCTION guard_finance_proof_upload();

ALTER TABLE finance_proofs ENABLE ROW LEVEL SECURITY;
ALTER TABLE finance_proof_reads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON finance_proofs,finance_proof_reads,finance_proof_access FROM PUBLIC;
REVOKE ALL ON FUNCTION guard_finance_proof_upload() FROM PUBLIC;
GRANT SELECT ON finance_proofs,finance_proof_access TO ayn_staging_iam_agenda;
GRANT INSERT ON finance_proofs,finance_proof_reads TO ayn_staging_iam_agenda;

CREATE POLICY staging_proof_read ON finance_proofs FOR SELECT TO ayn_staging_iam_agenda
  USING (EXISTS(SELECT 1 FROM finance_proof_access a
    WHERE a.workspace_id=finance_proofs.workspace_id AND a.entry_id=finance_proofs.entry_id));
CREATE POLICY staging_proof_insert ON finance_proofs FOR INSERT TO ayn_staging_iam_agenda
  WITH CHECK (EXISTS(SELECT 1 FROM finance_proof_access a WHERE a.workspace_id=finance_proofs.workspace_id
    AND a.entry_id=finance_proofs.entry_id AND a.mandate_id=uploader_mandate_id AND a.can_upload));
CREATE POLICY staging_proof_read_audit ON finance_proof_reads FOR INSERT TO ayn_staging_iam_agenda
  WITH CHECK (EXISTS(SELECT 1 FROM finance_proof_access a WHERE a.workspace_id=finance_proof_reads.workspace_id
    AND a.entry_id=finance_proof_reads.entry_id AND a.mandate_id=actor_mandate_id));

COMMIT;
