BEGIN;
SET LOCAL search_path = ayn_office, pg_catalog;

CREATE TABLE pora_programs (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  id TEXT NOT NULL,
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 160),
  description TEXT NOT NULL CHECK (length(description) <= 2000),
  status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','active','completed','cancelled')),
  version BIGINT NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_by_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  updated_by_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  PRIMARY KEY (workspace_id, id)
);

CREATE TABLE pora_events (
  workspace_id TEXT NOT NULL,
  id TEXT NOT NULL,
  program_id TEXT NOT NULL,
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 160),
  description TEXT NOT NULL CHECK (length(description) <= 2000),
  venue TEXT NOT NULL CHECK (length(venue) <= 160),
  starts_at_ms BIGINT NOT NULL,
  ends_at_ms BIGINT NOT NULL CHECK (ends_at_ms > starts_at_ms),
  status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','active','completed','cancelled')),
  version BIGINT NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_by_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  updated_by_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  PRIMARY KEY (workspace_id, id),
  FOREIGN KEY (workspace_id, program_id) REFERENCES pora_programs(workspace_id, id),
  FOREIGN KEY (workspace_id, id) REFERENCES access_events(workspace_id, id) DEFERRABLE INITIALLY DEFERRED
);

CREATE INDEX pora_events_program ON pora_events(workspace_id, program_id, id);

CREATE TABLE pora_program_audit (
  workspace_id TEXT NOT NULL,
  program_id TEXT NOT NULL,
  version BIGINT NOT NULL,
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  previous_status TEXT,
  status TEXT NOT NULL,
  occurred_at BIGINT NOT NULL,
  PRIMARY KEY (workspace_id, program_id, version),
  FOREIGN KEY (workspace_id, program_id) REFERENCES pora_programs(workspace_id, id)
);

CREATE TABLE pora_event_audit (
  workspace_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  version BIGINT NOT NULL,
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  previous_status TEXT,
  status TEXT NOT NULL,
  occurred_at BIGINT NOT NULL,
  PRIMARY KEY (workspace_id, event_id, version),
  FOREIGN KEY (workspace_id, event_id) REFERENCES pora_events(workspace_id, id)
);

CREATE TABLE pora_division_audit (
  workspace_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  division_id TEXT NOT NULL,
  version BIGINT NOT NULL CHECK (version >= 1),
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  previous_name TEXT,
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 160),
  occurred_at BIGINT NOT NULL,
  CHECK ((version = 1) = (previous_name IS NULL)),
  PRIMARY KEY (workspace_id, event_id, division_id, version),
  FOREIGN KEY (workspace_id, event_id) REFERENCES pora_events(workspace_id, id),
  FOREIGN KEY (workspace_id, event_id, division_id) REFERENCES access_divisions(workspace_id, event_id, id) DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE pora_event_access_closures (
  workspace_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  closed_at BIGINT NOT NULL,
  PRIMARY KEY (workspace_id, event_id),
  FOREIGN KEY (workspace_id, event_id) REFERENCES pora_events(workspace_id, id)
);

CREATE INDEX mandates_event_closure ON mandates(workspace_id, event_id, id);

CREATE INDEX invitations_event_closure ON invitations(workspace_id, event_id)
WHERE accepted_at IS NULL AND revoked_at IS NULL;

ALTER TABLE pora_events ADD COLUMN synthetic_location_id TEXT
  CHECK (synthetic_location_id IN ('balai-utara','arena-utara','taman-selatan'));

-- AFTER INSERT avoids side effects on INSERT ... ON CONFLICT DO NOTHING.
CREATE FUNCTION record_pora_program() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, ayn_office AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    INSERT INTO pora_program_audit VALUES
      (NEW.workspace_id,NEW.id,NEW.version,NEW.created_by_mandate_id,NULL,NEW.status,NEW.created_at);
  ELSE
    INSERT INTO pora_program_audit VALUES
      (NEW.workspace_id,NEW.id,NEW.version,NEW.updated_by_mandate_id,OLD.status,NEW.status,NEW.updated_at);
  END IF;
  RETURN NULL;
END;
$$;

