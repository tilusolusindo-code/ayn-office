BEGIN;
SET LOCAL search_path = ayn_office, pg_catalog;

-- Role change: the owner moves a person to another workspace-level role in one step.
-- The new mandate is opened and the old one closed atomically. The person is told "access granted",
-- not "revoked", so the lifecycle audit stands down for a mandate that a role-change audit row replaced.
CREATE OR REPLACE FUNCTION audit_mandate_lifecycle() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, ayn_office AS $$
BEGIN
  IF OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM access_audit WHERE action='mandate.role_changed' AND previous_mandate_id=NEW.id) THEN
      RETURN NULL;
    END IF;
    INSERT INTO access_audit(action,actor_subject,target_id,occurred_at,previous_expires_at)
      SELECT 'mandate.revoked',subject,NEW.id,NEW.revoked_at,OLD.expires_at FROM mandates WHERE id=NEW.parent_id;
  ELSIF NEW.expires_at>OLD.expires_at AND NEW.revoked_at IS NULL THEN
    INSERT INTO access_audit(action,actor_subject,target_id,occurred_at,previous_expires_at,new_expires_at)
      SELECT 'mandate.renewed',subject,NEW.id,epoch_seconds(),OLD.expires_at,NEW.expires_at FROM mandates WHERE id=NEW.parent_id;
  END IF;
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION notify_access_change() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, ayn_office AS $$
BEGIN
  INSERT INTO access_notifications(audit_id,recipient_subject,mandate_id,kind,created_at)
    SELECT NEW.id,m.subject,m.id,CASE NEW.action
      WHEN 'invitation.accepted' THEN 'granted'
      WHEN 'mandate.role_changed' THEN 'granted'
      WHEN 'mandate.renewed' THEN 'renewed'
      WHEN 'mandate.handover.accepted' THEN 'handover'
      WHEN 'mandate.revoked' THEN 'revoked'
    END,NEW.occurred_at FROM mandates m WHERE m.id=NEW.target_id;
  RETURN NULL;
END;
$$;

-- The notification trigger only fires for listed actions; add the role change to that list.
DROP TRIGGER notify_access_change ON access_audit;
CREATE TRIGGER notify_access_change AFTER INSERT ON access_audit FOR EACH ROW
WHEN (NEW.action IN ('invitation.accepted','mandate.renewed','mandate.handover.accepted','mandate.revoked','mandate.role_changed'))
EXECUTE FUNCTION notify_access_change();

-- The caller has already proved who the actor is (session, identity and workspace lock). This function
-- re-checks everything the data can prove and fails closed with a plain outcome code.
CREATE FUNCTION change_mandate_role(actor_id TEXT, target_id TEXT, expected_role TEXT, next_role TEXT, next_id TEXT)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, ayn_office AS $$
DECLARE
  actor mandates%ROWTYPE;
  target mandates%ROWTYPE;
  at_s BIGINT := epoch_seconds();
  until_s BIGINT;
BEGIN
  SELECT m.* INTO actor FROM active_mandates m WHERE m.id=actor_id AND m.role='owner';
  IF NOT FOUND THEN RETURN 'not_found'; END IF;

  SELECT m.* INTO target FROM active_mandates m
  WHERE m.id=target_id AND m.workspace_id=actor.workspace_id AND m.subject<>actor.subject
    AND EXISTS (
      WITH RECURSIVE tree(id) AS (
        SELECT c.id FROM active_mandates c WHERE c.parent_id=actor.id
        UNION ALL
        SELECT c.id FROM active_mandates c JOIN tree t ON c.parent_id=t.id
      ) SELECT 1 FROM tree WHERE tree.id=m.id);
  IF NOT FOUND THEN RETURN 'not_found'; END IF;

  IF target.role<>expected_role OR target.role=next_role THEN RETURN 'conflict'; END IF;
  IF NOT EXISTS (SELECT 1 FROM access_delegation_rules r
    WHERE r.parent_role='owner' AND r.child_role=next_role AND r.scope_kind='workspace') THEN
    RETURN 'invalid_role';
  END IF;
  IF EXISTS (SELECT 1 FROM active_mandates c WHERE c.parent_id=target.id) THEN RETURN 'has_children'; END IF;
  IF EXISTS (SELECT 1 FROM active_mandates c
    WHERE c.subject=target.subject AND c.workspace_id=target.workspace_id AND c.role=next_role) THEN
    RETURN 'conflict';
  END IF;

  until_s := LEAST(target.expires_at, actor.expires_at);
  INSERT INTO mandates(id,subject,workspace_id,event_id,division_id,role,parent_id,starts_at,expires_at)
    VALUES (next_id,target.subject,target.workspace_id,NULL,NULL,next_role,actor.id,at_s,until_s);
  INSERT INTO access_audit(action,actor_subject,target_id,occurred_at,previous_expires_at,new_expires_at,previous_mandate_id)
    VALUES ('mandate.role_changed',actor.subject,next_id,at_s,target.expires_at,until_s,target.id);
  UPDATE mandates SET revoked_at=at_s WHERE id=target.id;
  RETURN 'changed';
END;
$$;

REVOKE ALL ON FUNCTION change_mandate_role(TEXT,TEXT,TEXT,TEXT,TEXT) FROM PUBLIC;
COMMIT;
