BEGIN;
SET LOCAL search_path=ayn_office,pg_catalog;

CREATE TABLE push_demo_devices (
  id TEXT PRIMARY KEY NOT NULL,
  subject TEXT NOT NULL REFERENCES identities(subject),
  session_id_hash TEXT NOT NULL REFERENCES sessions(id_hash) ON DELETE CASCADE,
  enabled_at BIGINT NOT NULL
);

CREATE INDEX push_demo_devices_owner ON push_demo_devices(subject,session_id_hash);

CREATE TABLE push_demo_preferences (
  subject TEXT PRIMARY KEY NOT NULL REFERENCES identities(subject),
  access INTEGER NOT NULL CHECK(access IN (0,1)),
  tasks INTEGER NOT NULL CHECK(tasks IN (0,1)),
  approvals INTEGER NOT NULL CHECK(approvals IN (0,1)),
  agenda INTEGER NOT NULL DEFAULT 0 CHECK(agenda IN (0,1)),
  briefing INTEGER NOT NULL DEFAULT 0 CHECK(briefing IN (0,1)),
  briefing_at INTEGER NOT NULL DEFAULT 480 CHECK(briefing_at BETWEEN 0 AND 1439),
  quiet_start INTEGER,
  quiet_end INTEGER,
  offset_minutes INTEGER NOT NULL CHECK(offset_minutes BETWEEN -720 AND 840),
  CHECK((quiet_start IS NULL AND quiet_end IS NULL) OR
    (quiet_start IS NOT NULL AND quiet_end IS NOT NULL AND quiet_start BETWEEN 0 AND 1439
    AND quiet_end BETWEEN 0 AND 1439 AND quiet_start<>quiet_end))
);

CREATE TABLE push_demo_deliveries (
  device_id TEXT NOT NULL REFERENCES push_demo_devices(id) ON DELETE CASCADE,
  event_id TEXT NOT NULL,
  tag TEXT NOT NULL UNIQUE DEFAULT (replace(gen_random_uuid()::text,'-','')),
  expires_at BIGINT NOT NULL,
  state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','leased','accepted','cancelled','failed')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 3),
  available_at BIGINT NOT NULL,
  lease_id TEXT,
  receiver TEXT CHECK(receiver IS NULL OR receiver IN ('fixture','push_service')),
  PRIMARY KEY(device_id,event_id)
);

CREATE INDEX push_demo_delivery_claim ON push_demo_deliveries(state,available_at,expires_at);

