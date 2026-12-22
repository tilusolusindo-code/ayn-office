BEGIN;
SET LOCAL search_path=ayn_office,pg_catalog;

-- Native immutable pointers. No automatic linking, no source-text copies,
-- no historical data backfill and no new access to Agenda or Team.
CREATE TABLE campaign_register_source_links (
  workspace_id text NOT NULL,
  campaign_id uuid NOT NULL,
  entry_id uuid NOT NULL,
  source_kind text NOT NULL CHECK (source_kind IN ('agenda','task')),
  agenda_id text,
  task_id text,
  request_id uuid NOT NULL,
  actor_mandate_id text NOT NULL REFERENCES mandates(id),
  actor_subject text NOT NULL REFERENCES identities(subject),
  recorded_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  PRIMARY KEY(workspace_id,campaign_id,entry_id,source_kind),
  UNIQUE(workspace_id,campaign_id,request_id),
  FOREIGN KEY(workspace_id,campaign_id,entry_id) REFERENCES campaign_register_plans(workspace_id,campaign_id,id),
  FOREIGN KEY(workspace_id,agenda_id) REFERENCES agenda_entries(workspace_id,id),
  FOREIGN KEY(task_id) REFERENCES team_tasks(id),
  CHECK ((source_kind='agenda' AND agenda_id IS NOT NULL AND task_id IS NULL) OR
         (source_kind='task' AND task_id IS NOT NULL AND agenda_id IS NULL))
);

CREATE FUNCTION staging_campaign_source_visible(
  target_workspace text,target_event text,target_kind text,target_source text
) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog,ayn_office,pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM ayn_office.staging_campaign_actor(target_workspace,target_event) a
    JOIN ayn_office.mandates selected ON selected.id=a.mandate_id
    WHERE
      (target_kind='agenda' AND a.role IN ('owner','assistant') AND EXISTS(
        SELECT 1 FROM ayn_office.agenda_entries g WHERE g.workspace_id=target_workspace
          AND g.id=target_source AND g.visibility='office'
      )) OR (target_kind='task' AND EXISTS(
        SELECT 1 FROM ayn_office.team_tasks t JOIN ayn_office.mandates assignee ON assignee.id=t.assignee_mandate_id
        WHERE t.id=target_source AND assignee.workspace_id=target_workspace
          AND (assignee.event_id IS NULL OR assignee.event_id=target_event)
          AND (assignee.id=a.mandate_id OR (
            assignee.parent_id=a.mandate_id
            AND (selected.event_id IS NULL OR selected.event_id=assignee.event_id)
            AND (selected.division_id IS NULL OR selected.division_id=assignee.division_id)
            AND EXISTS(SELECT 1 FROM ayn_office.access_delegation_rules r
              WHERE r.parent_role=a.role AND r.child_role=assignee.role)
          ))
      ))
  )
