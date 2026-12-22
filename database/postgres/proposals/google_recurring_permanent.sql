-- Isolated PostgreSQL only. Apply after google_all_day_permanent.sql; not a cloud migration.
BEGIN;
SET LOCAL search_path=ayn_office,pg_catalog;
ALTER TABLE google_calendar_shape_claims DROP CONSTRAINT google_calendar_shape_claims_shape_check,
  ADD CONSTRAINT google_calendar_shape_claims_shape_check CHECK(shape IN ('date','timed','recurring','recurring_date'));
CREATE TABLE google_recurring_receipts (
  workspace_id text NOT NULL REFERENCES workspaces(id),
  calendar_id text NOT NULL,
  series_id text NOT NULL CHECK (char_length(series_id) BETWEEN 1 AND 1024),
  original_ms bigint NOT NULL CHECK (original_ms BETWEEN 0 AND 253402300799999),
  event_id text NOT NULL CHECK (char_length(event_id) BETWEEN 1 AND 1024),
  agenda_id text NOT NULL,
  revision text NOT NULL CHECK (revision ~ '^[a-f0-9]{64}$'),
  imported_by text NOT NULL REFERENCES identities(subject),
  imported_mandate_id text NOT NULL REFERENCES mandates(id),
  imported_at bigint NOT NULL DEFAULT epoch_seconds(),
  PRIMARY KEY(workspace_id,calendar_id,series_id,original_ms),
  UNIQUE(workspace_id,calendar_id,event_id),
  UNIQUE(workspace_id,agenda_id),
  FOREIGN KEY(workspace_id,agenda_id) REFERENCES agenda_entries(workspace_id,id) DEFERRABLE INITIALLY DEFERRED
);
ALTER TABLE google_recurring_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON google_recurring_receipts FROM PUBLIC,ayn_staging_iam_agenda,ayn_calendar_day_rehearsal;

CREATE TABLE google_recurring_day_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id text NOT NULL REFERENCES workspaces(id),
  calendar_id text NOT NULL,
  series_id text NOT NULL CHECK (char_length(series_id) BETWEEN 1 AND 1024),
  original_date date NOT NULL,
  event_id text NOT NULL CHECK (char_length(event_id) BETWEEN 1 AND 1024),
  office_entry_id uuid NOT NULL REFERENCES google_all_day_office_entries(id) DEFERRABLE INITIALLY DEFERRED,
  revision text NOT NULL CHECK (revision ~ '^[a-f0-9]{64}$'),
  imported_by text NOT NULL REFERENCES identities(subject),
  imported_mandate_id text NOT NULL REFERENCES mandates(id),
  imported_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  UNIQUE(workspace_id,calendar_id,series_id,original_date),
  UNIQUE(workspace_id,calendar_id,event_id),
  UNIQUE(office_entry_id)
);
ALTER TABLE google_recurring_day_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON google_recurring_day_receipts FROM PUBLIC,ayn_staging_iam_agenda,ayn_calendar_day_rehearsal;

-- Preserve normal Agenda write, audited import, and no-link-back behavior by reusing
-- google_calendar_imports. Recurring imported slots must not collide with other shapes.
CREATE OR REPLACE FUNCTION reserve_google_calendar_shape() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,ayn_office,pg_temp AS $$
DECLARE needed text; source_event text; held text;
BEGIN
  IF TG_RELID='ayn_office.google_all_day_office_entries'::regclass THEN
    source_event:=NEW.event_id;
    needed:=CASE WHEN EXISTS(SELECT 1 FROM google_recurring_day_receipts r WHERE r.workspace_id=NEW.workspace_id
        AND r.calendar_id=NEW.calendar_id AND r.event_id=NEW.event_id AND r.office_entry_id=NEW.id)
      THEN 'recurring_date' ELSE 'date' END;
  ELSIF TG_RELID='ayn_office.google_calendar_imports'::regclass THEN
    source_event:=NEW.event_id;
    needed:=CASE WHEN EXISTS(SELECT 1 FROM google_recurring_receipts r WHERE r.workspace_id=NEW.workspace_id
        AND r.calendar_id=NEW.calendar_id AND r.event_id=NEW.event_id AND r.agenda_id=NEW.agenda_id)
      THEN 'recurring' ELSE 'timed' END;
  ELSIF TG_RELID='ayn_office.agenda_google_sync'::regclass THEN
    needed:='timed'; source_event:=NEW.remote_id;
  ELSE RAISE EXCEPTION 'Unrecognized Calendar source'; END IF;
  INSERT INTO google_calendar_shape_claims AS c VALUES(NEW.workspace_id,NEW.calendar_id,source_event,needed)
    ON CONFLICT(workspace_id,calendar_id,event_id) DO UPDATE SET shape=c.shape
    WHERE c.shape=excluded.shape RETURNING c.shape INTO held;
  IF held IS NULL THEN
    RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='ayn_google_calendar_shape_conflict',
        MESSAGE='Calendar source already belongs to another event shape';
  END IF;
  RETURN NEW;
