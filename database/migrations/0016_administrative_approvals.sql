-- Administrative decisions are records only, never permission to perform another domain's operation.
CREATE TABLE approval_requests (
  id TEXT PRIMARY KEY NOT NULL,
  source TEXT NOT NULL DEFAULT 'administrative' CHECK (source = 'administrative'),
  requester_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  reviewer_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  title TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 160),
  description TEXT NOT NULL CHECK (length(trim(description)) BETWEEN 1 AND 2000),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'withdrawn')),
  decision_note TEXT NOT NULL DEFAULT '' CHECK (length(decision_note) <= 1000),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  updated_by_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK (requester_mandate_id <> reviewer_mandate_id),
  CHECK (status <> 'rejected' OR length(trim(decision_note)) > 0)
) STRICT;

CREATE INDEX approval_requester_page ON approval_requests(requester_mandate_id, created_at DESC, id DESC);
CREATE INDEX approval_reviewer_page ON approval_requests(reviewer_mandate_id, created_at DESC, id DESC);

-- Route selection and reviewer visibility require the original, still-active relationship.
CREATE VIEW active_approval_routes AS
SELECT child.id AS requester_id, parent.id AS reviewer_id
FROM active_mandates AS child JOIN active_mandates AS parent ON child.parent_id = parent.id
WHERE child.subject <> parent.subject;

CREATE TABLE approval_audit (
  request_id TEXT NOT NULL REFERENCES approval_requests(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  previous_status TEXT,
  status TEXT NOT NULL,
  occurred_at INTEGER NOT NULL,
  PRIMARY KEY (request_id, version)
) STRICT;

CREATE TABLE approval_notifications (
  id TEXT PRIMARY KEY NOT NULL DEFAULT ('a' || lower(hex(randomblob(16)))),
  request_id TEXT NOT NULL REFERENCES approval_requests(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  recipient_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  recipient_subject TEXT NOT NULL REFERENCES identities(subject),
  kind TEXT NOT NULL CHECK (kind IN ('approval_requested', 'approval_approved', 'approval_rejected', 'approval_withdrawn')),
  created_at INTEGER NOT NULL,
  read_at INTEGER,
  UNIQUE (request_id, version, recipient_mandate_id)
) STRICT;

CREATE INDEX approval_notifications_recipient ON approval_notifications(recipient_subject, created_at DESC, id DESC);

CREATE TRIGGER audit_approval_created
AFTER INSERT ON approval_requests
BEGIN
  INSERT INTO approval_audit(request_id, version, actor_mandate_id, status, occurred_at)
    VALUES (NEW.id, NEW.version, NEW.updated_by_mandate_id, NEW.status, NEW.created_at);
END;

CREATE TRIGGER audit_approval_decided
AFTER UPDATE OF status ON approval_requests
WHEN NEW.status <> OLD.status
BEGIN
  INSERT INTO approval_audit(request_id, version, actor_mandate_id, previous_status, status, occurred_at)
    VALUES (NEW.id, NEW.version, NEW.updated_by_mandate_id, OLD.status, NEW.status, NEW.updated_at);
END;

CREATE TRIGGER notify_approval_audit
AFTER INSERT ON approval_audit
BEGIN
  INSERT INTO approval_notifications(request_id, version, recipient_mandate_id, recipient_subject, kind, created_at)
  SELECT r.id, NEW.version, recipient.id, recipient.subject,
    CASE NEW.status WHEN 'pending' THEN 'approval_requested' WHEN 'approved' THEN 'approval_approved'
      WHEN 'rejected' THEN 'approval_rejected' WHEN 'withdrawn' THEN 'approval_withdrawn' END,
    NEW.occurred_at
  FROM approval_requests AS r
  JOIN active_approval_routes AS route ON route.requester_id = r.requester_mandate_id AND route.reviewer_id = r.reviewer_mandate_id
  JOIN active_mandates AS recipient ON recipient.id = CASE WHEN NEW.status IN ('pending', 'withdrawn')
    THEN r.reviewer_mandate_id ELSE r.requester_mandate_id END
  WHERE r.id = NEW.request_id;
END;

CREATE VIEW visible_approval_notifications AS
SELECT n.id, n.recipient_subject, n.kind, n.created_at, n.read_at,
  m.workspace_id, m.event_id, m.division_id, r.title AS approval_title
FROM approval_notifications AS n
JOIN approval_requests AS r ON r.id = n.request_id
JOIN active_approval_routes AS route ON route.requester_id = r.requester_mandate_id AND route.reviewer_id = r.reviewer_mandate_id
JOIN active_mandates AS m ON m.id = r.requester_mandate_id
JOIN active_mandates AS recipient ON recipient.id = n.recipient_mandate_id AND recipient.subject = n.recipient_subject
WHERE recipient.id = CASE WHEN n.kind IN ('approval_requested', 'approval_withdrawn')
  THEN r.reviewer_mandate_id ELSE r.requester_mandate_id END;
