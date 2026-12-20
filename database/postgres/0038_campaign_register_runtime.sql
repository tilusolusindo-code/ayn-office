BEGIN;
SET LOCAL search_path=ayn_office,pg_catalog;

-- Operational source only. No fixture rows, scheduling, Worker mount or live migration.
CREATE TABLE campaign_registers (
  workspace_id text NOT NULL REFERENCES workspaces(id),
  id uuid NOT NULL,
  event_id text NOT NULL,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 160),
  created_by_mandate_id text NOT NULL REFERENCES mandates(id),
  created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  PRIMARY KEY(workspace_id,id),
  FOREIGN KEY(workspace_id,event_id) REFERENCES access_events(workspace_id,id)
);
CREATE TABLE campaign_register_plans (
  workspace_id text NOT NULL,
  campaign_id uuid NOT NULL,
  id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('activity','visit')),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 160),
  starts_ms bigint NOT NULL CHECK (starts_ms BETWEEN 946684800000 AND 4102444800000),
  ends_ms bigint NOT NULL CHECK (ends_ms>starts_ms AND ends_ms<=4102444800000),
  PRIMARY KEY(workspace_id,campaign_id,id),
  FOREIGN KEY(workspace_id,campaign_id) REFERENCES campaign_registers(workspace_id,id)
);
CREATE INDEX campaign_registry_period ON campaign_register_plans(workspace_id,campaign_id,starts_ms,id);
CREATE TABLE campaign_register_audit (
  workspace_id text NOT NULL,
  campaign_id uuid NOT NULL,
  entry_id uuid NOT NULL,
  request_id uuid NOT NULL,
  actor_mandate_id text NOT NULL REFERENCES mandates(id),
  actor_subject text NOT NULL REFERENCES identities(subject),
  version integer NOT NULL CHECK (version BETWEEN 1 AND 2),
  action text NOT NULL CHECK (action IN ('create','cancel','complete')),
  payload jsonb NOT NULL,
  occurred_at_ms bigint,
  evidence_code text CHECK (evidence_code IN ('activity_confirmed','minutes_verified')),
  recorded_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  PRIMARY KEY(workspace_id,campaign_id,entry_id,version),
  UNIQUE(workspace_id,campaign_id,request_id),
  FOREIGN KEY(workspace_id,campaign_id,entry_id)
    REFERENCES campaign_register_plans(workspace_id,campaign_id,id),
  CHECK ((version=1 AND action='create') OR (version=2 AND action IN ('cancel','complete'))),
  CHECK ((action='complete')=(occurred_at_ms IS NOT NULL)),
  CHECK (evidence_code IS NULL OR action='complete')
);

CREATE FUNCTION staging_campaign_actor(target_workspace text,target_event text)
RETURNS TABLE(mandate_id text,subject text,role text)
LANGUAGE sql STABLE SET search_path=pg_catalog,ayn_office,pg_temp AS $$
  SELECT a.id,a.subject,a.role FROM ayn_office.sessions s
  JOIN ayn_office.active_mandates a ON a.subject=s.subject
  WHERE s.subject=nullif(current_setting('ayn.subject',true),'')
    AND current_setting('ayn.session_token',true) ~ '^[0-9a-f]{64}$'
    AND s.id_hash=encode(sha256(convert_to(current_setting('ayn.session_token',true),'UTF8')),'hex')
    AND s.revoked_at IS NULL AND s.expires_at>ayn_office.epoch_seconds()
    AND a.id=nullif(current_setting('ayn.mandate',true),'')
    AND a.workspace_id=target_workspace AND a.division_id IS NULL
    AND ((a.event_id IS NULL AND a.role IN ('owner','assistant'))
      OR (a.role='event_lead' AND a.event_id=target_event))
$$;

