CREATE TABLE push_demo_devices (
  id TEXT PRIMARY KEY NOT NULL,
  subject TEXT NOT NULL REFERENCES identities(subject),
  session_id_hash TEXT NOT NULL REFERENCES sessions(id_hash) ON DELETE CASCADE,
  enabled_at INTEGER NOT NULL
) STRICT;

CREATE INDEX push_demo_devices_owner ON push_demo_devices(subject,session_id_hash);

CREATE TABLE push_demo_preferences (
  subject TEXT PRIMARY KEY NOT NULL REFERENCES identities(subject),
  access INTEGER NOT NULL CHECK(access IN (0,1)),
  tasks INTEGER NOT NULL CHECK(tasks IN (0,1)),
  approvals INTEGER NOT NULL CHECK(approvals IN (0,1)),
  quiet_start INTEGER,
  quiet_end INTEGER,
  offset_minutes INTEGER NOT NULL CHECK(offset_minutes BETWEEN -720 AND 840),
  CHECK((quiet_start IS NULL AND quiet_end IS NULL) OR
    (quiet_start IS NOT NULL AND quiet_end IS NOT NULL AND quiet_start BETWEEN 0 AND 1439
    AND quiet_end BETWEEN 0 AND 1439 AND quiet_start<>quiet_end))
) STRICT;

CREATE TABLE push_demo_deliveries (
  device_id TEXT NOT NULL REFERENCES push_demo_devices(id) ON DELETE CASCADE,
  event_id TEXT NOT NULL,
  tag TEXT NOT NULL UNIQUE DEFAULT (lower(hex(randomblob(16)))),
  expires_at INTEGER NOT NULL,
  state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','leased','accepted','cancelled','failed')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 3),
  available_at INTEGER NOT NULL,
  lease_id TEXT,
  PRIMARY KEY(device_id,event_id)
) STRICT;

CREATE INDEX push_demo_delivery_claim ON push_demo_deliveries(state,available_at,expires_at);

CREATE VIEW push_demo_visible_events AS
SELECT n.id,'access' AS category,n.recipient_subject AS subject,n.created_at
FROM access_notifications n JOIN active_mandates a ON a.id=n.mandate_id AND a.subject=n.recipient_subject
WHERE n.read_at IS NULL AND n.kind<>'revoked'
UNION ALL
SELECT id,'tasks',recipient_subject,created_at FROM visible_team_task_notifications WHERE read_at IS NULL
UNION ALL
SELECT id,'tasks',recipient_subject,created_at FROM visible_team_comment_notifications WHERE read_at IS NULL
UNION ALL
SELECT id,'approvals',recipient_subject,created_at FROM visible_approval_notifications WHERE read_at IS NULL;

CREATE VIEW push_demo_eligible_events AS
SELECT d.id AS device_id,e.id AS event_id,e.created_at,
 CASE WHEN p.quiet_start IS NULL THEN 0
      WHEN p.quiet_start<p.quiet_end THEN
        ((CAST(unixepoch()/60 AS INTEGER)+p.offset_minutes+1440)%1440)>=p.quiet_start
        AND ((CAST(unixepoch()/60 AS INTEGER)+p.offset_minutes+1440)%1440)<p.quiet_end
      ELSE ((CAST(unixepoch()/60 AS INTEGER)+p.offset_minutes+1440)%1440)>=p.quiet_start
        OR ((CAST(unixepoch()/60 AS INTEGER)+p.offset_minutes+1440)%1440)<p.quiet_end
 END AS quiet_now
FROM push_demo_devices d
JOIN sessions s ON s.id_hash=d.session_id_hash AND s.subject=d.subject AND s.revoked_at IS NULL AND s.expires_at>unixepoch()
JOIN push_demo_preferences p ON p.subject=d.subject
JOIN push_demo_visible_events e ON e.subject=d.subject AND e.created_at>=d.enabled_at
WHERE e.created_at>unixepoch()-86400
 AND (CASE e.category WHEN 'access' THEN p.access WHEN 'tasks' THEN p.tasks ELSE p.approvals END)=1;
