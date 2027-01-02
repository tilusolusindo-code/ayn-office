-- PROPOSAL ONLY. Undoes analytics_snapshots_v1_PROPOSAL.sql. Touches only the objects that proposal created.
BEGIN;
SET LOCAL search_path=ayn_office,pg_catalog;
DROP FUNCTION IF EXISTS analytics_report_status(text,date,text);
DROP TABLE IF EXISTS analytics_reports;
DROP TABLE IF EXISTS analytics_snapshots;
DROP FUNCTION IF EXISTS capture_analytics_snapshot();
DROP FUNCTION IF EXISTS publish_analytics_report();
DROP FUNCTION IF EXISTS analytics_reject_change();
DROP FUNCTION IF EXISTS analytics_wib_midnight_ms(date);
DROP FUNCTION IF EXISTS analytics_actor();
COMMIT;
