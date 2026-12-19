BEGIN;
SET LOCAL search_path=ayn_office,pg_catalog;

GRANT SELECT ON pora_programs,pora_events,pora_division_audit TO ayn_staging_iam_agenda;
GRANT SELECT (workspace_id,event_id,status) ON pora_event_reports TO ayn_staging_iam_agenda;
GRANT INSERT ON pora_programs,pora_events,pora_program_audit,pora_event_audit,pora_event_access_closures,
  pora_division_audit,access_events,access_divisions TO ayn_staging_iam_agenda;
GRANT UPDATE (name,description,status,version,updated_by_mandate_id,updated_at) ON pora_programs TO ayn_staging_iam_agenda;
GRANT UPDATE (name,description,venue,starts_at_ms,ends_at_ms,status,version,updated_by_mandate_id,updated_at,synthetic_location_id)
  ON pora_events TO ayn_staging_iam_agenda;
GRANT UPDATE (name) ON access_events,access_divisions TO ayn_staging_iam_agenda;

CREATE POLICY staging_pora_report_count ON pora_event_reports FOR SELECT TO ayn_staging_iam_agenda USING (true);
CREATE POLICY staging_pora_division_history ON pora_division_audit FOR SELECT TO ayn_staging_iam_agenda USING (true);

DO $policies$
DECLARE relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY['pora_programs','pora_events','pora_program_audit','pora_event_audit',
    'pora_event_access_closures','pora_division_audit','access_events','access_divisions']
  LOOP
    EXECUTE format('CREATE POLICY staging_pora_insert ON %I FOR INSERT TO ayn_staging_iam_agenda WITH CHECK (true)',relation);
  END LOOP;
  FOREACH relation IN ARRAY ARRAY['pora_programs','pora_events','access_events','access_divisions']
  LOOP
    EXECUTE format('CREATE POLICY staging_pora_update ON %I FOR UPDATE TO ayn_staging_iam_agenda USING (true) WITH CHECK (true)',relation);
  END LOOP;
END $policies$;
COMMIT;