$$;
REVOKE ALL ON FUNCTION staging_campaign_source_visible(text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION staging_campaign_source_visible(text,text,text,text) TO ayn_staging_iam_agenda;

ALTER TABLE campaign_register_source_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON campaign_register_source_links FROM PUBLIC;
GRANT SELECT (workspace_id,campaign_id,entry_id,source_kind,agenda_id,task_id,recorded_at)
  ON campaign_register_source_links TO ayn_staging_iam_agenda;
CREATE POLICY campaign_source_link_read ON campaign_register_source_links FOR SELECT TO ayn_staging_iam_agenda USING (
  EXISTS(
    SELECT 1 FROM campaign_registers c
    WHERE c.workspace_id=campaign_register_source_links.workspace_id AND c.id=campaign_register_source_links.campaign_id
      AND staging_campaign_source_visible(c.workspace_id,c.event_id,campaign_register_source_links.source_kind,
        coalesce(campaign_register_source_links.agenda_id,campaign_register_source_links.task_id))
  )
);

-- Privileged only to append the single association. No replacement, deletion,
-- data copy or grant. Writer must be workspace owner and a source reader.
CREATE FUNCTION staging_attach_campaign_source(
  target_workspace text,target_campaign uuid,target_entry uuid,target_request uuid,target_kind text,target_source uuid
) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,ayn_office,pg_temp AS $$
DECLARE
  event_scope text; actor_id text; subject_id text; prior campaign_register_source_links%ROWTYPE;
  source_text text;
BEGIN
  IF target_campaign IS NULL OR target_entry IS NULL OR target_request IS NULL OR target_source IS NULL
      OR target_kind IS NULL OR target_kind NOT IN ('agenda','task') THEN
    RETURN 'invalid_request';
  END IF;
  source_text=target_source::text;
  SELECT c.event_id INTO event_scope FROM ayn_office.campaign_registers c
  JOIN ayn_office.campaign_register_plans p ON p.workspace_id=c.workspace_id AND p.campaign_id=c.id
  WHERE c.workspace_id=target_workspace AND c.id=target_campaign AND p.id=target_entry
    AND EXISTS(SELECT 1 FROM ayn_office.staging_campaign_actor(c.workspace_id,c.event_id) a WHERE a.role='owner');
  IF NOT FOUND THEN RETURN 'not_found'; END IF;

  -- The same campaign lock used by the native plan commands also serializes
  -- link request IDs; rights are checked again after any lock wait.
  PERFORM 1 FROM ayn_office.campaign_registers c WHERE c.workspace_id=target_workspace AND c.id=target_campaign FOR UPDATE;
  SELECT mandate_id,subject INTO actor_id,subject_id
  FROM ayn_office.staging_campaign_actor(target_workspace,event_scope) WHERE role='owner';
  IF NOT FOUND OR NOT ayn_office.staging_campaign_source_visible(target_workspace,event_scope,target_kind,source_text) THEN
    RETURN 'not_found';
  END IF;

  -- Freeze the authorized source row briefly, then check the live linkage
  -- predicates again. Never lock an out-of-scope source.
  IF target_kind='agenda' THEN
    PERFORM 1 FROM ayn_office.agenda_entries g
    WHERE g.workspace_id=target_workspace AND g.id=source_text FOR SHARE;
  ELSE
    PERFORM 1 FROM ayn_office.team_tasks t JOIN ayn_office.mandates m ON m.id=t.assignee_mandate_id
    WHERE t.id=source_text AND m.workspace_id=target_workspace FOR SHARE OF t;
  END IF;
  IF NOT FOUND OR NOT ayn_office.staging_campaign_source_visible(target_workspace,event_scope,target_kind,source_text) THEN
    RETURN 'not_found';
  END IF;

  SELECT * INTO prior FROM ayn_office.campaign_register_source_links l
  WHERE l.workspace_id=target_workspace AND l.campaign_id=target_campaign AND l.request_id=target_request;
  IF FOUND THEN
    IF prior.entry_id=target_entry AND prior.actor_mandate_id=actor_id AND prior.actor_subject=subject_id
      AND prior.source_kind=target_kind AND coalesce(prior.agenda_id,prior.task_id)=source_text THEN RETURN 'replayed'; END IF;
    RETURN 'conflict';
  END IF;
  INSERT INTO ayn_office.campaign_register_source_links(
    workspace_id,campaign_id,entry_id,source_kind,agenda_id,task_id,request_id,actor_mandate_id,actor_subject
  ) VALUES(target_workspace,target_campaign,target_entry,target_kind,
    CASE WHEN target_kind='agenda' THEN source_text END,CASE WHEN target_kind='task' THEN source_text END,
    target_request,actor_id,subject_id) ON CONFLICT DO NOTHING;
  IF FOUND THEN RETURN 'recorded'; END IF;
  RETURN 'conflict';
END;
$$;
REVOKE ALL ON FUNCTION staging_attach_campaign_source(text,uuid,uuid,uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION staging_attach_campaign_source(text,uuid,uuid,uuid,text,uuid) TO ayn_staging_iam_agenda;
COMMIT;