CREATE TABLE push_browser_subscriptions (
  device_id TEXT PRIMARY KEY NOT NULL REFERENCES push_demo_devices(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE CHECK(length(endpoint)<=1600),
  p256dh TEXT NOT NULL CHECK(length(p256dh)=87),
  auth_key TEXT NOT NULL CHECK(length(auth_key)=22),
  expiration_ms BIGINT,
  opted_in_at BIGINT NOT NULL
);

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
CREATE VIEW push_demo_agenda_scope AS
SELECT subject,workspace_id,bool_or(role='owner') AS principal
FROM active_mandates
WHERE role IN ('owner','assistant') AND event_id IS NULL AND division_id IS NULL
GROUP BY subject,workspace_id;

CREATE VIEW push_demo_timed_events AS
WITH local_calendar AS (
 SELECT p.subject,
   CAST((epoch_seconds()+p.offset_minutes*60)/86400 AS BIGINT) AS local_day,
   CAST((epoch_seconds()+p.offset_minutes*60)/86400 AS BIGINT)*86400-p.offset_minutes*60 AS utc_day_start,
   p.briefing_at
 FROM push_demo_preferences p WHERE p.briefing=1
)
SELECT 'agenda:'||a.workspace_id||':'||a.id||':'||a.version AS id, 'agenda' AS category,
 s.subject, CAST(a.starts_at/1000 AS BIGINT)-900 AS created_at
FROM push_demo_agenda_scope s JOIN push_demo_preferences p ON p.subject=s.subject AND p.agenda=1
JOIN agenda_entries a ON a.workspace_id=s.workspace_id
WHERE a.status='scheduled' AND a.starts_at>epoch_seconds()*1000 AND a.starts_at<=(epoch_seconds()+900)*1000
 AND (a.visibility='office' OR (s.principal AND a.owner_subject=s.subject))
 AND NOT EXISTS (SELECT 1 FROM agenda_google_sync g WHERE g.workspace_id=a.workspace_id AND g.agenda_id=a.id)
 AND NOT EXISTS (SELECT 1 FROM google_calendar_imports g WHERE g.workspace_id=a.workspace_id AND g.agenda_id=a.id)
UNION ALL
SELECT 'briefing:'||l.local_day,'briefing',l.subject,l.utc_day_start+l.briefing_at*60
FROM local_calendar l
WHERE epoch_seconds()>=l.utc_day_start+l.briefing_at*60
 AND EXISTS (SELECT 1 FROM push_demo_agenda_scope s JOIN agenda_entries a ON a.workspace_id=s.workspace_id
   WHERE s.subject=l.subject AND a.status='scheduled' AND a.ends_at>epoch_seconds()*1000
    AND a.starts_at<(l.utc_day_start+86400)*1000
    AND (a.visibility='office' OR (s.principal AND a.owner_subject=s.subject)));



CREATE FUNCTION push_demo_eligible_events()
RETURNS TABLE(device_id text,event_id text,created_at bigint,quiet_now boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,ayn_office AS $$
SELECT d.id AS device_id,e.id AS event_id,e.created_at,
 CASE WHEN p.quiet_start IS NULL THEN false
      WHEN p.quiet_start<p.quiet_end THEN
        ((CAST(epoch_seconds()/60 AS BIGINT)+p.offset_minutes+1440)%1440)>=p.quiet_start
        AND ((CAST(epoch_seconds()/60 AS BIGINT)+p.offset_minutes+1440)%1440)<p.quiet_end
      ELSE ((CAST(epoch_seconds()/60 AS BIGINT)+p.offset_minutes+1440)%1440)>=p.quiet_start
        OR ((CAST(epoch_seconds()/60 AS BIGINT)+p.offset_minutes+1440)%1440)<p.quiet_end
 END AS quiet_now
FROM push_demo_devices d
JOIN sessions s ON s.id_hash=d.session_id_hash AND s.subject=d.subject AND s.revoked_at IS NULL AND s.expires_at>epoch_seconds()
JOIN push_demo_preferences p ON p.subject=d.subject
JOIN (SELECT id,category,subject,created_at FROM push_demo_visible_events
      UNION ALL SELECT id,category,subject,created_at FROM push_demo_timed_events) e
 ON e.subject=d.subject AND e.created_at>=d.enabled_at
WHERE e.created_at>epoch_seconds()-86400
 AND (CASE e.category WHEN 'access' THEN p.access WHEN 'tasks' THEN p.tasks WHEN 'approvals' THEN p.approvals
   WHEN 'agenda' THEN p.agenda WHEN 'briefing' THEN p.briefing ELSE 0 END)=1
$$;
REVOKE ALL ON FUNCTION push_demo_eligible_events() FROM PUBLIC;

CREATE ROLE ayn_staging_push_runner NOLOGIN NOINHERIT NOBYPASSRLS;
GRANT USAGE ON SCHEMA ayn_office TO ayn_staging_push_runner;
GRANT EXECUTE ON FUNCTION epoch_seconds() TO ayn_staging_push_runner;

ALTER TABLE push_demo_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE push_demo_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE push_browser_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE push_demo_deliveries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON push_demo_devices,push_demo_preferences,push_browser_subscriptions,push_demo_deliveries,
  push_demo_visible_events,push_demo_timed_events,push_demo_agenda_scope FROM PUBLIC;

CREATE FUNCTION push_web_subject() RETURNS text
LANGUAGE sql STABLE SET search_path=pg_catalog,ayn_office AS $$
  SELECT verified_staging_subject() WHERE EXISTS(
    SELECT 1 FROM active_mandates m WHERE m.subject=verified_staging_subject())
$$;
CREATE FUNCTION push_web_session() RETURNS text
LANGUAGE sql STABLE SET search_path=pg_catalog,ayn_office AS $$
  SELECT encode(sha256(convert_to(current_setting('ayn.session_token',true),'UTF8')),'hex')
  WHERE push_web_subject() IS NOT NULL
$$;

CREATE POLICY push_device_read ON push_demo_devices FOR SELECT TO ayn_staging_iam_agenda
  USING(subject=push_web_subject());
CREATE POLICY push_device_create ON push_demo_devices FOR INSERT TO ayn_staging_iam_agenda
  WITH CHECK(subject=push_web_subject() AND session_id_hash=push_web_session());
CREATE POLICY push_device_delete ON push_demo_devices FOR DELETE TO ayn_staging_iam_agenda
  USING(subject=push_web_subject() AND session_id_hash=push_web_session());
CREATE POLICY push_preference_web ON push_demo_preferences FOR ALL TO ayn_staging_iam_agenda
  USING(subject=push_web_subject()) WITH CHECK(subject=push_web_subject());
CREATE POLICY push_subscription_web ON push_browser_subscriptions FOR ALL TO ayn_staging_iam_agenda
  USING(EXISTS(SELECT 1 FROM push_demo_devices d WHERE d.id=device_id AND d.subject=push_web_subject() AND d.session_id_hash=push_web_session()))
  WITH CHECK(EXISTS(SELECT 1 FROM push_demo_devices d WHERE d.id=device_id AND d.subject=push_web_subject() AND d.session_id_hash=push_web_session()));

GRANT SELECT,INSERT(id,subject,session_id_hash,enabled_at),DELETE ON push_demo_devices TO ayn_staging_iam_agenda;
GRANT SELECT,INSERT,UPDATE(access,tasks,approvals,agenda,briefing,briefing_at,quiet_start,quiet_end,offset_minutes)
  ON push_demo_preferences TO ayn_staging_iam_agenda;
GRANT SELECT(device_id,expiration_ms),INSERT,UPDATE(endpoint,p256dh,auth_key,expiration_ms,opted_in_at),DELETE
  ON push_browser_subscriptions TO ayn_staging_iam_agenda;

CREATE POLICY push_runner_devices ON push_demo_devices FOR SELECT TO ayn_staging_push_runner USING(true);
CREATE POLICY push_runner_cleanup ON push_demo_devices FOR DELETE TO ayn_staging_push_runner USING(true);
CREATE POLICY push_runner_queue ON push_demo_deliveries FOR ALL TO ayn_staging_push_runner USING(true) WITH CHECK(true);
CREATE POLICY push_runner_subscriptions ON push_browser_subscriptions FOR SELECT TO ayn_staging_push_runner USING(true);
GRANT SELECT(id),DELETE ON push_demo_devices TO ayn_staging_push_runner;
GRANT SELECT,INSERT(device_id,event_id,expires_at,available_at),
  UPDATE(state,attempts,available_at,lease_id,receiver),DELETE ON push_demo_deliveries TO ayn_staging_push_runner;
GRANT SELECT ON push_browser_subscriptions TO ayn_staging_push_runner;
GRANT EXECUTE ON FUNCTION push_demo_eligible_events() TO ayn_staging_push_runner;

CREATE VIEW push_demo_expired_devices AS
  SELECT d.id FROM push_demo_devices d JOIN sessions s ON s.id_hash=d.session_id_hash
  WHERE s.revoked_at IS NOT NULL OR s.expires_at<=epoch_seconds();
REVOKE ALL ON push_demo_expired_devices FROM PUBLIC;
GRANT SELECT ON push_demo_expired_devices TO ayn_staging_push_runner;

CREATE FUNCTION push_resolve_click(raw_tag text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,ayn_office AS $$
  SELECT CASE WHEN q.event_id LIKE 'agenda:%' OR q.event_id LIKE 'briefing:%' THEN 'agenda' ELSE 'inbox' END
  FROM push_demo_deliveries q JOIN push_demo_devices d ON d.id=q.device_id
  JOIN push_demo_eligible_events() e ON e.device_id=q.device_id AND e.event_id=q.event_id
  WHERE q.tag=raw_tag AND q.state='accepted' AND q.expires_at>epoch_seconds()
    AND d.subject=push_web_subject() AND d.session_id_hash=push_web_session()
$$;
REVOKE ALL ON FUNCTION push_web_subject(),push_web_session(),push_resolve_click(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION push_web_subject(),push_web_session(),push_resolve_click(text) TO ayn_staging_iam_agenda;

COMMIT;
