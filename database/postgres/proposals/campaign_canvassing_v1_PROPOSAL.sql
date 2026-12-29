-- PROPOSAL ONLY (CV-2). NOT numbered, NOT applied to any database, NOT picked up by any runner.
-- Canvassing work management: aggregate activity per area unit, append-only events.
-- Requires 0038 (campaign register). No person, address, contact, voter or support data.
-- Pending PO decisions: recording role matrix, four-eyes rule, dedicated NOLOGIN owner role (see design doc §6).
-- Rollback: database/postgres/proposals/campaign_canvassing_v1_ROLLBACK_PROPOSAL.sql
BEGIN;
SET LOCAL search_path=ayn_office,pg_catalog;

CREATE TABLE campaign_canvassing_events (
  workspace_id text NOT NULL,
  campaign_id uuid NOT NULL,
  area_code text NOT NULL CHECK (area_code ~ '^[0-9]{2}(\.[0-9]{2}){0,3}$'),
  unit_label text NOT NULL CHECK (unit_label=btrim(unit_label) AND length(unit_label) BETWEEN 1 AND 40),
  version integer NOT NULL CHECK (version>=1),
  request_id uuid NOT NULL,
  actor_mandate_id text NOT NULL REFERENCES mandates(id),
  actor_subject text NOT NULL REFERENCES identities(subject),
  from_status text NOT NULL CHECK (from_status IN ('belum','staf','siap_pimpinan','dikunjungi')),
  to_status text NOT NULL CHECK (to_status IN ('belum','staf','siap_pimpinan','dikunjungi')),
  households integer NOT NULL CHECK (households BETWEEN 0 AND 100000),
  note text CHECK (note IS NULL OR (note=btrim(note) AND length(note) BETWEEN 1 AND 120)),
  recorded_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  PRIMARY KEY(workspace_id,campaign_id,area_code,unit_label,version),
  UNIQUE(workspace_id,campaign_id,request_id),
  FOREIGN KEY(workspace_id,campaign_id) REFERENCES campaign_registers(workspace_id,id),
  CHECK (from_status<>to_status),
  CHECK ((to_status='belum')=(households=0)),
  CHECK (version>1 OR from_status='belum'),
  -- One step at a time; any backward step carries a note.
  CHECK (abs(array_position(ARRAY['belum','staf','siap_pimpinan','dikunjungi'],to_status)
           -array_position(ARRAY['belum','staf','siap_pimpinan','dikunjungi'],from_status))=1),
  CHECK (array_position(ARRAY['belum','staf','siap_pimpinan','dikunjungi'],to_status)
         >array_position(ARRAY['belum','staf','siap_pimpinan','dikunjungi'],from_status) OR note IS NOT NULL)
);

CREATE FUNCTION reject_campaign_canvassing_mutation() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN RAISE EXCEPTION 'campaign_canvassing_events is append-only' USING ERRCODE='42501'; END;
$$;
CREATE TRIGGER campaign_canvassing_no_update_delete BEFORE UPDATE OR DELETE ON campaign_canvassing_events
  FOR EACH ROW EXECUTE FUNCTION reject_campaign_canvassing_mutation();
CREATE TRIGGER campaign_canvassing_no_truncate BEFORE TRUNCATE ON campaign_canvassing_events
  FOR EACH STATEMENT EXECUTE FUNCTION reject_campaign_canvassing_mutation();

-- Current state per unit (latest event). actor_subject is not exposed.
CREATE VIEW campaign_canvassing_current WITH (security_invoker=true) AS
  SELECT DISTINCT ON (workspace_id,campaign_id,area_code,unit_label)
    workspace_id,campaign_id,area_code,unit_label,version,to_status AS status,households,recorded_at
  FROM campaign_canvassing_events
  ORDER BY workspace_id,campaign_id,area_code,unit_label,version DESC;

ALTER TABLE campaign_canvassing_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE campaign_canvassing_events FORCE ROW LEVEL SECURITY;
REVOKE ALL ON campaign_canvassing_events,campaign_canvassing_current FROM PUBLIC;
GRANT SELECT (workspace_id,campaign_id,area_code,unit_label,version,from_status,to_status,households,note,recorded_at)
  ON campaign_canvassing_events TO ayn_staging_iam_agenda;
GRANT SELECT ON campaign_canvassing_current TO ayn_staging_iam_agenda;
CREATE POLICY campaign_canvassing_read ON campaign_canvassing_events FOR SELECT TO ayn_staging_iam_agenda USING (
  EXISTS(SELECT 1 FROM campaign_registers c WHERE c.workspace_id=campaign_canvassing_events.workspace_id
    AND c.id=campaign_canvassing_events.campaign_id));
-- FORCE RLS also binds the table owner, which executes the SECURITY DEFINER function. The owner therefore gets
-- explicit INSERT and SELECT policies only; there is no UPDATE or DELETE policy for anyone, and triggers block them anyway.
-- (CURRENT_USER is the migration executor; a dedicated NOLOGIN owner is the V3-style follow-up decision.)
CREATE POLICY campaign_canvassing_owner_insert ON campaign_canvassing_events FOR INSERT TO CURRENT_USER WITH CHECK (true);
CREATE POLICY campaign_canvassing_owner_select ON campaign_canvassing_events FOR SELECT TO CURRENT_USER USING (true);
-- No application-role INSERT, UPDATE or DELETE. Writes only through the function below.

