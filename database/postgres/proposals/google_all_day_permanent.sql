-- Disposable rehearsal only. Never add to automated staging/production migrations.
-- Candidate writes require the verified PostgreSQL provider-page lease.
BEGIN;
SET LOCAL search_path=ayn_office,pg_catalog;
CREATE ROLE ayn_calendar_day_rehearsal NOLOGIN;
GRANT USAGE ON SCHEMA ayn_office TO ayn_calendar_day_rehearsal;

CREATE TABLE google_all_day_candidates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  revision uuid NOT NULL DEFAULT gen_random_uuid(),
  workspace_id text NOT NULL REFERENCES workspaces(id),
  subject text NOT NULL REFERENCES identities(subject),
  google_subject text NOT NULL,
  calendar_id text NOT NULL CHECK (calendar_id ~ '^[A-Za-z0-9._+-]{1,255}@group[.]calendar[.]google[.]com$'),
  generation text NOT NULL,
  pull_epoch bigint NOT NULL DEFAULT 1 CHECK (pull_epoch>0),
  source_etag text NOT NULL DEFAULT 'fixture-revision' CHECK(char_length(source_etag) BETWEEN 1 AND 256),
  event_id text NOT NULL CHECK (char_length(event_id) BETWEEN 1 AND 1024),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  starts_on date NOT NULL,
  ends_before date NOT NULL,
  observed_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  expires_at timestamptz NOT NULL DEFAULT statement_timestamp() + interval '15 minutes',
  CHECK (starts_on>=DATE '0001-01-01' AND ends_before<=DATE '9999-12-31' AND ends_before>starts_on),
  CHECK (expires_at>observed_at AND expires_at<=observed_at+interval '15 minutes'),
  UNIQUE (workspace_id,subject,calendar_id,generation,event_id)
);

CREATE TABLE google_all_day_office_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id text NOT NULL REFERENCES workspaces(id),
  calendar_id text NOT NULL,
  event_id text NOT NULL,
  candidate_id uuid NOT NULL,
  source_revision uuid NOT NULL,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  starts_on date NOT NULL,
  ends_before date NOT NULL,
  imported_by text NOT NULL REFERENCES identities(subject),
  imported_mandate_id text NOT NULL REFERENCES mandates(id),
  imported_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  CHECK (starts_on>=DATE '0001-01-01' AND ends_before<=DATE '9999-12-31' AND ends_before>starts_on),
  UNIQUE (workspace_id,calendar_id,event_id)
);
CREATE INDEX google_all_day_office_window ON google_all_day_office_entries(workspace_id,starts_on,id);
ALTER TABLE google_all_day_candidates ENABLE ROW LEVEL SECURITY;
ALTER TABLE google_all_day_office_entries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON google_all_day_candidates,google_all_day_office_entries FROM PUBLIC,ayn_calendar_day_rehearsal;

-- One reservation for either shape, independent of the Google account after reconnect.
-- Existing sources only reserve their key; no history is rewritten.
CREATE TABLE google_calendar_shape_claims (
  workspace_id text NOT NULL REFERENCES workspaces(id),
  calendar_id text NOT NULL,
  event_id text NOT NULL,
  shape text NOT NULL CHECK(shape IN ('date','timed')),
  PRIMARY KEY(workspace_id,calendar_id,event_id)
);
ALTER TABLE google_calendar_shape_claims ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON google_calendar_shape_claims FROM PUBLIC,ayn_staging_iam_agenda,ayn_calendar_day_rehearsal;
INSERT INTO google_calendar_shape_claims
SELECT workspace_id,calendar_id,event_id,'timed' FROM google_calendar_imports
UNION SELECT workspace_id,calendar_id,remote_id,'timed' FROM agenda_google_sync;

CREATE FUNCTION reserve_google_calendar_shape() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,ayn_office,pg_temp AS $$
DECLARE needed text; source_event text; held text;
BEGIN
  IF TG_RELID='ayn_office.google_all_day_office_entries'::regclass THEN
    needed:='date'; source_event:=NEW.event_id;
  ELSIF TG_RELID='ayn_office.google_calendar_imports'::regclass THEN
    needed:='timed'; source_event:=NEW.event_id;
  ELSIF TG_RELID='ayn_office.agenda_google_sync'::regclass THEN
    needed:='timed'; source_event:=NEW.remote_id;
  ELSE RAISE EXCEPTION 'Unrecognized Calendar source';
  END IF;
  INSERT INTO google_calendar_shape_claims AS claim VALUES(NEW.workspace_id,NEW.calendar_id,source_event,needed)
    ON CONFLICT(workspace_id,calendar_id,event_id) DO UPDATE SET shape=claim.shape
    WHERE claim.shape=excluded.shape RETURNING claim.shape INTO held;
  IF held IS NULL THEN
    RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='ayn_google_calendar_shape_conflict',
      MESSAGE='Calendar source already belongs to another event shape';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION reserve_google_calendar_shape() FROM PUBLIC;
