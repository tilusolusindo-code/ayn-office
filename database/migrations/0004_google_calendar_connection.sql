CREATE TABLE google_oauth_states (
  subject TEXT PRIMARY KEY NOT NULL REFERENCES identities(subject),
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  session_hash TEXT NOT NULL REFERENCES sessions(id_hash) ON DELETE CASCADE,
  state_hash TEXT UNIQUE NOT NULL CHECK (length(state_hash) = 64),
  verifier_sealed TEXT NOT NULL,
  redirect_uri TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  claimed_at INTEGER
) STRICT;

CREATE TABLE google_calendar_connections (
  subject TEXT PRIMARY KEY NOT NULL REFERENCES identities(subject),
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  google_subject TEXT UNIQUE NOT NULL,
  google_email TEXT NOT NULL,
  refresh_sealed TEXT NOT NULL,
  calendar_id TEXT,
  calendar_name TEXT,
  calendar_timezone TEXT,
  created_at INTEGER NOT NULL,
  revoking INTEGER NOT NULL DEFAULT 0 CHECK (revoking IN (0, 1)),
  revocation_claimed_at INTEGER,
  CHECK (revoking = 1 OR revocation_claimed_at IS NULL),
  CHECK ((calendar_id IS NULL) = (calendar_name IS NULL)),
  CHECK (calendar_id IS NOT NULL OR calendar_timezone IS NULL)
) STRICT;

CREATE TABLE google_calendar_audit (
  id INTEGER PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  subject TEXT NOT NULL REFERENCES identities(subject),
  action TEXT NOT NULL CHECK (action IN ('connected', 'calendar_selected', 'disconnect_started', 'disconnected')),
  occurred_at INTEGER NOT NULL
) STRICT;

CREATE TRIGGER google_connected AFTER INSERT ON google_calendar_connections
BEGIN
  INSERT INTO google_calendar_audit(workspace_id, subject, action, occurred_at)
    VALUES (NEW.workspace_id, NEW.subject, 'connected', unixepoch());
END;

CREATE TRIGGER google_calendar_selected AFTER UPDATE OF calendar_id ON google_calendar_connections
WHEN NEW.calendar_id IS NOT OLD.calendar_id
BEGIN
  INSERT INTO google_calendar_audit(workspace_id, subject, action, occurred_at)
    VALUES (NEW.workspace_id, NEW.subject, 'calendar_selected', unixepoch());
END;

CREATE TRIGGER google_disconnect_started AFTER UPDATE OF revoking ON google_calendar_connections
WHEN NEW.revoking <> OLD.revoking
BEGIN
  INSERT INTO google_calendar_audit(workspace_id, subject, action, occurred_at)
    VALUES (NEW.workspace_id, NEW.subject, 'disconnect_started', unixepoch());
END;

CREATE TRIGGER google_disconnected AFTER DELETE ON google_calendar_connections
BEGIN
  INSERT INTO google_calendar_audit(workspace_id, subject, action, occurred_at)
    VALUES (OLD.workspace_id, OLD.subject, 'disconnected', unixepoch());
END;