CREATE FUNCTION staging_change_canvassing(
  target_workspace text,target_campaign uuid,target_area text,target_unit text,target_request uuid,
  next_status text,target_households integer,target_note text,expected integer
) RETURNS TABLE(status text,version integer)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,ayn_office,pg_temp AS $$
DECLARE
  statuses constant text[]:=ARRAY['belum','staf','siap_pimpinan','dikunjungi'];
  event_scope text; actor campaign_canvassing_events.actor_mandate_id%TYPE; actor_role text; actor_sub text;
  latest campaign_canvassing_events%ROWTYPE; prior campaign_canvassing_events%ROWTYPE;
  cur_status text; cur_version integer; cur_households integer; new_households integer;
  note_clean text; unit_clean text; forward boolean;
BEGIN
  unit_clean:=btrim(target_unit); note_clean:=nullif(btrim(target_note),'');
  IF target_workspace IS NULL OR target_campaign IS NULL OR target_request IS NULL OR expected IS NULL OR expected<0
     OR target_area IS NULL OR target_area !~ '^[0-9]{2}(\.[0-9]{2}){0,3}$'
     OR unit_clean IS NULL OR length(unit_clean) NOT BETWEEN 1 AND 40
     OR next_status IS NULL OR NOT (next_status=ANY(statuses))
     OR (note_clean IS NOT NULL AND length(note_clean)>120)
     OR (target_households IS NOT NULL AND target_households NOT BETWEEN 0 AND 100000) THEN
    RETURN QUERY SELECT 'invalid_request'::text,NULL::integer; RETURN;
  END IF;
  -- Serialize per campaign through the register row.
  SELECT c.event_id INTO event_scope FROM campaign_registers c
   WHERE c.workspace_id=target_workspace AND c.id=target_campaign FOR UPDATE;
  IF NOT FOUND THEN RETURN QUERY SELECT 'not_found'::text,NULL::integer; RETURN; END IF;
  SELECT a.mandate_id,a.subject,a.role INTO actor,actor_sub,actor_role
    FROM staging_campaign_actor(target_workspace,event_scope) a;
  IF NOT FOUND THEN RETURN QUERY SELECT 'not_found'::text,NULL::integer; RETURN; END IF;

  SELECT * INTO prior FROM campaign_canvassing_events e
   WHERE e.workspace_id=target_workspace AND e.campaign_id=target_campaign AND e.request_id=target_request;
  IF FOUND THEN
    IF prior.area_code=target_area AND prior.unit_label=unit_clean AND prior.to_status=next_status
       AND prior.actor_mandate_id=actor AND prior.note IS NOT DISTINCT FROM note_clean
       AND (target_households IS NULL OR prior.households=target_households) THEN
      RETURN QUERY SELECT 'replayed'::text,prior.version; RETURN;
    END IF;
    RETURN QUERY SELECT 'conflict'::text,NULL::integer; RETURN;
  END IF;

  SELECT * INTO latest FROM campaign_canvassing_events e
   WHERE e.workspace_id=target_workspace AND e.campaign_id=target_campaign
     AND e.area_code=target_area AND e.unit_label=unit_clean ORDER BY e.version DESC LIMIT 1;
  IF FOUND THEN cur_status:=latest.to_status; cur_version:=latest.version; cur_households:=latest.households;
  ELSE cur_status:='belum'; cur_version:=0; cur_households:=0; END IF;
  IF expected<>cur_version THEN RETURN QUERY SELECT 'conflict'::text,cur_version; RETURN; END IF;

  IF abs(array_position(statuses,next_status)-array_position(statuses,cur_status))<>1 THEN
    RETURN QUERY SELECT 'invalid_request'::text,NULL::integer; RETURN;
  END IF;
  forward:=array_position(statuses,next_status)>array_position(statuses,cur_status);
  IF NOT forward AND note_clean IS NULL THEN RETURN QUERY SELECT 'invalid_request'::text,NULL::integer; RETURN; END IF;

  IF next_status='belum' THEN
    IF coalesce(target_households,0)<>0 THEN RETURN QUERY SELECT 'invalid_request'::text,NULL::integer; RETURN; END IF;
    new_households:=0;
  ELSIF cur_status='belum' THEN
    IF coalesce(target_households,0)<1 THEN RETURN QUERY SELECT 'invalid_request'::text,NULL::integer; RETURN; END IF;
    new_households:=target_households;
  ELSE
    new_households:=coalesce(target_households,cur_households);
    IF new_households<1 THEN RETURN QUERY SELECT 'invalid_request'::text,NULL::integer; RETURN; END IF;
  END IF;

  -- PO 2026-12-29: visit confirmation by a leader or accompanying staff (mapped to owner/assistant until per-person
  -- designation exists); leadership steps need a second person.
  IF next_status='dikunjungi' AND forward AND actor_role NOT IN ('owner','assistant') THEN
    RETURN QUERY SELECT 'forbidden'::text,NULL::integer; RETURN;
  END IF;
  IF forward AND next_status IN ('siap_pimpinan','dikunjungi') AND latest.actor_subject IS NOT NULL
     AND latest.actor_subject=actor_sub THEN
    RETURN QUERY SELECT 'forbidden'::text,NULL::integer; RETURN;
  END IF;

  INSERT INTO campaign_canvassing_events(workspace_id,campaign_id,area_code,unit_label,version,request_id,
    actor_mandate_id,actor_subject,from_status,to_status,households,note)
  VALUES(target_workspace,target_campaign,target_area,unit_clean,cur_version+1,target_request,
    actor,actor_sub,cur_status,next_status,new_households,note_clean);
  RETURN QUERY SELECT 'recorded'::text,cur_version+1;
END;
$$;
REVOKE ALL ON FUNCTION staging_change_canvassing(text,uuid,text,text,uuid,text,integer,text,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION staging_change_canvassing(text,uuid,text,text,uuid,text,integer,text,integer) TO ayn_staging_iam_agenda;
COMMIT;
