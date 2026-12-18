CREATE TABLE team_task_checklist (
  task_id TEXT NOT NULL REFERENCES team_tasks(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  label TEXT NOT NULL CHECK (length(trim(label)) BETWEEN 1 AND 160),
  state TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'done', 'removed')),
  created_version INTEGER NOT NULL CHECK (created_version >= 2),
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  PRIMARY KEY (task_id, id)
) STRICT;

CREATE INDEX team_checklist_task_state ON team_task_checklist(task_id, state, created_version, id);

CREATE TABLE team_checklist_audit (
  task_id TEXT NOT NULL,
  item_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  previous_state TEXT CHECK (previous_state IN ('open', 'done')),
  state TEXT NOT NULL CHECK (state IN ('open', 'done', 'removed')),
  occurred_at INTEGER NOT NULL,
  PRIMARY KEY (task_id, version),
  FOREIGN KEY (task_id, item_id) REFERENCES team_task_checklist(task_id, id) ON DELETE CASCADE
) STRICT;

-- Every checklist change advances the same optimistic lock used for task transitions.
CREATE TRIGGER audit_team_checklist_created
AFTER INSERT ON team_task_checklist
BEGIN
  UPDATE team_tasks SET version = version + 1, updated_by_mandate_id = NEW.actor_mandate_id
    WHERE id = NEW.task_id;
  INSERT INTO team_checklist_audit (task_id, item_id, version, actor_mandate_id, state, occurred_at)
    SELECT NEW.task_id, NEW.id, version, NEW.actor_mandate_id, NEW.state, unixepoch()
    FROM team_tasks WHERE id = NEW.task_id;
END;

CREATE TRIGGER audit_team_checklist_changed
AFTER UPDATE OF state ON team_task_checklist
WHEN OLD.state <> NEW.state
BEGIN
  UPDATE team_tasks SET version = version + 1, updated_by_mandate_id = NEW.actor_mandate_id
    WHERE id = NEW.task_id;
  INSERT INTO team_checklist_audit (task_id, item_id, version, actor_mandate_id, previous_state, state, occurred_at)
    SELECT NEW.task_id, NEW.id, version, NEW.actor_mandate_id, OLD.state, NEW.state, unixepoch()
    FROM team_tasks WHERE id = NEW.task_id;
END;