ALTER TABLE campaign_registers ENABLE ROW LEVEL SECURITY;
ALTER TABLE campaign_register_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE campaign_register_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON campaign_registers,campaign_register_plans,campaign_register_audit FROM PUBLIC;
REVOKE ALL ON FUNCTION staging_campaign_actor(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION staging_campaign_actor(text,text) TO ayn_staging_iam_agenda;
GRANT SELECT (workspace_id,id,event_id,name) ON campaign_registers TO ayn_staging_iam_agenda;
GRANT SELECT ON campaign_register_plans TO ayn_staging_iam_agenda;
GRANT SELECT (workspace_id,campaign_id,entry_id,version,action,occurred_at_ms,evidence_code,recorded_at)
  ON campaign_register_audit TO ayn_staging_iam_agenda;
CREATE POLICY campaign_register_read ON campaign_registers FOR SELECT TO ayn_staging_iam_agenda
  USING (EXISTS(SELECT 1 FROM staging_campaign_actor(workspace_id,event_id)));
CREATE POLICY campaign_plan_read ON campaign_register_plans FOR SELECT TO ayn_staging_iam_agenda USING (
  EXISTS(SELECT 1 FROM campaign_registers c WHERE c.workspace_id=campaign_register_plans.workspace_id
    AND c.id=campaign_register_plans.campaign_id));
CREATE POLICY campaign_audit_read ON campaign_register_audit FOR SELECT TO ayn_staging_iam_agenda USING (
  EXISTS(SELECT 1 FROM campaign_registers c WHERE c.workspace_id=campaign_register_audit.workspace_id
    AND c.id=campaign_register_audit.campaign_id));

-- No application-role INSERT, UPDATE or DELETE on these tables. Scope and input
-- are rechecked even if a caller bypasses the TypeScript repository.
CREATE FUNCTION staging_create_campaign(target_workspace text,target_campaign uuid,target_event text,target_name text)
RETURNS text LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,ayn_office,pg_temp AS $$
DECLARE actor_id text; existing campaign_registers%ROWTYPE;
BEGIN
  IF target_campaign IS NULL OR target_name IS NULL OR length(btrim(target_name)) NOT BETWEEN 1 AND 160 THEN
    RETURN 'invalid_request';
  END IF;
  SELECT mandate_id INTO actor_id FROM staging_campaign_actor(target_workspace,target_event) WHERE role='owner';
  IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM access_events WHERE workspace_id=target_workspace AND id=target_event) THEN
    RETURN 'not_found';
  END IF;
  INSERT INTO campaign_registers(workspace_id,id,event_id,name,created_by_mandate_id)
  VALUES(target_workspace,target_campaign,target_event,btrim(target_name),actor_id) ON CONFLICT DO NOTHING;
  IF FOUND THEN RETURN 'recorded'; END IF;
  SELECT * INTO existing FROM campaign_registers c WHERE c.workspace_id=target_workspace AND c.id=target_campaign;
  IF existing.event_id=target_event AND existing.name=btrim(target_name) AND existing.created_by_mandate_id=actor_id THEN
    RETURN 'replayed';
  END IF;
  RETURN 'conflict';
END;
$$;

CREATE FUNCTION staging_change_campaign_plan(
  target_workspace text,target_campaign uuid,target_entry uuid,target_request uuid,
  command text,expected integer,plan_kind text,plan_title text,starts bigint,ends bigint,occurred bigint,proof text
) RETURNS TABLE(status text,version integer)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,ayn_office,pg_temp AS $$
DECLARE
  event_scope text; actor_id text; subject_id text; prior campaign_register_audit%ROWTYPE;
  old_version integer; next_version integer; submitted jsonb;
