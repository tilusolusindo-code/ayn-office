-- Migration 0064. Staging only; approved by the owner on 2 Jan 2027 ("lanjutkan" after the question about applying it).
-- Fase 7 irisan 7.1: snapshot analitik harian (03.00 WIB) dan laporan eksekutif harian (06.00 WIB), dipicu tombol pemilik.
-- Semua angka dan waktu diisi oleh pemicu di database; peran aplikasi tidak bisa memberi nilainya. Tanpa Cron.
-- Snapshot dan laporan hanya bisa ditambah, tidak bisa diubah atau dihapus.
BEGIN;
SET LOCAL search_path=ayn_office,pg_catalog;

CREATE FUNCTION analytics_actor()
RETURNS TABLE(id text,subject text,workspace_id text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,ayn_office AS $$
  SELECT a.id,a.subject,a.workspace_id FROM staging_actor() a
  WHERE a.role='owner' AND a.event_id IS NULL AND a.division_id IS NULL
$$;

-- Midnight WIB (UTC+7, no daylight saving) of a business date, in epoch milliseconds.
CREATE FUNCTION analytics_wib_midnight_ms(d date)
RETURNS bigint LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
  SELECT (EXTRACT(EPOCH FROM (d::timestamp AT TIME ZONE 'Asia/Jakarta'))*1000)::bigint
$$;

CREATE TABLE analytics_snapshots (
  workspace_id text NOT NULL REFERENCES workspaces(id),
  business_date date NOT NULL CHECK (business_date >= DATE '2000-01-01' AND business_date < DATE '2100-01-01'),
  metric_version text NOT NULL CHECK (metric_version ~ '^v[1-9][0-9]{0,5}$'),
  window_from_ms bigint NOT NULL,
  window_to_ms bigint NOT NULL,
  captured_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  agenda_count integer NOT NULL CHECK (agenda_count >= 0),
  creator_subject text NOT NULL REFERENCES identities(subject),
  creator_mandate_id text NOT NULL REFERENCES mandates(id),
  PRIMARY KEY (workspace_id,business_date,metric_version),
  CHECK (window_to_ms = window_from_ms + 86400000)
);

CREATE TABLE analytics_reports (
  workspace_id text NOT NULL,
  business_date date NOT NULL,
  metric_version text NOT NULL,
  published_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  publisher_subject text NOT NULL REFERENCES identities(subject),
  publisher_mandate_id text NOT NULL REFERENCES mandates(id),
  PRIMARY KEY (workspace_id,business_date,metric_version),
  FOREIGN KEY (workspace_id,business_date,metric_version)
    REFERENCES analytics_snapshots(workspace_id,business_date,metric_version)
);

-- Snapshot = aggregate of native office Agenda that started inside the closed WIB day before the business date.
-- Due from 03.00 WIB of the business date. The count and the time come only from this trigger.
CREATE FUNCTION capture_analytics_snapshot()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,ayn_office AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM analytics_actor() a WHERE a.workspace_id=NEW.workspace_id
    AND a.id=NEW.creator_mandate_id AND a.subject=NEW.creator_subject) THEN
    RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Analytics scope not allowed';
  END IF;
  IF NEW.metric_version<>'v1' THEN
    RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Unknown metric version';
  END IF;
  NEW.window_to_ms:=analytics_wib_midnight_ms(NEW.business_date);
  NEW.window_from_ms:=NEW.window_to_ms-86400000;
  IF statement_timestamp() < to_timestamp((NEW.window_to_ms+10800000)/1000.0) THEN
    RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='Snapshot is not due yet';
  END IF;
  NEW.captured_at:=statement_timestamp();
  SELECT count(*)::integer INTO NEW.agenda_count FROM agenda_entries e
  WHERE e.workspace_id=NEW.workspace_id AND e.visibility='office' AND e.status='scheduled'
    AND e.starts_at>=NEW.window_from_ms AND e.starts_at<NEW.window_to_ms;
  RETURN NEW;
END $$;

-- Report = publication of an existing snapshot. Due from 06.00 WIB of the business date.
CREATE FUNCTION publish_analytics_report()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,ayn_office AS $$
DECLARE due_ms bigint;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM analytics_actor() a WHERE a.workspace_id=NEW.workspace_id
    AND a.id=NEW.publisher_mandate_id AND a.subject=NEW.publisher_subject) THEN
    RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Analytics scope not allowed';
  END IF;
  due_ms:=analytics_wib_midnight_ms(NEW.business_date)+21600000;
  IF statement_timestamp() < to_timestamp(due_ms/1000.0) THEN
    RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='Report is not due yet';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM analytics_snapshots s WHERE s.workspace_id=NEW.workspace_id
    AND s.business_date=NEW.business_date AND s.metric_version=NEW.metric_version
    AND s.captured_at<=statement_timestamp()) THEN
    RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='Snapshot is not available';
  END IF;
  NEW.published_at:=statement_timestamp();
  RETURN NEW;
END $$;

