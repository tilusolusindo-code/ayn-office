BEGIN;
SET LOCAL search_path=ayn_office,pg_catalog;

-- An edit is an explicit supersession, not an UPDATE of the original plan.
-- The existing 0038 register keeps both immutable plans and their lifecycle.
CREATE TABLE campaign_register_supersessions (
  workspace_id text NOT NULL,
  campaign_id uuid NOT NULL,
  original_entry_id uuid NOT NULL,
  successor_entry_id uuid NOT NULL,
  request_id uuid NOT NULL,
  actor_mandate_id text NOT NULL REFERENCES mandates(id),
  actor_subject text NOT NULL REFERENCES identities(subject),
  reason_code text NOT NULL CHECK (reason_code IN ('schedule_changed','scope_changed','correction')),
  payload jsonb NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  PRIMARY KEY(workspace_id,campaign_id,original_entry_id),
  UNIQUE(workspace_id,campaign_id,successor_entry_id),
  UNIQUE(workspace_id,campaign_id,request_id),
  FOREIGN KEY(workspace_id,campaign_id,original_entry_id) REFERENCES campaign_register_plans(workspace_id,campaign_id,id),
  FOREIGN KEY(workspace_id,campaign_id,successor_entry_id) REFERENCES campaign_register_plans(workspace_id,campaign_id,id),
  CHECK(original_entry_id<>successor_entry_id)
);
ALTER TABLE campaign_register_supersessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON campaign_register_supersessions FROM PUBLIC;
GRANT SELECT (workspace_id,campaign_id,original_entry_id,successor_entry_id,reason_code,recorded_at)
  ON campaign_register_supersessions TO ayn_staging_iam_agenda;
CREATE POLICY campaign_supersession_read ON campaign_register_supersessions FOR SELECT TO ayn_staging_iam_agenda USING (
  EXISTS(SELECT 1 FROM campaign_registers c
    WHERE c.workspace_id=campaign_register_supersessions.workspace_id AND c.id=campaign_register_supersessions.campaign_id)
);

CREATE FUNCTION staging_supersede_campaign_plan(
  target_workspace text,target_campaign uuid,original_id uuid,successor_id uuid,target_request uuid,
  expected integer,reason text,revised_kind text,revised_title text,revised_starts bigint,revised_ends bigint
) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,ayn_office,pg_temp AS $$
DECLARE
  event_scope text; actor_id text; subject_id text; existing campaign_register_supersessions%ROWTYPE;
  submitted jsonb; old_version integer; step_status text;
BEGIN
  IF target_campaign IS NULL OR original_id IS NULL OR successor_id IS NULL OR original_id=successor_id OR target_request IS NULL
    OR expected IS DISTINCT FROM 1 OR reason IS NULL OR reason NOT IN ('schedule_changed','scope_changed','correction')
    OR revised_kind IS NULL OR revised_kind NOT IN ('activity','visit') OR revised_title IS NULL
    OR length(btrim(revised_title)) NOT BETWEEN 1 AND 160 OR revised_starts IS NULL OR revised_ends IS NULL
    OR revised_starts<946684800000 OR revised_ends>4102444800000 OR revised_ends<=revised_starts THEN
    RETURN 'invalid_request';
  END IF;
  SELECT c.event_id INTO event_scope FROM ayn_office.campaign_registers c
  WHERE c.workspace_id=target_workspace AND c.id=target_campaign
    AND EXISTS(SELECT 1 FROM ayn_office.staging_campaign_actor(c.workspace_id,c.event_id));
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  PERFORM 1 FROM ayn_office.campaign_registers c WHERE c.workspace_id=target_workspace AND c.id=target_campaign FOR UPDATE;
  SELECT a.mandate_id,a.subject INTO actor_id,subject_id FROM ayn_office.staging_campaign_actor(target_workspace,event_scope) a;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;

  submitted=jsonb_build_object('expected',expected,'reason',reason,'kind',revised_kind,'title',btrim(revised_title),
    'starts',revised_starts,'ends',revised_ends);
  SELECT * INTO existing FROM ayn_office.campaign_register_supersessions r
  WHERE r.workspace_id=target_workspace AND r.campaign_id=target_campaign AND r.request_id=target_request;
  IF FOUND THEN
    IF existing.original_entry_id=original_id AND existing.successor_entry_id=successor_id
      AND existing.actor_mandate_id=actor_id AND existing.actor_subject=subject_id AND existing.payload=submitted THEN
      RETURN 'replayed';
    END IF;
    RETURN 'conflict';
  END IF;

  SELECT max(a.version) INTO old_version FROM ayn_office.campaign_register_audit a
  WHERE a.workspace_id=target_workspace AND a.campaign_id=target_campaign AND a.entry_id=original_id;
  IF old_version IS NULL THEN RETURN 'not_found'; END IF;
  IF old_version<>expected OR EXISTS(
    SELECT 1 FROM ayn_office.campaign_register_plans p
      WHERE p.workspace_id=target_workspace AND p.campaign_id=target_campaign AND p.id=successor_id
  ) OR EXISTS(
    SELECT 1 FROM ayn_office.campaign_register_audit a
      WHERE a.workspace_id=target_workspace AND a.campaign_id=target_campaign AND a.request_id=target_request
  ) THEN RETURN 'conflict'; END IF;

  -- Identical native locks, status rules and permission checks; both commands
  -- and the linkage below are one unit. A late failure rolls the old plan
  -- cancellation back with the successor creation (no partial version).
  BEGIN
    SELECT x.status INTO step_status FROM ayn_office.staging_change_campaign_plan(
      target_workspace,target_campaign,original_id,target_request,'cancel',expected,NULL,NULL,NULL,NULL,NULL,NULL) x;
    IF step_status IS DISTINCT FROM 'recorded' THEN RAISE SQLSTATE 'P0409' USING MESSAGE='Campaign supersession cancelled'; END IF;
    SELECT x.status INTO step_status FROM ayn_office.staging_change_campaign_plan(
      target_workspace,target_campaign,successor_id,gen_random_uuid(),'create',0,revised_kind,revised_title,
      revised_starts,revised_ends,NULL,NULL) x;
    IF step_status IS DISTINCT FROM 'recorded' THEN RAISE SQLSTATE 'P0409' USING MESSAGE='Campaign supersession cancelled'; END IF;
    INSERT INTO ayn_office.campaign_register_supersessions(
      workspace_id,campaign_id,original_entry_id,successor_entry_id,request_id,actor_mandate_id,actor_subject,reason_code,payload
    ) VALUES(target_workspace,target_campaign,original_id,successor_id,target_request,actor_id,subject_id,reason,submitted);
  EXCEPTION WHEN SQLSTATE 'P0409' THEN RETURN 'conflict';
  END;
  RETURN 'recorded';
END;
$$;
REVOKE ALL ON FUNCTION staging_supersede_campaign_plan(text,uuid,uuid,uuid,uuid,integer,text,text,text,bigint,bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION staging_supersede_campaign_plan(text,uuid,uuid,uuid,uuid,integer,text,text,text,bigint,bigint)
  TO ayn_staging_iam_agenda;
COMMIT;