BEGIN
  IF target_campaign IS NULL OR target_entry IS NULL OR target_request IS NULL OR
      command IS NULL OR command NOT IN ('create','cancel','complete') OR expected IS NULL OR
      (command='create' AND (
        expected<>0 OR plan_kind IS NULL OR plan_kind NOT IN ('activity','visit') OR plan_title IS NULL OR
        length(btrim(plan_title)) NOT BETWEEN 1 AND 160 OR starts IS NULL OR ends IS NULL OR
        starts<946684800000 OR ends>4102444800000 OR ends<=starts OR occurred IS NOT NULL OR proof IS NOT NULL
      )) OR (command<>'create' AND (
        expected<>1 OR plan_kind IS NOT NULL OR plan_title IS NOT NULL OR starts IS NOT NULL OR ends IS NOT NULL
      )) OR (command='cancel' AND (occurred IS NOT NULL OR proof IS NOT NULL)) OR
      (command='complete' AND (
        occurred IS NULL OR occurred<946684800000 OR
        occurred>floor(extract(epoch from clock_timestamp())*1000) OR
        (proof IS NOT NULL AND proof NOT IN ('activity_confirmed','minutes_verified'))
      )) THEN
    RETURN QUERY SELECT 'invalid_request'::text,NULL::integer; RETURN;
  END IF;
  SELECT c.event_id INTO event_scope FROM campaign_registers c
  WHERE c.workspace_id=target_workspace AND c.id=target_campaign
    AND EXISTS(SELECT 1 FROM staging_campaign_actor(c.workspace_id,c.event_id));
  IF NOT FOUND THEN RETURN QUERY SELECT 'not_found'::text,NULL::integer; RETURN; END IF;

  -- Serialize command keys and state transitions within a campaign. Recheck
  -- mandate after acquiring the lock and before exposing any idempotency row.
  PERFORM 1 FROM campaign_registers c WHERE c.workspace_id=target_workspace AND c.id=target_campaign FOR UPDATE;
  SELECT mandate_id,subject INTO actor_id,subject_id FROM staging_campaign_actor(target_workspace,event_scope);
  IF NOT FOUND THEN RETURN QUERY SELECT 'not_found'::text,NULL::integer; RETURN; END IF;
  submitted=jsonb_build_object('command',command,'expected',expected,'kind',plan_kind,'title',btrim(plan_title),
    'starts',starts,'ends',ends,'occurred',occurred,'proof',proof);

  SELECT * INTO prior FROM campaign_register_audit a
  WHERE a.workspace_id=target_workspace AND a.campaign_id=target_campaign AND a.request_id=target_request;
  IF FOUND THEN
    IF prior.entry_id=target_entry AND prior.actor_mandate_id=actor_id AND prior.actor_subject=subject_id AND prior.payload=submitted THEN
      RETURN QUERY SELECT 'replayed'::text,prior.version;
    ELSE
      RETURN QUERY SELECT 'conflict'::text,NULL::integer;
    END IF;
    RETURN;
  END IF;

  IF command='create' THEN
    INSERT INTO campaign_register_plans(workspace_id,campaign_id,id,kind,title,starts_ms,ends_ms)
    VALUES (target_workspace,target_campaign,target_entry,plan_kind,btrim(plan_title),starts,ends) ON CONFLICT DO NOTHING;
    IF NOT FOUND THEN RETURN QUERY SELECT 'conflict'::text,NULL::integer; RETURN; END IF;
    next_version=1;
  ELSE
    SELECT max(a.version) INTO old_version FROM campaign_register_audit a
      WHERE a.workspace_id=target_workspace AND a.campaign_id=target_campaign AND a.entry_id=target_entry;
    IF old_version IS NULL THEN
      RETURN QUERY SELECT 'not_found'::text,NULL::integer; RETURN;
    ELSIF old_version<>expected THEN
      RETURN QUERY SELECT 'conflict'::text,NULL::integer; RETURN;
    END IF;
    next_version=old_version+1;
  END IF;
  INSERT INTO campaign_register_audit(workspace_id,campaign_id,entry_id,request_id,actor_mandate_id,actor_subject,version,
    action,payload,occurred_at_ms,evidence_code)
  VALUES (target_workspace,target_campaign,target_entry,target_request,actor_id,subject_id,next_version,
    command,submitted,occurred,proof);
  RETURN QUERY SELECT 'recorded'::text,next_version;
END;
$$;

REVOKE ALL ON FUNCTION staging_create_campaign(text,uuid,text,text),
  staging_change_campaign_plan(text,uuid,uuid,uuid,text,integer,text,text,bigint,bigint,bigint,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION staging_create_campaign(text,uuid,text,text),
  staging_change_campaign_plan(text,uuid,uuid,uuid,text,integer,text,text,bigint,bigint,bigint,text) TO ayn_staging_iam_agenda;
COMMIT;