CREATE FUNCTION analytics_reject_change()
RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
  RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='Analytics records are append-only';
END $$;

CREATE TRIGGER capture_before_insert BEFORE INSERT ON analytics_snapshots
  FOR EACH ROW EXECUTE FUNCTION capture_analytics_snapshot();
CREATE TRIGGER publish_before_insert BEFORE INSERT ON analytics_reports
  FOR EACH ROW EXECUTE FUNCTION publish_analytics_report();
CREATE TRIGGER snapshots_append_only BEFORE UPDATE OR DELETE ON analytics_snapshots
  FOR EACH ROW EXECUTE FUNCTION analytics_reject_change();
CREATE TRIGGER reports_append_only BEFORE UPDATE OR DELETE ON analytics_reports
  FOR EACH ROW EXECUTE FUNCTION analytics_reject_change();

-- Status for the UI: never invents a current report. Shows waiting, due, ready, or published, the last earlier report,
-- and whether live Agenda has changed since the snapshot (a hint only; the snapshot itself is never rewritten).
CREATE FUNCTION analytics_report_status(p_workspace text,p_date date,p_version text DEFAULT 'v1')
RETURNS TABLE(status text,previous_report_date date,snapshot_captured_at timestamptz,snapshot_count integer,live_count integer)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,ayn_office AS $$
  WITH who AS (SELECT 1 FROM annual_agenda_actor() a WHERE a.workspace_id=p_workspace),
  snap AS (SELECT s.* FROM analytics_snapshots s WHERE s.workspace_id=p_workspace AND s.business_date=p_date AND s.metric_version=p_version),
  rep AS (SELECT 1 FROM analytics_reports r WHERE r.workspace_id=p_workspace AND r.business_date=p_date AND r.metric_version=p_version)
  SELECT
    CASE WHEN EXISTS(SELECT 1 FROM rep) THEN 'published'
         WHEN statement_timestamp() < to_timestamp((analytics_wib_midnight_ms(p_date)+21600000)/1000.0) THEN 'not_due'
         WHEN EXISTS(SELECT 1 FROM snap) THEN 'ready_to_publish'
         ELSE 'waiting_for_snapshot' END,
    (SELECT max(r.business_date) FROM analytics_reports r WHERE r.workspace_id=p_workspace AND r.metric_version=p_version AND r.business_date<p_date),
    (SELECT captured_at FROM snap),
    (SELECT agenda_count FROM snap),
    (SELECT count(*)::integer FROM agenda_entries e WHERE e.workspace_id=p_workspace AND e.visibility='office' AND e.status='scheduled'
       AND e.starts_at>=analytics_wib_midnight_ms(p_date)-86400000 AND e.starts_at<analytics_wib_midnight_ms(p_date))
  WHERE EXISTS(SELECT 1 FROM who)
$$;

ALTER TABLE analytics_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE analytics_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON analytics_snapshots,analytics_reports FROM PUBLIC;
REVOKE ALL ON FUNCTION analytics_actor(),analytics_wib_midnight_ms(date),capture_analytics_snapshot(),publish_analytics_report(),
  analytics_reject_change(),analytics_report_status(text,date,text) FROM PUBLIC;

GRANT SELECT ON analytics_snapshots,analytics_reports TO ayn_staging_iam_agenda;
GRANT INSERT(workspace_id,business_date,metric_version,creator_subject,creator_mandate_id) ON analytics_snapshots TO ayn_staging_iam_agenda;
GRANT INSERT(workspace_id,business_date,metric_version,publisher_subject,publisher_mandate_id) ON analytics_reports TO ayn_staging_iam_agenda;
GRANT EXECUTE ON FUNCTION analytics_actor(),analytics_wib_midnight_ms(date),analytics_report_status(text,date,text) TO ayn_staging_iam_agenda;

CREATE POLICY analytics_read ON analytics_snapshots FOR SELECT TO ayn_staging_iam_agenda
  USING (workspace_id IN (SELECT a.workspace_id FROM annual_agenda_actor() a));
CREATE POLICY analytics_read ON analytics_reports FOR SELECT TO ayn_staging_iam_agenda
  USING (workspace_id IN (SELECT a.workspace_id FROM annual_agenda_actor() a));
CREATE POLICY analytics_capture ON analytics_snapshots FOR INSERT TO ayn_staging_iam_agenda
  WITH CHECK (EXISTS (SELECT 1 FROM analytics_actor() a WHERE a.workspace_id=analytics_snapshots.workspace_id
    AND a.id=analytics_snapshots.creator_mandate_id AND a.subject=analytics_snapshots.creator_subject));
CREATE POLICY analytics_publish ON analytics_reports FOR INSERT TO ayn_staging_iam_agenda
  WITH CHECK (EXISTS (SELECT 1 FROM analytics_actor() a WHERE a.workspace_id=analytics_reports.workspace_id
    AND a.id=analytics_reports.publisher_mandate_id AND a.subject=analytics_reports.publisher_subject));
COMMIT;
