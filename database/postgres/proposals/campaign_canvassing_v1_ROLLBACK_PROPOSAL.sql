-- PROPOSAL ONLY. Refuses to run when any canvassing event exists (audit history is never deleted).
BEGIN;
SET LOCAL search_path=ayn_office,pg_catalog;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM ayn_office.campaign_canvassing_events) THEN
    RAISE EXCEPTION 'canvassing rollback refused: events exist';
  END IF;
END $$;
DROP FUNCTION staging_change_canvassing(text,uuid,text,text,uuid,text,integer,text,integer);
DROP VIEW campaign_canvassing_current;
DROP TABLE campaign_canvassing_events;
DROP FUNCTION reject_campaign_canvassing_mutation();
COMMIT;
