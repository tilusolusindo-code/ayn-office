CREATE UNIQUE INDEX google_imports_by_agenda ON google_calendar_imports(workspace_id, agenda_id);

CREATE TRIGGER google_skip_local_only_agenda_change
AFTER UPDATE OF version ON agenda_entries
WHEN OLD.title = NEW.title AND OLD.starts_at = NEW.starts_at AND OLD.ends_at = NEW.ends_at
  AND OLD.visibility = NEW.visibility AND OLD.status = NEW.status
BEGIN
  UPDATE agenda_google_sync SET applied_version = NEW.version
  WHERE workspace_id = NEW.workspace_id AND agenda_id = NEW.id
    AND applied_version = OLD.version AND lease_expires_at <= unixepoch() AND last_error IS NULL;
END;
