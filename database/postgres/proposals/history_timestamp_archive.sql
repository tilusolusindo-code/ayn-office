-- Unapplied proposal: preserve selected source evidence without replacing
-- operational tables or replaying historical changes as new business activity.
-- This schema must not be exposed by the Data API or granted to runtime roles.
BEGIN;
CREATE SCHEMA ayn_history_archive;
REVOKE ALL ON SCHEMA ayn_history_archive FROM PUBLIC;

CREATE TABLE ayn_history_archive.source_batches (
  batch_id TEXT PRIMARY KEY CHECK (length(batch_id) BETWEEN 1 AND 128),
  extract_digest TEXT NOT NULL UNIQUE CHECK (extract_digest ~ '^[0-9a-f]{64}$')
);

CREATE TABLE ayn_history_archive.workspace_scopes (
  batch_id TEXT NOT NULL REFERENCES ayn_history_archive.source_batches(batch_id),
  workspace_id TEXT NOT NULL CHECK (length(workspace_id) BETWEEN 1 AND 160),
  PRIMARY KEY (batch_id,workspace_id)
);
CREATE TABLE ayn_history_archive.mandate_refs (
  batch_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  mandate_id TEXT NOT NULL CHECK (length(mandate_id) BETWEEN 1 AND 160),
  PRIMARY KEY (batch_id,workspace_id,mandate_id),
  FOREIGN KEY (batch_id,workspace_id) REFERENCES ayn_history_archive.workspace_scopes(batch_id,workspace_id)
);

CREATE TABLE ayn_history_archive.letter_refs (
  batch_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  letter_id TEXT NOT NULL CHECK (length(letter_id) BETWEEN 1 AND 160),
  PRIMARY KEY (batch_id,workspace_id,letter_id),
  FOREIGN KEY (batch_id,workspace_id) REFERENCES ayn_history_archive.workspace_scopes(batch_id,workspace_id)
);
CREATE TABLE ayn_history_archive.letter_audit (
  batch_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  letter_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version>=1),
  actor_mandate_id TEXT NOT NULL,
  assigned_to TEXT,
  status TEXT NOT NULL CHECK (status IN ('registered','assigned','archived')),
  instruction TEXT NOT NULL CHECK (length(instruction)<=1000),
  occurred_at BIGINT NOT NULL CHECK (occurred_at>=0),
  PRIMARY KEY (batch_id,workspace_id,letter_id,version),
  FOREIGN KEY (batch_id,workspace_id,letter_id) REFERENCES ayn_history_archive.letter_refs(batch_id,workspace_id,letter_id),
  FOREIGN KEY (batch_id,workspace_id,actor_mandate_id) REFERENCES ayn_history_archive.mandate_refs(batch_id,workspace_id,mandate_id),
  FOREIGN KEY (batch_id,workspace_id,assigned_to) REFERENCES ayn_history_archive.mandate_refs(batch_id,workspace_id,mandate_id)
);

CREATE TABLE ayn_history_archive.checklist_item_refs (
  batch_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  task_id TEXT NOT NULL CHECK (length(task_id) BETWEEN 1 AND 160),
  item_id TEXT NOT NULL CHECK (length(item_id) BETWEEN 1 AND 160),
  PRIMARY KEY (batch_id,workspace_id,task_id,item_id),
  FOREIGN KEY (batch_id,workspace_id) REFERENCES ayn_history_archive.workspace_scopes(batch_id,workspace_id)
);
CREATE TABLE ayn_history_archive.checklist_audit (
  batch_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  item_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version>=2),
  actor_mandate_id TEXT NOT NULL,
  previous_state TEXT CHECK (previous_state IN ('open','done')),
  state TEXT NOT NULL CHECK (state IN ('open','done','removed')),
  occurred_at BIGINT NOT NULL CHECK (occurred_at>=0),
  PRIMARY KEY (batch_id,workspace_id,task_id,version),
  FOREIGN KEY (batch_id,workspace_id,task_id,item_id)
    REFERENCES ayn_history_archive.checklist_item_refs(batch_id,workspace_id,task_id,item_id),
  FOREIGN KEY (batch_id,workspace_id,actor_mandate_id) REFERENCES ayn_history_archive.mandate_refs(batch_id,workspace_id,mandate_id)
);

-- Admin-only proposal: no application grants or policies. Nothing references
-- mutable operational rows, so current operational deletes cannot erase evidence.
CREATE FUNCTION ayn_history_archive.deny_mutation() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
  RAISE EXCEPTION 'Archived history is append-only' USING ERRCODE='55000';
END;
$$;
REVOKE ALL ON FUNCTION ayn_history_archive.deny_mutation() FROM PUBLIC;
DO $$
DECLARE relation TEXT;
BEGIN
  FOREACH relation IN ARRAY ARRAY[
    'source_batches','workspace_scopes','mandate_refs','letter_refs',
    'letter_audit','checklist_item_refs','checklist_audit'
  ] LOOP
    EXECUTE format('ALTER TABLE ayn_history_archive.%I ENABLE ROW LEVEL SECURITY',relation);
    EXECUTE format('CREATE TRIGGER archive_immutable BEFORE UPDATE OR DELETE OR TRUNCATE
      ON ayn_history_archive.%I FOR EACH STATEMENT EXECUTE FUNCTION ayn_history_archive.deny_mutation()',relation);
  END LOOP;
END;
$$;
REVOKE ALL ON ALL TABLES IN SCHEMA ayn_history_archive FROM PUBLIC;
COMMIT;
