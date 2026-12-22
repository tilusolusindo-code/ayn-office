BEGIN;
SET LOCAL search_path = ayn_office, pg_catalog;

-- The application checks session, workspace and mandate in each repository operation.
-- Grant only the Google and trigger relations used by this runtime.
GRANT SELECT ON google_agenda_sources, google_oauth_states, google_calendar_connections,
  google_calendar_pull, google_calendar_candidates, google_agenda_reviews, google_agenda_decisions,
  agenda_google_sync, google_calendar_imports TO ayn_staging_iam_agenda;
GRANT INSERT, UPDATE, DELETE ON google_oauth_states, google_calendar_connections, google_calendar_pull,
  google_calendar_candidates, google_agenda_reviews TO ayn_staging_iam_agenda;
GRANT INSERT ON google_calendar_audit, google_agenda_decisions, agenda_google_sync,
  google_calendar_imports TO ayn_staging_iam_agenda;
GRANT UPDATE (generation, applied_version, blocked_version, last_error, next_attempt_at, lease,
  lease_expires_at, review_hold, meet_status, meet_url, accepted_fingerprint)
  ON agenda_google_sync TO ayn_staging_iam_agenda;

DO $policies$
DECLARE relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY['google_oauth_states','google_calendar_connections','google_calendar_pull',
    'google_calendar_candidates','google_agenda_reviews']
  LOOP
    EXECUTE format('CREATE POLICY staging_google_lifecycle ON %I TO ayn_staging_iam_agenda USING (true) WITH CHECK (true)',relation);
  END LOOP;
  FOREACH relation IN ARRAY ARRAY['google_agenda_decisions','agenda_google_sync','google_calendar_imports']
  LOOP
    EXECUTE format('CREATE POLICY staging_google_read ON %I FOR SELECT TO ayn_staging_iam_agenda USING (true)',relation);
  END LOOP;
  FOREACH relation IN ARRAY ARRAY['google_calendar_audit','google_agenda_decisions','agenda_google_sync','google_calendar_imports']
  LOOP
    EXECUTE format('CREATE POLICY staging_google_insert ON %I FOR INSERT TO ayn_staging_iam_agenda WITH CHECK (true)',relation);
  END LOOP;
END $policies$;

CREATE POLICY staging_google_update ON agenda_google_sync
  FOR UPDATE TO ayn_staging_iam_agenda USING (true) WITH CHECK (true);
COMMIT;