END;
$$;

CREATE FUNCTION google_recurring_accept(p_workspace text,p_email text,p_calendar text,p_google text,
    p_generation text,p_series text,p_selected jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,ayn_office,pg_temp AS $$
DECLARE requester text; reviewer text; current_epoch bigint; x jsonb; existing text; new_id text; changed boolean;
  shape_conflict text; output jsonb:='[]'::jsonb;
BEGIN
  IF p_calendar IS NULL OR p_calendar !~ '^[A-Za-z0-9._+-]{1,255}@group[.]calendar[.]google[.]com$'
    OR coalesce(length(p_series),0) NOT BETWEEN 1 AND 1024
    OR jsonb_typeof(p_selected) IS DISTINCT FROM 'array' THEN RETURN NULL; END IF;
  IF jsonb_array_length(p_selected) NOT BETWEEN 1 AND 20 THEN RETURN NULL; END IF;
  IF (SELECT count(DISTINCT j->>'id') FROM jsonb_array_elements(p_selected) j)<>jsonb_array_length(p_selected)
    OR (SELECT count(DISTINCT j->>'eventId') FROM jsonb_array_elements(p_selected) j)<>jsonb_array_length(p_selected)
    OR (SELECT count(DISTINCT j->>'originalMs') FROM jsonb_array_elements(p_selected) j)<>jsonb_array_length(p_selected)
    OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_selected) j
      WHERE jsonb_typeof(j)<>'object' OR coalesce(j->>'id','') !~ '^[a-f0-9]{64}$'
        OR coalesce(j->>'revision','') !~ '^[a-f0-9]{64}$' OR coalesce(length(j->>'eventId'),0) NOT BETWEEN 1 AND 1024
        OR coalesce(length(j->>'etag'),0) NOT BETWEEN 1 AND 256 OR coalesce(length(trim(j->>'title')),0) NOT BETWEEN 1 AND 160
        OR coalesce(j->>'originalMs','') !~ '^[0-9]{1,15}$' OR coalesce(j->>'startMs','') !~ '^[0-9]{1,15}$'
        OR coalesce(j->>'endMs','') !~ '^[0-9]{1,15}$')
    THEN RETURN NULL;
  END IF;
  SELECT a.subject,a.mandate_id INTO requester,reviewer FROM google_all_day_actor(p_workspace,p_email) a;
  IF requester IS NULL THEN RETURN NULL; END IF;
  -- Serialize recurring batches for this workspace; legacy pull and import also lock p.
  PERFORM 1 FROM workspaces w WHERE w.id=p_workspace FOR NO KEY UPDATE;
  BEGIN
    INSERT INTO google_calendar_pull(subject,calendar_id,generation)
      SELECT g.subject,g.calendar_id,g.sync_generation FROM google_calendar_connections g
      WHERE g.subject=requester AND g.workspace_id=p_workspace AND g.calendar_id=p_calendar
        AND g.sync_generation=p_generation AND g.google_subject=p_google AND g.google_email=p_email AND g.revoking=0
      ON CONFLICT(subject) DO NOTHING;
    SELECT p.epoch INTO current_epoch
    FROM google_calendar_pull p JOIN google_calendar_connections g ON g.subject=p.subject
      AND g.calendar_id=p.calendar_id AND g.sync_generation=p.generation
    WHERE p.subject=requester AND g.workspace_id=p_workspace AND g.calendar_id=p_calendar
      AND g.sync_generation=p_generation AND g.google_subject=p_google AND g.google_email=p_email AND g.revoking=0
    FOR UPDATE OF p FOR SHARE OF g;
    IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM google_all_day_actor(p_workspace,p_email)) THEN
      RAISE EXCEPTION SQLSTATE 'P1001';
    END IF;
    FOR x IN SELECT j FROM jsonb_array_elements(p_selected) j LOOP
      SELECT r.agenda_id INTO existing FROM google_recurring_receipts r WHERE r.workspace_id=p_workspace
        AND r.calendar_id=p_calendar AND r.series_id=p_series AND r.original_ms=(x->>'originalMs')::bigint;
      IF FOUND THEN
        output:=output||jsonb_build_array(jsonb_build_object('id',x->>'id','agendaId',existing,'status','existing'));
        CONTINUE;
      END IF;
      IF (x->>'startMs')::bigint>=(x->>'endMs')::bigint OR (x->>'endMs')::bigint>253402300799999
        OR (x->>'endMs')::bigint<=epoch_seconds()*1000 OR x->>'eventId'=p_series
        OR EXISTS(SELECT 1 FROM google_calendar_imports i WHERE i.workspace_id=p_workspace
          AND i.calendar_id=p_calendar AND i.event_id=x->>'eventId') THEN
        RAISE EXCEPTION SQLSTATE 'P1001';
      END IF;
      new_id:=gen_random_uuid()::text;
      INSERT INTO google_recurring_receipts(workspace_id,calendar_id,series_id,original_ms,event_id,
        agenda_id,revision,imported_by,imported_mandate_id)
      VALUES(p_workspace,p_calendar,p_series,(x->>'originalMs')::bigint,x->>'eventId',new_id,x->>'revision',requester,reviewer)
      ON CONFLICT DO NOTHING;
      IF NOT FOUND THEN RAISE EXCEPTION SQLSTATE 'P1001'; END IF;
      INSERT INTO google_calendar_candidates(subject,event_id,etag,title,starts_at,ends_at,epoch)
      VALUES(requester,x->>'eventId',x->>'etag',x->>'title',(x->>'startMs')::bigint,(x->>'endMs')::bigint,current_epoch)
      ON CONFLICT(subject,event_id) DO NOTHING;
      changed:=FOUND;
      IF NOT changed AND NOT EXISTS(SELECT 1 FROM google_calendar_candidates c
        WHERE c.subject=requester AND c.event_id=x->>'eventId' AND c.epoch=current_epoch
        AND c.etag=x->>'etag' AND c.title=x->>'title' AND c.starts_at=(x->>'startMs')::bigint
        AND c.ends_at=(x->>'endMs')::bigint) THEN RAISE EXCEPTION SQLSTATE 'P1001'; END IF;
      INSERT INTO google_calendar_imports(workspace_id,google_subject,calendar_id,event_id,agenda_id,imported_by,imported_at,source_etag)
      VALUES(p_workspace,p_google,p_calendar,x->>'eventId',new_id,requester,epoch_seconds(),x->>'etag');
      output:=output||jsonb_build_array(jsonb_build_object('id',x->>'id','agendaId',new_id,'status','created'));
    END LOOP;
    RETURN jsonb_build_object('entries',output);
  EXCEPTION WHEN SQLSTATE 'P1001' THEN RETURN NULL;
    WHEN check_violation THEN
      GET STACKED DIAGNOSTICS shape_conflict=CONSTRAINT_NAME;
      IF shape_conflict='ayn_google_calendar_shape_conflict' THEN RETURN NULL; END IF;
      RAISE;
  END;
