ALTER TABLE access_audit ADD COLUMN previous_expires_at INTEGER;

ALTER TABLE access_audit ADD COLUMN new_expires_at INTEGER;

CREATE TRIGGER audit_mandate_renewed
AFTER UPDATE OF expires_at ON mandates
WHEN NEW.parent_id IS NOT NULL AND NEW.expires_at > OLD.expires_at AND NEW.revoked_at IS NULL
BEGIN
  INSERT INTO access_audit(action, actor_subject, target_id, occurred_at, previous_expires_at, new_expires_at)
    SELECT 'mandate.renewed', subject, NEW.id, unixepoch(), OLD.expires_at, NEW.expires_at
    FROM mandates WHERE id = NEW.parent_id;
END;

CREATE TRIGGER audit_mandate_revoked
AFTER UPDATE OF revoked_at ON mandates
WHEN NEW.parent_id IS NOT NULL AND OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL
BEGIN
  INSERT INTO access_audit(action, actor_subject, target_id, occurred_at, previous_expires_at)
    SELECT 'mandate.revoked', subject, NEW.id, NEW.revoked_at, OLD.expires_at
    FROM mandates WHERE id = NEW.parent_id;
END;
