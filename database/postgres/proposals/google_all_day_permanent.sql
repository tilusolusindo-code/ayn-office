-- Disposable rehearsal only. Never add to automated staging/production migrations.
-- Candidates are written by the trusted fixture/operator, never by the HTTP role.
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
  requester text; reviewer text; created boolean;
BEGIN
  SELECT a.subject,a.mandate_id INTO requester,reviewer FROM google_all_day_actor(p_workspace,p_email) a;
  IF requester IS NULL THEN RETURN; END IF;
  SELECT c.* INTO selected FROM google_all_day_candidates c
  JOIN google_calendar_connections g ON g.subject=c.subject AND g.workspace_id=c.workspace_id
      AND g.google_subject=c.google_subject AND g.calendar_id=c.calendar_id AND g.sync_generation=c.generation
  WHERE c.id=p_candidate AND c.revision=p_revision AND c.subject=requester
    AND c.workspace_id=p_workspace AND c.calendar_id=p_pin
    AND g.revoking=0 AND c.expires_at>clock_timestamp() AND c.observed_at<=clock_timestamp()
  FOR UPDATE OF c FOR SHARE OF g;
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
  INSERT INTO google_all_day_office_entries AS e
    (workspace_id,calendar_id,event_id,candidate_id,source_revision,title,starts_on,ends_before,imported_by,imported_mandate_id)
  VALUES (p_workspace,selected.calendar_id,selected.event_id,selected.id,selected.revision,selected.title,
    selected.starts_on,selected.ends_before,requester,reviewer)
  ON CONFLICT(workspace_id,calendar_id,event_id) DO NOTHING RETURNING e.* INTO stored;
  created:=FOUND;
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
  google_all_day_accept(text,text,text,uuid,uuid),google_all_day_read_office(text,text,date,date) TO ayn_calendar_day_rehearsal;
COMMIT;
