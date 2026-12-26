BEGIN;
SET LOCAL search_path = ayn_office, pg_catalog;

-- Re-check the authenticated database session inside the SECURITY DEFINER boundary.
-- A caller-controlled ayn.subject GUC alone is not an identity proof.
CREATE OR REPLACE FUNCTION change_mandate_role(actor_id TEXT, target_id TEXT, expected_role TEXT, next_role TEXT, next_id TEXT)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, ayn_office AS $$
DECLARE
  actor mandates%ROWTYPE;
  target mandates%ROWTYPE;
  at_s BIGINT := epoch_seconds();
  until_s BIGINT;
  verified_subject TEXT := verified_staging_subject();
BEGIN
  SELECT m.* INTO actor FROM active_mandates m
  WHERE m.id=actor_id AND m.role='owner' AND m.subject=verified_subject;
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

-- Notification reads and read-state changes are recipient-scoped to a verified session.
DROP POLICY staging_iam_agenda_read ON access_notifications;
CREATE POLICY staging_iam_agenda_read ON access_notifications
  FOR SELECT TO ayn_staging_iam_agenda
  USING (recipient_subject=verified_staging_subject());

DROP POLICY staging_iam_agenda_update ON access_notifications;
CREATE POLICY staging_iam_agenda_update ON access_notifications
  FOR UPDATE TO ayn_staging_iam_agenda
  USING (recipient_subject=verified_staging_subject())
  WITH CHECK (recipient_subject=verified_staging_subject());

-- The audit trigger is the only writer of access notifications.
ALTER FUNCTION notify_access_change() SECURITY DEFINER;
REVOKE ALL ON FUNCTION notify_access_change() FROM PUBLIC;
REVOKE INSERT ON access_notifications FROM ayn_staging_iam_agenda;

COMMIT;
