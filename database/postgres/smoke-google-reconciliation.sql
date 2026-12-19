-- Assert import and decision side effects, then roll back all fixture rows.
DO $smoke$
DECLARE
  stamp bigint := ayn_office.epoch_seconds();
  scope_id text := 'smoke-ayn-reconcile';
  actor text := 'smoke-ayn-reconcile-owner';
BEGIN
  BEGIN
    INSERT INTO ayn_office.workspaces VALUES (scope_id,'Synthetic reconciliation');
    INSERT INTO ayn_office.identities VALUES (actor,'smoke-ayn-reconcile@example.invalid',stamp);
    INSERT INTO ayn_office.google_calendar_connections(subject,workspace_id,google_subject,google_email,
      calendar_id,calendar_name,refresh_sealed,created_at)
    VALUES (actor,scope_id,'google-reconcile-smoke','google@example.invalid','calendar','Synthetic calendar','sealed-fixture',stamp);
    INSERT INTO ayn_office.google_calendar_pull(subject,calendar_id,generation)
      SELECT subject,calendar_id,sync_generation FROM ayn_office.google_calendar_connections WHERE subject=actor;
    INSERT INTO ayn_office.google_calendar_candidates VALUES (actor,'event','tag','Synthetic agenda',stamp*1000,stamp*1000+1000,1);
    INSERT INTO ayn_office.google_calendar_imports(workspace_id,google_subject,calendar_id,event_id,agenda_id,imported_by,imported_at,source_etag)
    VALUES (scope_id,'google-reconcile-smoke','calendar','event','agenda',actor,stamp,'tag');
    INSERT INTO ayn_office.google_agenda_reviews VALUES (actor,scope_id,'agenda','cancel-v2',1,'cancel',NULL,NULL,NULL,NULL);
    INSERT INTO ayn_office.google_agenda_decisions VALUES (scope_id,'agenda','cancel-v2',actor,1,'google',stamp);
    SET CONSTRAINTS ALL IMMEDIATE;
    IF EXISTS (SELECT 1 FROM ayn_office.google_calendar_candidates WHERE subject=actor) OR
       EXISTS (SELECT 1 FROM ayn_office.google_agenda_reviews WHERE subject=actor) OR
       NOT EXISTS (SELECT 1 FROM ayn_office.agenda_entries WHERE workspace_id=scope_id AND version=2 AND status='cancelled') OR
       (SELECT array_agg(action ORDER BY version) FROM ayn_office.agenda_audit WHERE workspace_id=scope_id)
         IS DISTINCT FROM ARRAY['created','cancelled'] THEN
      RAISE EXCEPTION 'Google reconciliation assertions failed';
    END IF;
    UPDATE ayn_office.google_calendar_connections SET calendar_id='different-calendar' WHERE subject=actor;
    IF EXISTS (SELECT 1 FROM ayn_office.google_calendar_pull WHERE subject=actor) THEN
      RAISE EXCEPTION 'Calendar change left the old pull state';
    END IF;
    RAISE SQLSTATE 'P2001' USING MESSAGE='Roll back synthetic fixtures';
  EXCEPTION WHEN SQLSTATE 'P2001' THEN
    RAISE NOTICE 'Google reconciliation schema smoke passed';
  END;
END;
$smoke$;
