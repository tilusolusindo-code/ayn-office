CREATE TABLE workspaces (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL
) STRICT;

CREATE TABLE access_events (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  PRIMARY KEY (workspace_id, id)
) STRICT;

CREATE TABLE access_divisions (
  workspace_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  PRIMARY KEY (workspace_id, event_id, id),
  FOREIGN KEY (workspace_id, event_id) REFERENCES access_events(workspace_id, id)
) STRICT;

CREATE TABLE identities (
  subject TEXT PRIMARY KEY NOT NULL,
  email TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL
) STRICT;

CREATE TABLE mandates (
  id TEXT PRIMARY KEY NOT NULL,
  subject TEXT NOT NULL REFERENCES identities(subject),
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  event_id TEXT,
  division_id TEXT,
  role TEXT NOT NULL,
  parent_id TEXT REFERENCES mandates(id),
  starts_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER,
  CHECK (starts_at < expires_at),
  CHECK (
    (role IN ('owner', 'assistant', 'administrator', 'treasurer') AND event_id IS NULL AND division_id IS NULL)
    OR (role = 'event_lead' AND event_id IS NOT NULL AND division_id IS NULL)
    OR (role IN ('division_lead', 'member') AND event_id IS NOT NULL AND division_id IS NOT NULL)
  ),
  CHECK ((parent_id IS NULL) = (role = 'owner')),
  FOREIGN KEY (workspace_id, event_id) REFERENCES access_events(workspace_id, id),
  FOREIGN KEY (workspace_id, event_id, division_id) REFERENCES access_divisions(workspace_id, event_id, id)
) STRICT;

CREATE INDEX mandates_by_subject ON mandates(subject, expires_at);
CREATE INDEX mandates_by_parent ON mandates(parent_id, expires_at);

CREATE TABLE invitations (
  id TEXT PRIMARY KEY NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  event_id TEXT,
  division_id TEXT,
  role TEXT NOT NULL,
  parent_id TEXT REFERENCES mandates(id),
  issued_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  membership_expires_at INTEGER NOT NULL,
  revoked_at INTEGER,
  accepted_at INTEGER,
  accepted_subject TEXT REFERENCES identities(subject),
  CHECK (length(token_hash) = 64),
  CHECK (issued_at < expires_at AND expires_at <= membership_expires_at),
  CHECK ((accepted_at IS NULL) = (accepted_subject IS NULL)),
  CHECK (
    (role IN ('owner', 'assistant', 'administrator', 'treasurer') AND event_id IS NULL AND division_id IS NULL)
    OR (role = 'event_lead' AND event_id IS NOT NULL AND division_id IS NULL)
    OR (role IN ('division_lead', 'member') AND event_id IS NOT NULL AND division_id IS NOT NULL)
  ),
  CHECK ((parent_id IS NULL) = (role = 'owner')),
  FOREIGN KEY (workspace_id, event_id) REFERENCES access_events(workspace_id, id),
  FOREIGN KEY (workspace_id, event_id, division_id) REFERENCES access_divisions(workspace_id, event_id, id)
) STRICT;

CREATE TABLE sessions (
  id_hash TEXT PRIMARY KEY NOT NULL,
  subject TEXT NOT NULL REFERENCES identities(subject),
  started_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER,
  CHECK (length(id_hash) = 64 AND started_at < expires_at)
) STRICT;

CREATE INDEX sessions_by_subject ON sessions(subject, expires_at);

CREATE TABLE access_audit (
  id INTEGER PRIMARY KEY,
  action TEXT NOT NULL,
  actor_subject TEXT REFERENCES identities(subject),
  target_id TEXT,
  occurred_at INTEGER NOT NULL
) STRICT;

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
    AND CASE parent.role
      WHEN 'owner' THEN child.role IN ('assistant', 'administrator', 'treasurer')
      WHEN 'assistant' THEN child.role = 'event_lead'
      WHEN 'event_lead' THEN child.role = 'division_lead'
      WHEN 'division_lead' THEN child.role = 'member'
      ELSE 0
    END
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
      AND CASE parent.role
        WHEN 'owner' THEN invitation.role IN ('assistant', 'administrator', 'treasurer')
        WHEN 'assistant' THEN invitation.role = 'event_lead'
        WHEN 'event_lead' THEN invitation.role = 'division_lead'
        WHEN 'division_lead' THEN invitation.role = 'member'
        ELSE 0
      END
    )
  );

CREATE TRIGGER issue_mandate_after_accept
AFTER UPDATE OF accepted_at ON invitations
WHEN OLD.accepted_at IS NULL AND NEW.accepted_at IS NOT NULL
BEGIN
  INSERT INTO mandates (
    id, subject, workspace_id, event_id, division_id, role, parent_id, starts_at, expires_at
  ) VALUES (
    NEW.id, NEW.accepted_subject, NEW.workspace_id, NEW.event_id, NEW.division_id, NEW.role,
    NEW.parent_id, NEW.accepted_at, NEW.membership_expires_at
  );
  INSERT INTO access_audit (action, actor_subject, target_id, occurred_at)
    VALUES ('invitation.accepted', NEW.accepted_subject, NEW.id, NEW.accepted_at);
END;