CREATE TRIGGER reserve_google_day_shape BEFORE INSERT ON google_all_day_office_entries
  FOR EACH ROW EXECUTE FUNCTION reserve_google_calendar_shape();
CREATE TRIGGER reserve_google_timed_shape BEFORE INSERT ON google_calendar_imports
  FOR EACH ROW EXECUTE FUNCTION reserve_google_calendar_shape();
CREATE TRIGGER reserve_google_managed_shape BEFORE INSERT ON agenda_google_sync
  FOR EACH ROW EXECUTE FUNCTION reserve_google_calendar_shape();

-- Called only inside the legacy pull transaction, after its SELECT FOR UPDATE and before
-- advancing its cursor. Expired/replaced leases cannot publish a date candidate.
CREATE FUNCTION google_all_day_stage_page(p_session_hash text,p_subject text,p_email text,p_workspace text,
    p_pin text,p_lease text,p_epoch bigint,p_changes jsonb)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,ayn_office,pg_temp AS $$
DECLARE live google_calendar_connections%ROWTYPE;
BEGIN
  IF p_pin IS NULL OR p_epoch<=0 OR p_session_hash !~ '^[0-9a-f]{64}$' OR p_lease !~ '^[0-9a-f]{64}$'
    OR jsonb_typeof(p_changes) IS DISTINCT FROM 'array' THEN RETURN false;
  END IF;
  IF jsonb_array_length(p_changes)>40 THEN RETURN false; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_changes) v
      WHERE jsonb_typeof(v) IS DISTINCT FROM 'object' OR coalesce(length(v->>'id'),0) NOT BETWEEN 1 AND 1024
        OR coalesce(v->>'kind','') NOT IN ('hide','date'))
    OR (SELECT count(DISTINCT v->>'id') FROM jsonb_array_elements(p_changes) v)<>jsonb_array_length(p_changes)
    THEN RETURN false;
  END IF;
  SELECT g.* INTO live FROM google_calendar_pull p JOIN google_calendar_connections g ON g.subject=p.subject
    AND g.calendar_id=p.calendar_id AND g.sync_generation=p.generation
  JOIN sessions s ON s.subject=g.subject AND s.id_hash=p_session_hash
  JOIN identities i ON i.subject=g.subject AND i.email=p_email
  WHERE p.subject=p_subject AND g.workspace_id=p_workspace AND g.calendar_id=p_pin AND g.revoking=0
    AND p.epoch=p_epoch AND p.lease=p_lease AND p.lease_until>epoch_seconds()
    AND s.revoked_at IS NULL AND s.expires_at>epoch_seconds()
    AND EXISTS(SELECT 1 FROM active_mandates m WHERE m.subject=p_subject AND m.workspace_id=p_workspace
       AND m.role IN ('owner','assistant') AND m.event_id IS NULL AND m.division_id IS NULL)
  FOR UPDATE OF p FOR SHARE OF g;
  IF NOT FOUND THEN RETURN false; END IF;
  DELETE FROM google_all_day_candidates c
    USING jsonb_array_elements(p_changes) v
  WHERE c.workspace_id=p_workspace AND c.subject=p_subject AND c.calendar_id=p_pin
    AND c.generation=live.sync_generation AND c.event_id=v->>'id'
    AND (v->>'kind'='hide' OR CASE WHEN v->>'kind'='date' THEN
      (v->>'endDateExclusive')::date<=(statement_timestamp() AT TIME ZONE 'Asia/Jakarta')::date ELSE false END);
  INSERT INTO google_all_day_candidates AS c
    (workspace_id,subject,google_subject,calendar_id,generation,pull_epoch,source_etag,event_id,title,starts_on,ends_before)
  SELECT p_workspace,p_subject,live.google_subject,p_pin,live.sync_generation,p_epoch,
    v->>'etag',v->>'id',v->>'title',(v->>'startDate')::date,(v->>'endDateExclusive')::date
  FROM jsonb_array_elements(p_changes) v
  WHERE v->>'kind'='date' AND (v->>'endDateExclusive')::date>(statement_timestamp() AT TIME ZONE 'Asia/Jakarta')::date
  ON CONFLICT(workspace_id,subject,calendar_id,generation,event_id) DO UPDATE
  SET revision=gen_random_uuid(),pull_epoch=excluded.pull_epoch,source_etag=excluded.source_etag,
      title=excluded.title,starts_on=excluded.starts_on,ends_before=excluded.ends_before,
      observed_at=excluded.observed_at,expires_at=excluded.expires_at
  WHERE (c.pull_epoch,c.source_etag,c.title,c.starts_on,c.ends_before) IS DISTINCT FROM
    (excluded.pull_epoch,excluded.source_etag,excluded.title,excluded.starts_on,excluded.ends_before)
    OR c.expires_at<=statement_timestamp();
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION google_all_day_stage_page(text,text,text,text,text,text,bigint,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION google_all_day_stage_page(text,text,text,text,text,text,bigint,jsonb) TO ayn_staging_iam_agenda;

-- Definer wrappers expose only projected columns. Session cookie digest and active exact
-- mandate remain checked inside the database. Neither direct table grants nor role inheritance.
CREATE FUNCTION google_all_day_actor(p_workspace text,p_email text)
RETURNS TABLE(subject text,mandate_id text)
LANGUAGE sql STABLE SET search_path=pg_catalog,ayn_office,pg_temp AS $$
  SELECT a.subject,a.id FROM staging_actor() a JOIN identities i ON i.subject=a.subject
  WHERE a.workspace_id=p_workspace AND i.email=p_email
    AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL
$$;

CREATE FUNCTION google_all_day_has_access(p_workspace text,p_email text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,ayn_office,pg_temp AS $$
  SELECT EXISTS(SELECT 1 FROM google_all_day_actor(p_workspace,p_email))
$$;

CREATE FUNCTION google_all_day_read_candidates(p_workspace text,p_email text,p_pin text)
RETURNS TABLE(id uuid,revision uuid,title text,"startDate" text,"endDateExclusive" text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,ayn_office,pg_temp AS $$
  SELECT c.id,c.revision,c.title,to_char(c.starts_on,'YYYY-MM-DD'),to_char(c.ends_before,'YYYY-MM-DD')
  FROM google_all_day_actor(p_workspace,p_email) a
  JOIN google_all_day_candidates c ON c.subject=a.subject AND c.workspace_id=p_workspace
  JOIN google_calendar_connections g ON g.subject=c.subject AND g.workspace_id=c.workspace_id
      AND g.google_subject=c.google_subject AND g.calendar_id=c.calendar_id AND g.sync_generation=c.generation
  JOIN google_calendar_pull p ON p.subject=c.subject AND p.calendar_id=c.calendar_id
    AND p.generation=c.generation AND p.epoch=c.pull_epoch
  WHERE p_pin=c.calendar_id AND g.revoking=0 AND c.expires_at>statement_timestamp()
    AND c.observed_at<=statement_timestamp()
    AND NOT EXISTS(SELECT 1 FROM google_all_day_office_entries e WHERE e.workspace_id=p_workspace
      AND e.calendar_id=c.calendar_id AND e.event_id=c.event_id)
    AND NOT EXISTS(SELECT 1 FROM google_calendar_imports i WHERE i.workspace_id=p_workspace
      AND i.calendar_id=c.calendar_id AND i.event_id=c.event_id)
    AND NOT EXISTS(SELECT 1 FROM agenda_google_sync s WHERE s.workspace_id=p_workspace
      AND s.calendar_id=c.calendar_id AND s.remote_id=c.event_id)
  ORDER BY c.starts_on,c.id LIMIT 41
$$;

CREATE FUNCTION google_all_day_accept(p_workspace text,p_email text,p_pin text,p_candidate uuid,p_revision uuid)
RETURNS TABLE(result text,id uuid,title text,"startDate" text,"endDateExclusive" text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,ayn_office,pg_temp AS $$
DECLARE selected google_all_day_candidates%ROWTYPE; stored google_all_day_office_entries%ROWTYPE;
  requester text; reviewer text; created boolean; conflict_name text;
BEGIN
  SELECT a.subject,a.mandate_id INTO requester,reviewer FROM google_all_day_actor(p_workspace,p_email) a;
  IF requester IS NULL THEN RETURN; END IF;
  PERFORM 1 FROM google_calendar_pull p JOIN google_calendar_connections g ON g.subject=p.subject
    AND g.calendar_id=p.calendar_id AND g.sync_generation=p.generation
  WHERE p.subject=requester AND g.workspace_id=p_workspace AND g.calendar_id=p_pin AND g.revoking=0
  FOR UPDATE OF p FOR SHARE OF g;
  IF NOT FOUND THEN RETURN QUERY SELECT 'conflict'::text,NULL::uuid,NULL::text,NULL::text,NULL::text; RETURN; END IF;
  SELECT c.* INTO selected FROM google_all_day_candidates c
  JOIN google_calendar_connections g ON g.subject=c.subject AND g.workspace_id=c.workspace_id
      AND g.google_subject=c.google_subject AND g.calendar_id=c.calendar_id AND g.sync_generation=c.generation
  JOIN google_calendar_pull p ON p.subject=c.subject AND p.calendar_id=c.calendar_id
    AND p.generation=c.generation AND p.epoch=c.pull_epoch
  WHERE c.id=p_candidate AND c.revision=p_revision AND c.subject=requester
    AND c.workspace_id=p_workspace AND c.calendar_id=p_pin
    AND g.revoking=0 AND c.expires_at>clock_timestamp() AND c.observed_at<=clock_timestamp()
  FOR UPDATE OF c;
  IF NOT FOUND THEN RETURN QUERY SELECT 'conflict'::text,NULL::uuid,NULL::text,NULL::text,NULL::text; RETURN; END IF;
  IF selected.expires_at<=clock_timestamp() OR NOT EXISTS(SELECT 1 FROM google_all_day_actor(p_workspace,p_email)) THEN
    RETURN QUERY SELECT 'conflict'::text,NULL::uuid,NULL::text,NULL::text,NULL::text; RETURN;
  END IF;
  -- Existing timed copies are not silently duplicated or replaced as date-only.
  IF EXISTS(SELECT 1 FROM google_calendar_imports i WHERE i.workspace_id=p_workspace
       AND i.calendar_id=selected.calendar_id AND i.event_id=selected.event_id)
    OR EXISTS(SELECT 1 FROM agenda_google_sync s WHERE s.workspace_id=p_workspace
       AND s.calendar_id=selected.calendar_id AND s.remote_id=selected.event_id) THEN
    RETURN QUERY SELECT 'conflict'::text,NULL::uuid,NULL::text,NULL::text,NULL::text; RETURN;
  END IF;
  BEGIN
  INSERT INTO google_all_day_office_entries AS e
    (workspace_id,calendar_id,event_id,candidate_id,source_revision,title,starts_on,ends_before,imported_by,imported_mandate_id)
  VALUES (p_workspace,selected.calendar_id,selected.event_id,selected.id,selected.revision,selected.title,
    selected.starts_on,selected.ends_before,requester,reviewer)
  ON CONFLICT(workspace_id,calendar_id,event_id) DO NOTHING RETURNING e.* INTO stored;
  created:=FOUND;
  EXCEPTION WHEN check_violation THEN
    GET STACKED DIAGNOSTICS conflict_name=CONSTRAINT_NAME;
    IF conflict_name<>'ayn_google_calendar_shape_conflict' THEN RAISE; END IF;
    RETURN QUERY SELECT 'conflict'::text,NULL::uuid,NULL::text,NULL::text,NULL::text; RETURN;
  END;
  IF NOT created THEN
    SELECT e.* INTO stored FROM google_all_day_office_entries e
      WHERE e.workspace_id=p_workspace AND e.calendar_id=selected.calendar_id AND e.event_id=selected.event_id;
    IF NOT FOUND OR stored.candidate_id<>p_candidate OR stored.source_revision<>p_revision
      OR stored.imported_by<>requester OR stored.imported_mandate_id<>reviewer THEN
      RETURN QUERY SELECT 'conflict'::text,NULL::uuid,NULL::text,NULL::text,NULL::text; RETURN;
    END IF;
  END IF;
  RETURN QUERY SELECT CASE WHEN created THEN 'created' ELSE 'existing' END,stored.id,stored.title,
    to_char(stored.starts_on,'YYYY-MM-DD'),to_char(stored.ends_before,'YYYY-MM-DD');
END;
$$;

CREATE FUNCTION google_all_day_read_office(p_workspace text,p_email text,p_from date,p_to date)
RETURNS TABLE(id uuid,title text,"startDate" text,"endDateExclusive" text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,ayn_office,pg_temp AS $$
  SELECT e.id,e.title,to_char(e.starts_on,'YYYY-MM-DD'),to_char(e.ends_before,'YYYY-MM-DD')
  FROM google_all_day_actor(p_workspace,p_email) a
  JOIN google_all_day_office_entries e ON e.workspace_id=p_workspace
  WHERE p_to>p_from AND p_to-p_from<=31 AND e.ends_before>p_from AND e.starts_on<p_to
  ORDER BY e.starts_on,e.id LIMIT 51
$$;

REVOKE ALL ON FUNCTION google_all_day_actor(text,text),google_all_day_has_access(text,text),google_all_day_read_candidates(text,text,text),
  google_all_day_accept(text,text,text,uuid,uuid),google_all_day_read_office(text,text,date,date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION google_all_day_has_access(text,text),google_all_day_read_candidates(text,text,text),
  google_all_day_accept(text,text,text,uuid,uuid),google_all_day_read_office(text,text,date,date) TO ayn_calendar_day_rehearsal,ayn_staging_iam_agenda;
COMMIT;