END;
$$;
REVOKE ALL ON FUNCTION google_recurring_accept(text,text,text,text,text,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION google_recurring_accept(text,text,text,text,text,text,jsonb) TO ayn_staging_iam_agenda;
CREATE FUNCTION google_recurring_day_accept(p_workspace text,p_email text,p_calendar text,p_google text,
    p_generation text,p_series text,p_selected jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,ayn_office,pg_temp AS $$
DECLARE requester text; reviewer text; x jsonb; existing uuid; new_id uuid; receipt_id uuid;
  shape_conflict text; output jsonb:='[]'::jsonb;
BEGIN
  IF p_calendar IS NULL OR p_calendar !~ '^[A-Za-z0-9._+-]{1,255}@group[.]calendar[.]google[.]com$'
    OR coalesce(length(p_series),0) NOT BETWEEN 1 AND 1024
    OR jsonb_typeof(p_selected) IS DISTINCT FROM 'array' THEN RETURN NULL; END IF;
  IF jsonb_array_length(p_selected) NOT BETWEEN 1 AND 20 THEN RETURN NULL; END IF;
  IF (SELECT count(DISTINCT j->>'id') FROM jsonb_array_elements(p_selected) j)<>jsonb_array_length(p_selected)
    OR (SELECT count(DISTINCT j->>'eventId') FROM jsonb_array_elements(p_selected) j)<>jsonb_array_length(p_selected)
    OR (SELECT count(DISTINCT j->>'originalStartDate') FROM jsonb_array_elements(p_selected) j)<>jsonb_array_length(p_selected)
    OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_selected) j
      WHERE jsonb_typeof(j)<>'object' OR coalesce(j->>'id','') !~ '^[a-f0-9]{64}$'
        OR coalesce(j->>'revision','') !~ '^[a-f0-9]{64}$' OR coalesce(length(j->>'eventId'),0) NOT BETWEEN 1 AND 1024
        OR coalesce(length(trim(j->>'title')),0) NOT BETWEEN 1 AND 160
        OR coalesce(j->>'originalStartDate','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
        OR coalesce(j->>'startDate','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
        OR coalesce(j->>'endDateExclusive','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
    THEN RETURN NULL;
  END IF;
  SELECT a.subject,a.mandate_id INTO requester,reviewer FROM google_all_day_actor(p_workspace,p_email) a;
  IF requester IS NULL THEN RETURN NULL; END IF;
  PERFORM 1 FROM workspaces w WHERE w.id=p_workspace FOR NO KEY UPDATE;
  BEGIN
    PERFORM 1 FROM google_calendar_connections g
    WHERE g.subject=requester AND g.workspace_id=p_workspace AND g.calendar_id=p_calendar
      AND g.sync_generation=p_generation AND g.google_subject=p_google AND g.google_email=p_email
      AND g.calendar_timezone='Asia/Jakarta' AND g.revoking=0 FOR SHARE OF g;
    IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM google_all_day_actor(p_workspace,p_email)) THEN
      RAISE EXCEPTION SQLSTATE 'P1001';
    END IF;
    FOR x IN SELECT j FROM jsonb_array_elements(p_selected) j LOOP
      SELECT r.office_entry_id INTO existing FROM google_recurring_day_receipts r WHERE r.workspace_id=p_workspace
        AND r.calendar_id=p_calendar AND r.series_id=p_series AND r.original_date=(x->>'originalStartDate')::date;
      IF FOUND THEN
        output:=output||jsonb_build_array(jsonb_build_object('id',x->>'id','officeEntryId',existing,'status','existing'));
        CONTINUE;
      END IF;
      IF (x->>'startDate')::date>=(x->>'endDateExclusive')::date
        OR (x->>'endDateExclusive')::date<=(statement_timestamp() AT TIME ZONE 'Asia/Jakarta')::date
        OR x->>'eventId'=p_series THEN RAISE EXCEPTION SQLSTATE 'P1001'; END IF;
      new_id:=gen_random_uuid();
      INSERT INTO google_recurring_day_receipts(workspace_id,calendar_id,series_id,original_date,event_id,
        office_entry_id,revision,imported_by,imported_mandate_id)
      VALUES(p_workspace,p_calendar,p_series,(x->>'originalStartDate')::date,x->>'eventId',
        new_id,x->>'revision',requester,reviewer)
      ON CONFLICT DO NOTHING RETURNING id INTO receipt_id;
      IF NOT FOUND THEN RAISE EXCEPTION SQLSTATE 'P1001'; END IF;
      INSERT INTO google_all_day_office_entries(id,workspace_id,calendar_id,event_id,candidate_id,source_revision,
        title,starts_on,ends_before,imported_by,imported_mandate_id)
      VALUES(new_id,p_workspace,p_calendar,x->>'eventId',receipt_id,gen_random_uuid(),
        x->>'title',(x->>'startDate')::date,(x->>'endDateExclusive')::date,requester,reviewer);
      output:=output||jsonb_build_array(jsonb_build_object('id',x->>'id','officeEntryId',new_id,'status','created'));
    END LOOP;
    RETURN jsonb_build_object('entries',output);
  EXCEPTION WHEN SQLSTATE 'P1001' THEN RETURN NULL;
    WHEN check_violation THEN
      GET STACKED DIAGNOSTICS shape_conflict=CONSTRAINT_NAME;
      IF shape_conflict='ayn_google_calendar_shape_conflict' THEN RETURN NULL; END IF;
      RAISE;
  END;
END;
$$;
REVOKE ALL ON FUNCTION google_recurring_day_accept(text,text,text,text,text,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION google_recurring_day_accept(text,text,text,text,text,text,jsonb) TO ayn_staging_iam_agenda;
COMMIT;