CREATE FUNCTION record_pora_event() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, ayn_office AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    INSERT INTO access_events(workspace_id,id,name) VALUES (NEW.workspace_id,NEW.id,NEW.name);
    INSERT INTO pora_event_audit VALUES
      (NEW.workspace_id,NEW.id,NEW.version,NEW.created_by_mandate_id,NULL,NEW.status,NEW.created_at);
  ELSE
    UPDATE access_events SET name=NEW.name WHERE workspace_id=NEW.workspace_id AND id=NEW.id;
    INSERT INTO pora_event_audit VALUES
      (NEW.workspace_id,NEW.id,NEW.version,NEW.updated_by_mandate_id,OLD.status,NEW.status,NEW.updated_at);
    IF OLD.status IN ('planned','active') AND NEW.status IN ('completed','cancelled') THEN
      INSERT INTO pora_event_access_closures(workspace_id,event_id,actor_mandate_id,closed_at)
        VALUES (NEW.workspace_id,NEW.id,NEW.updated_by_mandate_id,NEW.updated_at);
      UPDATE invitations SET revoked_at=NEW.updated_at
        WHERE workspace_id=NEW.workspace_id AND event_id=NEW.id
          AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at>NEW.updated_at;
      UPDATE mandates SET revoked_at=NEW.updated_at
        WHERE workspace_id=NEW.workspace_id AND event_id=NEW.id AND revoked_at IS NULL AND expires_at>NEW.updated_at;
    END IF;
  END IF;
  RETURN NULL;
END;
$$;

CREATE FUNCTION apply_pora_division() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, ayn_office AS $$
BEGIN
  IF NEW.version=1 THEN
    INSERT INTO access_divisions VALUES (NEW.workspace_id,NEW.event_id,NEW.division_id,NEW.name);
  ELSE
    UPDATE access_divisions SET name=NEW.name
      WHERE workspace_id=NEW.workspace_id AND event_id=NEW.event_id AND id=NEW.division_id;
  END IF;
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION audit_delegated_invitation() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, ayn_office AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    INSERT INTO access_audit(action,actor_subject,target_id,occurred_at)
      SELECT 'invitation.issued',subject,NEW.id,NEW.issued_at FROM mandates WHERE id=NEW.parent_id;
  ELSIF OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL AND NEW.accepted_at IS NULL THEN
    INSERT INTO access_audit(action,actor_subject,target_id,occurred_at)
      SELECT 'invitation.revoked',COALESCE(closer.subject,parent.subject),NEW.id,NEW.revoked_at
      FROM mandates parent LEFT JOIN pora_event_access_closures c
        ON c.workspace_id=NEW.workspace_id AND c.event_id=NEW.event_id AND c.closed_at=NEW.revoked_at
      LEFT JOIN mandates closer ON closer.id=c.actor_mandate_id WHERE parent.id=NEW.parent_id;
  END IF;
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION audit_mandate_lifecycle() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, ayn_office AS $$
BEGIN
  IF OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL THEN
    INSERT INTO access_audit(action,actor_subject,target_id,occurred_at,previous_expires_at)
      SELECT 'mandate.revoked',COALESCE(closer.subject,parent.subject),NEW.id,NEW.revoked_at,OLD.expires_at
      FROM mandates parent LEFT JOIN pora_event_access_closures c
        ON c.workspace_id=NEW.workspace_id AND c.event_id=NEW.event_id AND c.closed_at=NEW.revoked_at
      LEFT JOIN mandates closer ON closer.id=c.actor_mandate_id WHERE parent.id=NEW.parent_id;
  ELSIF NEW.expires_at>OLD.expires_at AND NEW.revoked_at IS NULL THEN
    INSERT INTO access_audit(action,actor_subject,target_id,occurred_at,previous_expires_at,new_expires_at)
      SELECT 'mandate.renewed',subject,NEW.id,epoch_seconds(),OLD.expires_at,NEW.expires_at FROM mandates WHERE id=NEW.parent_id;
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER record_pora_program AFTER INSERT OR UPDATE ON pora_programs
FOR EACH ROW EXECUTE FUNCTION record_pora_program();
CREATE TRIGGER record_pora_event AFTER INSERT OR UPDATE ON pora_events
FOR EACH ROW EXECUTE FUNCTION record_pora_event();
CREATE TRIGGER apply_pora_division AFTER INSERT ON pora_division_audit
FOR EACH ROW EXECUTE FUNCTION apply_pora_division();

ALTER TABLE pora_programs ENABLE ROW LEVEL SECURITY;
ALTER TABLE pora_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE pora_program_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE pora_event_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE pora_division_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE pora_event_access_closures ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON pora_programs,pora_events,pora_program_audit,pora_event_audit,pora_division_audit,pora_event_access_closures FROM PUBLIC;
REVOKE ALL ON FUNCTION record_pora_program(),record_pora_event(),apply_pora_division() FROM PUBLIC;
COMMIT;
