-- Add only to disposable PGlite, after campaign-register.sql and campaign-completion.sql.
CREATE TABLE ayn_campaign_fixture.plan_actions (
  workspace_id text NOT NULL,
  campaign_id text NOT NULL,
  entry_id text NOT NULL,
  request_id text NOT NULL CHECK (request_id ~ '^fixture-[a-z0-9-]{1,60}$'),
  actor_mandate_id text NOT NULL REFERENCES ayn_office.mandates(id),
  actor_subject text NOT NULL REFERENCES ayn_office.identities(subject),
  action text NOT NULL CHECK (action IN ('create','cancel')),
  version integer NOT NULL CHECK (version>0),
  input jsonb NOT NULL,
  before_plan jsonb,
  after_plan jsonb NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  PRIMARY KEY (workspace_id,campaign_id,request_id),
  UNIQUE (workspace_id,campaign_id,entry_id,action),
  FOREIGN KEY (workspace_id,campaign_id,entry_id)
    REFERENCES ayn_campaign_fixture.entries(workspace_id,campaign_id,id),
  CHECK ((action='create' AND version=1 AND before_plan IS NULL) OR
         (action='cancel' AND version>1 AND before_plan IS NOT NULL))
);
REVOKE ALL ON ayn_campaign_fixture.plan_actions FROM PUBLIC;
GRANT SELECT,INSERT ON ayn_campaign_fixture.plan_actions TO ayn_staging_iam_agenda;
GRANT INSERT (workspace_id,campaign_id,id,title,kind,status,starts_ms,ends_ms,version),
  UPDATE (status,version) ON ayn_campaign_fixture.entries TO ayn_staging_iam_agenda;

-- Completion and cancellation share the lock of the immutable identity of the
-- plan. Recheck the current version/status after obtaining the row lock rather
-- than trusting the completion statement's earlier selection.
CREATE FUNCTION ayn_campaign_fixture.lock_planned_completion() RETURNS trigger
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog AS $$
DECLARE found_status text; found_version integer;
BEGIN
  SELECT status,version INTO found_status,found_version FROM ayn_campaign_fixture.entries
    WHERE workspace_id=NEW.workspace_id AND campaign_id=NEW.campaign_id AND id=NEW.entry_id
    FOR UPDATE;
  IF NOT FOUND OR found_status<>'planned' OR found_version<>NEW.planned_version THEN
    RETURN NULL;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER fixture_lock_planned_completion
  BEFORE INSERT ON ayn_campaign_fixture.completions
  FOR EACH ROW EXECUTE FUNCTION ayn_campaign_fixture.lock_planned_completion();
