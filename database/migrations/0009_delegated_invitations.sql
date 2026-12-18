CREATE VIEW access_delegation_rules(parent_role, child_role, scope_kind) AS VALUES
  ('owner', 'assistant', 'workspace'),
  ('owner', 'administrator', 'workspace'),
  ('owner', 'treasurer', 'workspace'),
  ('assistant', 'event_lead', 'event'),
  ('event_lead', 'division_lead', 'division'),
  ('division_lead', 'member', 'inherit');

DROP VIEW redeemable_invitations;

DROP VIEW active_mandates;

CREATE VIEW active_mandates AS
WITH RECURSIVE active(id, subject, workspace_id, event_id, division_id, role, parent_id, starts_at, expires_at, revoked_at) AS (
  SELECT * FROM mandates
  WHERE parent_id IS NULL AND revoked_at IS NULL AND starts_at <= unixepoch() AND expires_at > unixepoch()
  UNION ALL
  SELECT child.* FROM mandates AS child
  JOIN active AS parent ON child.parent_id = parent.id
    AND child.workspace_id = parent.workspace_id
    AND (parent.event_id IS NULL OR child.event_id = parent.event_id)
    AND (parent.division_id IS NULL OR child.division_id = parent.division_id)
    AND child.expires_at <= parent.expires_at
  WHERE child.revoked_at IS NULL AND child.starts_at <= unixepoch() AND child.expires_at > unixepoch()
    AND EXISTS (SELECT 1 FROM access_delegation_rules AS r
      WHERE r.parent_role = parent.role AND r.child_role = child.role)
)
SELECT * FROM active;

CREATE VIEW redeemable_invitations AS
SELECT invitation.* FROM invitations AS invitation
LEFT JOIN active_mandates AS parent ON invitation.parent_id = parent.id
WHERE invitation.accepted_at IS NULL AND invitation.revoked_at IS NULL
  AND invitation.issued_at <= unixepoch() AND invitation.expires_at > unixepoch()
  AND (
    (invitation.role = 'owner' AND invitation.parent_id IS NULL)
    OR (
      parent.id IS NOT NULL AND parent.workspace_id = invitation.workspace_id
      AND (parent.event_id IS NULL OR invitation.event_id = parent.event_id)
      AND (parent.division_id IS NULL OR invitation.division_id = parent.division_id)
      AND invitation.membership_expires_at <= parent.expires_at
      AND EXISTS (SELECT 1 FROM access_delegation_rules AS r
        WHERE r.parent_role = parent.role AND r.child_role = invitation.role)
    )
  );

CREATE INDEX invitations_by_parent ON invitations(parent_id, issued_at DESC, id DESC);

CREATE INDEX invitations_pending_recipient ON invitations(parent_id, email, role, expires_at)
WHERE revoked_at IS NULL AND accepted_at IS NULL;

CREATE TRIGGER audit_delegated_invitation_issued
AFTER INSERT ON invitations
WHEN NEW.parent_id IS NOT NULL
BEGIN
  INSERT INTO access_audit(action, actor_subject, target_id, occurred_at)
    SELECT 'invitation.issued', subject, NEW.id, NEW.issued_at FROM mandates WHERE id = NEW.parent_id;
END;

CREATE TRIGGER audit_delegated_invitation_revoked
AFTER UPDATE OF revoked_at ON invitations
WHEN NEW.parent_id IS NOT NULL AND OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL AND NEW.accepted_at IS NULL
BEGIN
  INSERT INTO access_audit(action, actor_subject, target_id, occurred_at)
    SELECT 'invitation.revoked', subject, NEW.id, NEW.revoked_at FROM mandates WHERE id = NEW.parent_id;
END;
