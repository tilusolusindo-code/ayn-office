CREATE TABLE pora_event_access_closures (
  workspace_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  closed_at INTEGER NOT NULL,
  PRIMARY KEY (workspace_id, event_id),
  FOREIGN KEY (workspace_id, event_id) REFERENCES pora_events(workspace_id, id)
) STRICT;

CREATE INDEX mandates_event_closure ON mandates(workspace_id, event_id, id);

CREATE INDEX invitations_event_closure ON invitations(workspace_id, event_id)
WHERE accepted_at IS NULL AND revoked_at IS NULL;

DROP TRIGGER audit_mandate_revoked;

CREATE TRIGGER audit_mandate_revoked
AFTER UPDATE OF revoked_at ON mandates
WHEN NEW.parent_id IS NOT NULL AND OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL
BEGIN
  INSERT INTO access_audit(action, actor_subject, target_id, occurred_at, previous_expires_at)
    SELECT 'mandate.revoked', COALESCE(closer.subject, parent.subject), NEW.id, NEW.revoked_at, OLD.expires_at
    FROM mandates AS parent
    LEFT JOIN pora_event_access_closures AS c
      ON c.workspace_id = NEW.workspace_id AND c.event_id = NEW.event_id AND c.closed_at = NEW.revoked_at
    LEFT JOIN mandates AS closer ON closer.id = c.actor_mandate_id
    WHERE parent.id = NEW.parent_id;
END;

DROP TRIGGER audit_delegated_invitation_revoked;

CREATE TRIGGER audit_delegated_invitation_revoked
AFTER UPDATE OF revoked_at ON invitations
WHEN NEW.parent_id IS NOT NULL AND OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL AND NEW.accepted_at IS NULL
BEGIN
  INSERT INTO access_audit(action, actor_subject, target_id, occurred_at)
    SELECT 'invitation.revoked', COALESCE(closer.subject, parent.subject), NEW.id, NEW.revoked_at
    FROM mandates AS parent
    LEFT JOIN pora_event_access_closures AS c
      ON c.workspace_id = NEW.workspace_id AND c.event_id = NEW.event_id AND c.closed_at = NEW.revoked_at
    LEFT JOIN mandates AS closer ON closer.id = c.actor_mandate_id
    WHERE parent.id = NEW.parent_id;
END;

CREATE TRIGGER pora_close_event_access
AFTER INSERT ON pora_event_access_closures
BEGIN
  UPDATE invitations SET revoked_at = NEW.closed_at
    WHERE workspace_id = NEW.workspace_id AND event_id = NEW.event_id
      AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > NEW.closed_at;
  UPDATE mandates SET revoked_at = NEW.closed_at
    WHERE workspace_id = NEW.workspace_id AND event_id = NEW.event_id
      AND revoked_at IS NULL AND expires_at > NEW.closed_at;
END;

CREATE TRIGGER pora_event_final_closes_access
AFTER UPDATE OF status ON pora_events
WHEN OLD.status IN ('planned','active') AND NEW.status IN ('completed','cancelled')
BEGIN
  INSERT INTO pora_event_access_closures(workspace_id,event_id,actor_mandate_id,closed_at)
    VALUES (NEW.workspace_id,NEW.id,NEW.updated_by_mandate_id,NEW.updated_at);
END;

INSERT INTO pora_event_access_closures(workspace_id,event_id,actor_mandate_id,closed_at)
SELECT workspace_id,id,updated_by_mandate_id,unixepoch()
FROM pora_events WHERE status IN ('completed','cancelled');
