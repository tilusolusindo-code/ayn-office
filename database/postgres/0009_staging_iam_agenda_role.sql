BEGIN;
SET LOCAL search_path = ayn_office, pg_catalog;

-- This NOLOGIN group is assigned only to the dedicated synthetic application runtime.
-- Authorization remains in the IAM and agenda repositories, never in the Data API.
CREATE ROLE ayn_staging_iam_agenda NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;

GRANT USAGE ON SCHEMA ayn_office TO ayn_staging_iam_agenda;
GRANT EXECUTE ON FUNCTION epoch_seconds() TO ayn_staging_iam_agenda;
GRANT SELECT ON active_mandates, access_delegation_rules, eligible_mandate_handovers,
  redeemable_invitations TO ayn_staging_iam_agenda;
GRANT SELECT ON workspaces, access_events, access_divisions, identities, mandates, invitations,
  sessions, access_notifications, agenda_entries TO ayn_staging_iam_agenda;
GRANT INSERT ON identities, mandates, sessions, access_audit, access_notifications,
  agenda_entries, agenda_audit TO ayn_staging_iam_agenda;
GRANT UPDATE (id) ON workspaces TO ayn_staging_iam_agenda;
GRANT UPDATE (accepted_at, accepted_subject) ON invitations TO ayn_staging_iam_agenda;
GRANT UPDATE (parent_id, revoked_at) ON mandates TO ayn_staging_iam_agenda;
GRANT UPDATE (revoked_at) ON sessions TO ayn_staging_iam_agenda;
GRANT UPDATE (read_at) ON access_notifications TO ayn_staging_iam_agenda;
GRANT UPDATE (title, location, notes, starts_at, ends_at, status, version, updated_at, updated_by)
  ON agenda_entries TO ayn_staging_iam_agenda;

DO $policies$
DECLARE relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY['workspaces','access_events','access_divisions','identities','mandates',
    'invitations','sessions','access_notifications','agenda_entries']
  LOOP
    EXECUTE format('CREATE POLICY staging_iam_agenda_read ON %I FOR SELECT TO ayn_staging_iam_agenda USING (true)',relation);
  END LOOP;
  FOREACH relation IN ARRAY ARRAY['identities','mandates','sessions','access_audit','access_notifications','agenda_entries','agenda_audit']
  LOOP
    EXECUTE format('CREATE POLICY staging_iam_agenda_insert ON %I FOR INSERT TO ayn_staging_iam_agenda WITH CHECK (true)',relation);
  END LOOP;
  FOREACH relation IN ARRAY ARRAY['invitations','mandates','sessions','access_notifications','agenda_entries']
  LOOP
    EXECUTE format('CREATE POLICY staging_iam_agenda_update ON %I FOR UPDATE TO ayn_staging_iam_agenda USING (true) WITH CHECK (true)',relation);
  END LOOP;
END $policies$;

-- Invitation redemption locks the workspace row. The role cannot modify that row.
CREATE POLICY staging_iam_agenda_lock ON workspaces
  FOR UPDATE TO ayn_staging_iam_agenda USING (true) WITH CHECK (false);
COMMIT;
