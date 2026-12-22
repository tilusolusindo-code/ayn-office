BEGIN;
SET LOCAL search_path=ayn_office,pg_catalog;

CREATE TABLE secretariat_letters (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  id TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('incoming','outgoing')),
  reference TEXT NOT NULL CHECK (length(reference) BETWEEN 1 AND 100),
  letter_date TEXT NOT NULL,
  counterparty TEXT NOT NULL CHECK (length(counterparty) BETWEEN 1 AND 160),
  subject TEXT NOT NULL CHECK (length(subject) BETWEEN 1 AND 160),
  summary TEXT NOT NULL CHECK (length(summary)<=2000),
  status TEXT NOT NULL DEFAULT 'registered' CHECK (status IN ('registered','assigned','archived')),
  assigned_to TEXT REFERENCES mandates(id),
  instruction TEXT NOT NULL DEFAULT '' CHECK (length(instruction)<=1000),
  version BIGINT NOT NULL DEFAULT 1 CHECK (version BETWEEN 1 AND 9007199254740991),
  created_by TEXT NOT NULL REFERENCES mandates(id),
  updated_by TEXT NOT NULL REFERENCES mandates(id),
  updated_at BIGINT NOT NULL DEFAULT epoch_seconds(),
  PRIMARY KEY(workspace_id,id),
  UNIQUE(workspace_id,direction,reference),
  CHECK ((status<>'assigned' OR (direction='incoming' AND assigned_to IS NOT NULL AND length(instruction)>0))
    AND (status<>'registered' OR (assigned_to IS NULL AND instruction='')))
);

CREATE TABLE secretariat_letter_audit (
  workspace_id TEXT NOT NULL,
  letter_id TEXT NOT NULL,
  version BIGINT NOT NULL,
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  assigned_to TEXT REFERENCES mandates(id),
  status TEXT NOT NULL,
  instruction TEXT NOT NULL,
  occurred_at BIGINT NOT NULL,
  PRIMARY KEY(workspace_id,letter_id,version),
  FOREIGN KEY(workspace_id,letter_id) REFERENCES secretariat_letters(workspace_id,id)
);

ALTER TABLE secretariat_letters ENABLE ROW LEVEL SECURITY;
ALTER TABLE secretariat_letter_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON secretariat_letters,secretariat_letter_audit FROM PUBLIC;
GRANT SELECT,INSERT (workspace_id,id,direction,reference,letter_date,counterparty,subject,summary,created_by,updated_by)
  ON secretariat_letters TO ayn_staging_iam_agenda;
GRANT UPDATE (status,assigned_to,instruction,version,updated_by)
  ON secretariat_letters TO ayn_staging_iam_agenda;

CREATE POLICY secretariat_letter_read ON secretariat_letters FOR SELECT TO ayn_staging_iam_agenda
  USING (EXISTS(SELECT 1 FROM staging_actor() a WHERE a.workspace_id=secretariat_letters.workspace_id
    AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL));
CREATE POLICY secretariat_letter_create ON secretariat_letters FOR INSERT TO ayn_staging_iam_agenda
  WITH CHECK (status='registered' AND version=1 AND EXISTS(
    SELECT 1 FROM staging_actor() a WHERE a.workspace_id=secretariat_letters.workspace_id
      AND a.id=created_by AND a.id=updated_by AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL));
CREATE POLICY secretariat_letter_update ON secretariat_letters FOR UPDATE TO ayn_staging_iam_agenda
  USING (status<>'archived' AND EXISTS(
    SELECT 1 FROM staging_actor() a WHERE a.workspace_id=secretariat_letters.workspace_id
      AND a.event_id IS NULL AND a.division_id IS NULL AND (a.role='owner' OR
        (a.role='assistant' AND (direction='outgoing' OR (status='assigned' AND a.id=assigned_to))))))
  WITH CHECK (EXISTS(SELECT 1 FROM staging_actor() a WHERE a.workspace_id=secretariat_letters.workspace_id
    AND a.event_id IS NULL AND a.division_id IS NULL AND a.id=updated_by AND
      ((a.role='owner' AND status IN ('archived','assigned')) OR (a.role='assistant' AND status='archived'))));

CREATE FUNCTION validate_secretariat_letter_update() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,ayn_office AS $$
BEGIN
  IF NEW.version<>OLD.version+1 OR OLD.status='archived' THEN
    RAISE EXCEPTION 'invalid letter version or status' USING ERRCODE='23514';
  END IF;
  IF NEW.status='assigned' AND NEW.direction='incoming' THEN
    IF NOT EXISTS (SELECT 1 FROM staging_actor() a JOIN active_mandates m ON m.workspace_id=a.workspace_id
      WHERE a.id=NEW.updated_by AND a.workspace_id=NEW.workspace_id AND a.role='owner'
        AND a.event_id IS NULL AND a.division_id IS NULL AND m.id=NEW.assigned_to AND m.role='assistant'
        AND m.event_id IS NULL AND m.division_id IS NULL AND m.subject<>a.subject) THEN
      RAISE EXCEPTION 'invalid letter assignment' USING ERRCODE='23514';
    END IF;
  ELSIF NEW.status='archived' THEN
    IF NEW.assigned_to IS DISTINCT FROM OLD.assigned_to OR NEW.instruction IS DISTINCT FROM OLD.instruction THEN
      RAISE EXCEPTION 'invalid archive mutation' USING ERRCODE='23514';
    END IF;
  ELSE
    RAISE EXCEPTION 'invalid letter transition' USING ERRCODE='23514';
  END IF;
  NEW.updated_at=epoch_seconds();
  RETURN NEW;
END;
$$;

CREATE FUNCTION record_secretariat_letter() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,ayn_office AS $$
BEGIN
  INSERT INTO secretariat_letter_audit(workspace_id,letter_id,version,actor_mandate_id,assigned_to,status,instruction,occurred_at)
    VALUES (NEW.workspace_id,NEW.id,NEW.version,NEW.updated_by,NEW.assigned_to,NEW.status,NEW.instruction,NEW.updated_at);
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION validate_secretariat_letter_update(),record_secretariat_letter() FROM PUBLIC;
CREATE TRIGGER secretariat_letter_validate BEFORE UPDATE ON secretariat_letters
  FOR EACH ROW EXECUTE FUNCTION validate_secretariat_letter_update();
CREATE TRIGGER secretariat_letter_history AFTER INSERT OR UPDATE ON secretariat_letters
  FOR EACH ROW EXECUTE FUNCTION record_secretariat_letter();

COMMIT;
