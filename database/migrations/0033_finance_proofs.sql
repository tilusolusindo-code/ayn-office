CREATE TABLE finance_proofs (
  workspace_id TEXT NOT NULL,
  entry_id TEXT NOT NULL,
  uploader_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  name TEXT NOT NULL,
  content_type TEXT NOT NULL CHECK (content_type IN ('application/pdf','image/png','image/jpeg')),
  byte_count INTEGER NOT NULL CHECK (byte_count BETWEEN 1 AND 5242880),
  digest TEXT NOT NULL CHECK (length(digest)=64),
  storage_key TEXT NOT NULL UNIQUE,
  uploaded_at INTEGER NOT NULL,
  PRIMARY KEY(workspace_id,entry_id),
  FOREIGN KEY(workspace_id,entry_id) REFERENCES finance_entries(workspace_id,id)
) STRICT;

CREATE TABLE finance_proof_reads (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  entry_id TEXT NOT NULL,
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  read_at INTEGER NOT NULL,
  FOREIGN KEY(workspace_id,entry_id) REFERENCES finance_proofs(workspace_id,entry_id)
) STRICT;

CREATE INDEX finance_proof_read_history ON finance_proof_reads(workspace_id,entry_id,read_at);
