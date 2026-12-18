CREATE TABLE access_notifications (
  id TEXT PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(16)))),
  audit_id INTEGER NOT NULL UNIQUE REFERENCES access_audit(id) ON DELETE CASCADE,
  recipient_subject TEXT NOT NULL REFERENCES identities(subject),
  mandate_id TEXT NOT NULL REFERENCES mandates(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('granted', 'renewed', 'handover', 'revoked')),
  created_at INTEGER NOT NULL,
  read_at INTEGER
) STRICT;

CREATE INDEX access_notifications_inbox ON access_notifications(recipient_subject, created_at DESC, id DESC);

CREATE TRIGGER notify_access_change
AFTER INSERT ON access_audit
WHEN NEW.action IN ('invitation.accepted', 'mandate.renewed', 'mandate.handover.accepted', 'mandate.revoked')
BEGIN
  INSERT INTO access_notifications (audit_id, recipient_subject, mandate_id, kind, created_at)
  SELECT NEW.id, m.subject, m.id, CASE NEW.action
    WHEN 'invitation.accepted' THEN 'granted'
    WHEN 'mandate.renewed' THEN 'renewed'
    WHEN 'mandate.handover.accepted' THEN 'handover'
    WHEN 'mandate.revoked' THEN 'revoked'
  END, NEW.occurred_at
  FROM mandates AS m WHERE m.id = NEW.target_id;
END;
