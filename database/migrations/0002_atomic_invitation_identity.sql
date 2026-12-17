DROP TRIGGER issue_mandate_after_accept;

CREATE TRIGGER issue_mandate_after_accept
AFTER UPDATE OF accepted_at ON invitations
WHEN OLD.accepted_at IS NULL AND NEW.accepted_at IS NOT NULL
BEGIN
  INSERT INTO identities(subject, email, created_at)
    VALUES (NEW.accepted_subject, NEW.email, NEW.accepted_at)
    ON CONFLICT(subject) DO NOTHING;
  INSERT INTO mandates (
    id, subject, workspace_id, event_id, division_id, role, parent_id, starts_at, expires_at
  ) VALUES (
    NEW.id, NEW.accepted_subject, NEW.workspace_id, NEW.event_id, NEW.division_id, NEW.role,
    NEW.parent_id, NEW.accepted_at, NEW.membership_expires_at
  );
  INSERT INTO access_audit (action, actor_subject, target_id, occurred_at)
    VALUES ('invitation.accepted', NEW.accepted_subject, NEW.id, NEW.accepted_at);
END;
