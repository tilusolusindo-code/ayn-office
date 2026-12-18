BEGIN;
SET LOCAL search_path = ayn_office, pg_catalog;

CREATE TABLE access_notifications (
  id TEXT PRIMARY KEY DEFAULT replace(pg_catalog.gen_random_uuid()::text,'-',''),
  audit_id BIGINT NOT NULL UNIQUE REFERENCES access_audit(id) ON DELETE CASCADE,
  recipient_subject TEXT NOT NULL REFERENCES identities(subject),
  mandate_id TEXT NOT NULL REFERENCES mandates(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('granted','renewed','handover','revoked')),
  created_at BIGINT NOT NULL,
  read_at BIGINT
);
ALTER TABLE access_notifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON access_notifications FROM PUBLIC;
CREATE INDEX access_notifications_inbox ON access_notifications(recipient_subject,created_at DESC,id DESC);

CREATE FUNCTION prepare_invitation_identity() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, ayn_office AS $$
BEGIN
  INSERT INTO identities(subject,email,created_at)
    VALUES (NEW.accepted_subject,NEW.email,NEW.accepted_at) ON CONFLICT DO NOTHING;
  IF NOT EXISTS (SELECT 1 FROM identities WHERE subject=NEW.accepted_subject AND email=NEW.email) THEN
    RAISE EXCEPTION USING ERRCODE='P1001', MESSAGE='Invitation identity conflict';
  END IF;
  RETURN NEW;
END;
$$;

CREATE FUNCTION apply_invitation_acceptance() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, ayn_office AS $$
BEGIN
  INSERT INTO mandates(id,subject,workspace_id,event_id,division_id,role,parent_id,starts_at,expires_at)
    VALUES (NEW.id,NEW.accepted_subject,NEW.workspace_id,NEW.event_id,NEW.division_id,NEW.role,
      NEW.parent_id,NEW.accepted_at,NEW.membership_expires_at);
  IF NEW.replaces_mandate_id IS NOT NULL THEN
    UPDATE mandates SET parent_id=NEW.id
    WHERE id IN (SELECT id FROM active_mandates WHERE parent_id=NEW.replaces_mandate_id);
    UPDATE mandates SET revoked_at=NEW.accepted_at WHERE id=NEW.replaces_mandate_id;
  END IF;
  INSERT INTO access_audit(action,actor_subject,target_id,occurred_at,previous_mandate_id)
    VALUES (CASE WHEN NEW.replaces_mandate_id IS NULL THEN 'invitation.accepted' ELSE 'mandate.handover.accepted' END,
      NEW.accepted_subject,NEW.id,NEW.accepted_at,NEW.replaces_mandate_id);
  RETURN NULL;
END;
$$;

CREATE FUNCTION audit_delegated_invitation() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, ayn_office AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    INSERT INTO access_audit(action,actor_subject,target_id,occurred_at)
      SELECT 'invitation.issued',subject,NEW.id,NEW.issued_at FROM mandates WHERE id=NEW.parent_id;
  ELSIF OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL AND NEW.accepted_at IS NULL THEN
    INSERT INTO access_audit(action,actor_subject,target_id,occurred_at)
      SELECT 'invitation.revoked',subject,NEW.id,NEW.revoked_at FROM mandates WHERE id=NEW.parent_id;
  END IF;
  RETURN NULL;
END;
$$;

CREATE FUNCTION audit_mandate_lifecycle() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, ayn_office AS $$
BEGIN
  IF OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL THEN
    INSERT INTO access_audit(action,actor_subject,target_id,occurred_at,previous_expires_at)
      SELECT 'mandate.revoked',subject,NEW.id,NEW.revoked_at,OLD.expires_at FROM mandates WHERE id=NEW.parent_id;
  ELSIF NEW.expires_at>OLD.expires_at AND NEW.revoked_at IS NULL THEN
    INSERT INTO access_audit(action,actor_subject,target_id,occurred_at,previous_expires_at,new_expires_at)
      SELECT 'mandate.renewed',subject,NEW.id,epoch_seconds(),OLD.expires_at,NEW.expires_at FROM mandates WHERE id=NEW.parent_id;
  END IF;
  RETURN NULL;
END;
$$;

CREATE FUNCTION notify_access_change() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, ayn_office AS $$
BEGIN
  INSERT INTO access_notifications(audit_id,recipient_subject,mandate_id,kind,created_at)
    SELECT NEW.id,m.subject,m.id,CASE NEW.action
      WHEN 'invitation.accepted' THEN 'granted'
      WHEN 'mandate.renewed' THEN 'renewed'
      WHEN 'mandate.handover.accepted' THEN 'handover'
      WHEN 'mandate.revoked' THEN 'revoked'
    END,NEW.occurred_at FROM mandates m WHERE m.id=NEW.target_id;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION prepare_invitation_identity(),apply_invitation_acceptance(),audit_delegated_invitation(),
  audit_mandate_lifecycle(),notify_access_change() FROM PUBLIC;

CREATE TRIGGER prepare_invitation_identity BEFORE UPDATE OF accepted_at ON invitations FOR EACH ROW
WHEN (OLD.accepted_at IS NULL AND NEW.accepted_at IS NOT NULL) EXECUTE FUNCTION prepare_invitation_identity();
CREATE TRIGGER apply_invitation_acceptance AFTER UPDATE OF accepted_at ON invitations FOR EACH ROW
WHEN (OLD.accepted_at IS NULL AND NEW.accepted_at IS NOT NULL) EXECUTE FUNCTION apply_invitation_acceptance();
CREATE TRIGGER audit_invitation_issued AFTER INSERT ON invitations FOR EACH ROW
WHEN (NEW.parent_id IS NOT NULL) EXECUTE FUNCTION audit_delegated_invitation();
CREATE TRIGGER audit_invitation_revoked AFTER UPDATE OF revoked_at ON invitations FOR EACH ROW
WHEN (NEW.parent_id IS NOT NULL) EXECUTE FUNCTION audit_delegated_invitation();
CREATE TRIGGER audit_mandate_lifecycle AFTER UPDATE OF expires_at,revoked_at ON mandates FOR EACH ROW
WHEN (NEW.parent_id IS NOT NULL) EXECUTE FUNCTION audit_mandate_lifecycle();
CREATE TRIGGER notify_access_change AFTER INSERT ON access_audit FOR EACH ROW
WHEN (NEW.action IN ('invitation.accepted','mandate.renewed','mandate.handover.accepted','mandate.revoked'))
EXECUTE FUNCTION notify_access_change();
COMMIT;
