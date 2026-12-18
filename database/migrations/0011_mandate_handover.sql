ALTER TABLE invitations ADD COLUMN replaces_mandate_id TEXT REFERENCES mandates(id);

ALTER TABLE access_audit ADD COLUMN previous_mandate_id TEXT REFERENCES mandates(id);

CREATE INDEX invitations_pending_handover ON invitations(replaces_mandate_id, membership_expires_at, expires_at)
WHERE replaces_mandate_id IS NOT NULL AND accepted_at IS NULL AND revoked_at IS NULL;

CREATE VIEW eligible_mandate_handovers AS
SELECT i.id AS invitation_id
FROM invitations AS i
JOIN active_mandates AS old ON old.id = i.replaces_mandate_id
JOIN identities AS holder ON holder.subject = old.subject
WHERE i.parent_id = old.parent_id AND i.workspace_id = old.workspace_id
  AND i.event_id IS old.event_id AND i.division_id IS old.division_id AND i.role = old.role
  AND i.membership_expires_at = old.expires_at AND i.email <> holder.email
  AND NOT EXISTS (
    SELECT 1 FROM identities AS recipient JOIN active_mandates AS current ON current.subject = recipient.subject
    WHERE recipient.email = i.email AND current.workspace_id = old.workspace_id
      AND current.event_id IS old.event_id AND current.division_id IS old.division_id AND current.role = old.role
  );

DROP VIEW redeemable_invitations;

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
  )
  AND (invitation.replaces_mandate_id IS NULL OR EXISTS (
    SELECT 1 FROM eligible_mandate_handovers AS h WHERE h.invitation_id = invitation.id
  ));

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
  UPDATE mandates SET parent_id = NEW.id
    WHERE parent_id = NEW.replaces_mandate_id AND id IN (
      SELECT id FROM active_mandates WHERE parent_id = NEW.replaces_mandate_id
    );
  UPDATE mandates SET revoked_at = NEW.accepted_at WHERE id = NEW.replaces_mandate_id;
  INSERT INTO access_audit (action, actor_subject, target_id, occurred_at, previous_mandate_id)
    VALUES (
      CASE WHEN NEW.replaces_mandate_id IS NULL THEN 'invitation.accepted' ELSE 'mandate.handover.accepted' END,
      NEW.accepted_subject, NEW.id, NEW.accepted_at, NEW.replaces_mandate_id
    );
END;
