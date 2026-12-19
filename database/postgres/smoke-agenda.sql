-- Roll back synthetic rows while preserving assertion failures.
DO $smoke$
DECLARE
  stamp bigint := ayn_office.epoch_seconds();
  scope_id text := 'smoke-ayn-agenda';
  actor text := 'smoke-ayn-agenda-owner';
BEGIN
  BEGIN
    INSERT INTO ayn_office.workspaces VALUES (scope_id,'Synthetic agenda fixture');
    INSERT INTO ayn_office.identities VALUES (actor,'smoke-ayn-agenda@example.invalid',stamp);
    INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,starts_at,expires_at)
      VALUES (actor,actor,scope_id,'owner',stamp-1,stamp+900);
    INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at)
      VALUES (repeat('a',64),actor,stamp-1,stamp+900);

    INSERT INTO ayn_office.agenda_entries VALUES
      (scope_id,'meeting',actor,'principal','Synthetic briefing','','',stamp*1000,stamp*1000+1000,
        'scheduled',1,stamp,stamp,actor);
    UPDATE ayn_office.agenda_entries SET status='cancelled',version=2
      WHERE workspace_id=scope_id AND id='meeting';
    IF (SELECT array_agg(action ORDER BY version) FROM ayn_office.agenda_audit WHERE workspace_id=scope_id)
      IS DISTINCT FROM ARRAY['created','cancelled'] THEN
      RAISE EXCEPTION 'Agenda audit mismatch';
    END IF;

    INSERT INTO ayn_office.google_oauth_states VALUES
      (actor,scope_id,repeat('a',64),repeat('b',64),'synthetic-verifier','https://example.invalid',stamp+600,stamp);
    INSERT INTO ayn_office.google_calendar_connections(subject,workspace_id,google_subject,google_email,refresh_sealed,created_at)
      VALUES (actor,scope_id,'google-smoke','google@example.invalid','synthetic-sealed',stamp);
    IF NOT EXISTS (SELECT 1 FROM ayn_office.google_calendar_connections
      WHERE subject=actor AND sync_generation ~ '^[a-f0-9]{32}$') THEN
      RAISE EXCEPTION 'Google generation missing';
    END IF;
    UPDATE ayn_office.google_calendar_connections SET calendar_id='calendar',calendar_name='Synthetic calendar' WHERE subject=actor;
    UPDATE ayn_office.google_calendar_connections SET revoking=1,revocation_claimed_at=stamp WHERE subject=actor;
    DELETE FROM ayn_office.google_calendar_connections WHERE subject=actor;
    IF (SELECT array_agg(action ORDER BY id) FROM ayn_office.google_calendar_audit WHERE workspace_id=scope_id)
      IS DISTINCT FROM ARRAY['connected','calendar_selected','disconnect_started','disconnected'] THEN
      RAISE EXCEPTION 'Google audit mismatch';
    END IF;
    RAISE SQLSTATE 'P2001' USING MESSAGE='Roll back synthetic fixtures';
  EXCEPTION WHEN SQLSTATE 'P2001' THEN
    RAISE NOTICE 'Agenda and OAuth schema smoke passed';
  END;
END;
$smoke$;
