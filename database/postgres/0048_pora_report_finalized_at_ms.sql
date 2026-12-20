BEGIN;
SET LOCAL search_path=ayn_office,pg_catalog;

-- Legacy finals retain seconds and their original snapshots. No historical backfill.
ALTER TABLE pora_event_reports ADD COLUMN finalized_at_ms BIGINT CHECK (
  finalized_at_ms IS NULL OR (status='final' AND finalized_at_ms>=0 AND finalized_at_ms/1000=updated_at)
);

CREATE FUNCTION stamp_pora_report_finalization() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,ayn_office AS $$
DECLARE
  finalized_ms bigint := floor(extract(epoch FROM statement_timestamp())*1000)::bigint;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pora_events e WHERE e.workspace_id=NEW.workspace_id AND e.id=NEW.event_id
      AND e.status='completed' AND e.ends_at_ms<=finalized_ms
  ) THEN
    RAISE EXCEPTION 'PORA event has not ended' USING ERRCODE='23514';
  END IF;
  -- Keep the existing audit and finance snapshot seconds tied to this exact instant.
  NEW.finalized_at_ms := finalized_ms;
  NEW.updated_at := finalized_ms/1000;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION stamp_pora_report_finalization() FROM PUBLIC;
CREATE TRIGGER stamp_pora_report_finalization BEFORE UPDATE OF status ON pora_event_reports
  FOR EACH ROW WHEN (OLD.status='draft' AND NEW.status='final') EXECUTE FUNCTION stamp_pora_report_finalization();

COMMIT;
