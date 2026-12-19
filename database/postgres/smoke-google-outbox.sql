-- Exercise outbox row leasing and local-only edits against the deployed schema.
DO $smoke$
DECLARE
  stamp bigint := ayn_office.epoch_seconds();
  scope_id text := 'smoke-ayn-outbox';
  actor text := 'smoke-ayn-outbox-owner';
  acquired text;
BEGIN
  BEGIN
    INSERT INTO ayn_office.workspaces VALUES (scope_id,'Synthetic outbox fixture');
    INSERT INTO ayn_office.identities VALUES (actor,'smoke-ayn-outbox@example.invalid',stamp);
    INSERT INTO ayn_office.agenda_entries VALUES
      (scope_id,'meeting',actor,'office','Synthetic meeting','','',stamp*1000,stamp*1000+1000,
        'scheduled',1,stamp,stamp,actor);
    INSERT INTO ayn_office.google_calendar_connections(subject,workspace_id,google_subject,google_email,
      refresh_sealed,calendar_id,calendar_name,created_at)
    VALUES (actor,scope_id,'google-outbox-smoke','google@example.invalid','synthetic-sealed','calendar','Synthetic calendar',stamp);
    INSERT INTO ayn_office.agenda_google_sync(workspace_id,agenda_id,subject,calendar_id,google_subject,generation,remote_id,request_meet)
      SELECT workspace_id,'meeting',subject,calendar_id,google_subject,sync_generation,'remote-outbox-smoke',0
      FROM ayn_office.google_calendar_connections WHERE subject=actor;

    UPDATE ayn_office.agenda_google_sync SET lease='synthetic-lease',lease_expires_at=stamp+90
      WHERE remote_id=(
        SELECT s.remote_id FROM ayn_office.agenda_google_sync s
        WHERE s.workspace_id=scope_id AND s.lease_expires_at<=stamp
        LIMIT 1 FOR UPDATE OF s SKIP LOCKED
      ) RETURNING lease INTO acquired;
    IF acquired IS DISTINCT FROM 'synthetic-lease' THEN
      RAISE EXCEPTION 'Outbox lease did not succeed';
    END IF;
    UPDATE ayn_office.agenda_google_sync SET applied_version=1,lease=NULL,lease_expires_at=0
      WHERE workspace_id=scope_id AND lease=acquired;
    UPDATE ayn_office.agenda_entries SET notes='Local only',version=2 WHERE workspace_id=scope_id AND id='meeting';
    UPDATE ayn_office.agenda_entries SET status='cancelled',version=3 WHERE workspace_id=scope_id AND id='meeting';

    IF NOT EXISTS (SELECT 1 FROM ayn_office.agenda_google_sync
      WHERE workspace_id=scope_id AND applied_version=2 AND lease IS NULL) THEN
      RAISE EXCEPTION 'Outbox lost a cancellation or queued a local-only change';
    END IF;
    RAISE SQLSTATE 'P2001' USING MESSAGE='Roll back synthetic fixtures';
  EXCEPTION WHEN SQLSTATE 'P2001' THEN
    RAISE NOTICE 'Google outbox schema smoke passed';
  END;
END;
$smoke$;
