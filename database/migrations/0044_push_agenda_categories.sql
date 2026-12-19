ALTER TABLE push_demo_preferences ADD COLUMN agenda INTEGER NOT NULL DEFAULT 0 CHECK(agenda IN (0,1));

ALTER TABLE push_demo_preferences ADD COLUMN briefing INTEGER NOT NULL DEFAULT 0 CHECK(briefing IN (0,1));

ALTER TABLE push_demo_preferences ADD COLUMN briefing_at INTEGER NOT NULL DEFAULT 480 CHECK(briefing_at BETWEEN 0 AND 1439);

CREATE INDEX push_demo_google_import_agenda ON google_calendar_imports(workspace_id,agenda_id);

CREATE VIEW push_demo_agenda_scope AS
SELECT subject,workspace_id,MAX(role='owner') AS principal
FROM active_mandates
WHERE role IN ('owner','assistant') AND event_id IS NULL AND division_id IS NULL
GROUP BY subject,workspace_id;

CREATE VIEW push_demo_timed_events AS
WITH local_calendar AS (
 SELECT p.subject,
   CAST((unixepoch()+p.offset_minutes*60)/86400 AS INTEGER) AS local_day,
   CAST((unixepoch()+p.offset_minutes*60)/86400 AS INTEGER)*86400-p.offset_minutes*60 AS utc_day_start,
   p.briefing_at
 FROM push_demo_preferences p WHERE p.briefing=1
)
SELECT 'agenda:'||a.workspace_id||':'||a.id||':'||a.version AS id, 'agenda' AS category,
 s.subject, CAST(a.starts_at/1000 AS INTEGER)-900 AS created_at
FROM push_demo_agenda_scope s JOIN push_demo_preferences p ON p.subject=s.subject AND p.agenda=1
JOIN agenda_entries a ON a.workspace_id=s.workspace_id
WHERE a.status='scheduled' AND a.starts_at>unixepoch()*1000 AND a.starts_at<=(unixepoch()+900)*1000
 AND (a.visibility='office' OR (s.principal=1 AND a.owner_subject=s.subject))
 AND NOT EXISTS (SELECT 1 FROM agenda_google_sync g WHERE g.workspace_id=a.workspace_id AND g.agenda_id=a.id)
 AND NOT EXISTS (SELECT 1 FROM google_calendar_imports g WHERE g.workspace_id=a.workspace_id AND g.agenda_id=a.id)
UNION ALL
SELECT 'briefing:'||l.local_day,'briefing',l.subject,l.utc_day_start+l.briefing_at*60
FROM local_calendar l
WHERE unixepoch()>=l.utc_day_start+l.briefing_at*60
 AND EXISTS (SELECT 1 FROM push_demo_agenda_scope s JOIN agenda_entries a ON a.workspace_id=s.workspace_id
   WHERE s.subject=l.subject AND a.status='scheduled' AND a.ends_at>unixepoch()*1000
    AND a.starts_at<(l.utc_day_start+86400)*1000
    AND (a.visibility='office' OR (s.principal=1 AND a.owner_subject=s.subject)));

DROP VIEW push_demo_eligible_events;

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
JOIN (SELECT id,category,subject,created_at FROM push_demo_visible_events
      UNION ALL SELECT id,category,subject,created_at FROM push_demo_timed_events) e
 ON e.subject=d.subject AND e.created_at>=d.enabled_at
WHERE e.created_at>unixepoch()-86400
 AND (CASE e.category WHEN 'access' THEN p.access WHEN 'tasks' THEN p.tasks WHEN 'approvals' THEN p.approvals
   WHEN 'agenda' THEN p.agenda WHEN 'briefing' THEN p.briefing ELSE 0 END)=1;
