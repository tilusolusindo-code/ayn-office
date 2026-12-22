BEGIN;
SET LOCAL search_path=ayn_office,pg_catalog;

-- A decision about an exact existing synthetic catalog value, never an
-- observation that a visit happened there. No source text, coordinates, backfill
-- or changes to the original Campaign/PORA records.
CREATE TABLE campaign_entry_catalog_bindings (
  workspace_id text NOT NULL,
  campaign_id uuid NOT NULL,
  entry_id uuid NOT NULL,
  request_id uuid NOT NULL,
  source_event_id text NOT NULL,
  source_version bigint NOT NULL CHECK(source_version>=1),
  catalog_id text NOT NULL CHECK(catalog_id IN ('arena-utara','balai-utara','taman-selatan')),
  plan_version integer NOT NULL CHECK(plan_version=1),
  actor_mandate_id text NOT NULL REFERENCES mandates(id),
  actor_subject text NOT NULL REFERENCES identities(subject),
  confirmed_at timestamptz NOT NULL,
  PRIMARY KEY(workspace_id,campaign_id,entry_id),
  UNIQUE(workspace_id,campaign_id,request_id),
  FOREIGN KEY(workspace_id,campaign_id,entry_id) REFERENCES campaign_register_plans(workspace_id,campaign_id,id),
  FOREIGN KEY(workspace_id,source_event_id) REFERENCES pora_events(workspace_id,id)
);

-- Every preview and attachment derives the exact native source from the
-- owner-provisioned campaign instead of trusting a caller's source key.
CREATE FUNCTION staging_campaign_entry_catalog_source(target_workspace text,target_campaign uuid,target_entry uuid)
RETURNS TABLE(event_id text,source_version bigint,catalog_id text,open_plan boolean)
LANGUAGE sql STABLE SET search_path=pg_catalog,ayn_office,pg_temp AS $$
  SELECT e.id,e.version,e.synthetic_location_id,
    EXISTS(
      SELECT 1 FROM ayn_office.campaign_register_audit a WHERE a.workspace_id=i.workspace_id
        AND a.campaign_id=i.campaign_id AND a.entry_id=i.id AND a.version=1 AND a.action='create'
    ) AND NOT EXISTS(
      SELECT 1 FROM ayn_office.campaign_register_audit a WHERE a.workspace_id=i.workspace_id
        AND a.campaign_id=i.campaign_id AND a.entry_id=i.id AND a.version=2
    )
  FROM ayn_office.campaign_registers c
  JOIN ayn_office.campaign_register_plans i ON i.workspace_id=c.workspace_id AND i.campaign_id=c.id
  JOIN ayn_office.pora_events e ON e.workspace_id=c.workspace_id AND e.id=c.event_id
  JOIN ayn_office.pora_programs p ON p.workspace_id=e.workspace_id AND p.id=e.program_id
  WHERE c.workspace_id=target_workspace AND c.id=target_campaign AND i.id=target_entry
    AND e.status IN ('planned','active','completed') AND p.status<>'cancelled'
    AND e.synthetic_location_id IN ('arena-utara','balai-utara','taman-selatan')
    AND EXISTS(SELECT 1 FROM ayn_office.staging_campaign_actor(c.workspace_id,c.event_id) a WHERE a.role='owner')
    AND ayn_office.staging_pora_event(c.workspace_id,e.id)
$$;
REVOKE ALL ON FUNCTION staging_campaign_entry_catalog_source(text,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION staging_campaign_entry_catalog_source(text,uuid,uuid) TO ayn_staging_iam_agenda;

ALTER TABLE campaign_entry_catalog_bindings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON campaign_entry_catalog_bindings FROM PUBLIC;
GRANT SELECT(workspace_id,campaign_id,entry_id,source_event_id,source_version,catalog_id,plan_version,confirmed_at)
  ON campaign_entry_catalog_bindings TO ayn_staging_iam_agenda;
CREATE POLICY campaign_entry_catalog_binding_read ON campaign_entry_catalog_bindings FOR SELECT TO ayn_staging_iam_agenda
  USING (EXISTS(SELECT 1 FROM staging_campaign_entry_catalog_source(workspace_id,campaign_id,entry_id)));

CREATE FUNCTION staging_confirm_campaign_entry_catalog(
  target_workspace text,target_campaign uuid,target_entry uuid,target_request uuid,
  expected_source text,expected_version bigint,expected_catalog text,confirmed boolean
) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,ayn_office,pg_temp AS $$
DECLARE source_row record; actual_event text; actor_id text; subject_id text; existing campaign_entry_catalog_bindings%ROWTYPE;
BEGIN
  IF target_campaign IS NULL OR target_entry IS NULL OR target_request IS NULL OR confirmed IS DISTINCT FROM true
    OR expected_source IS NULL OR expected_source='' OR expected_version IS NULL OR expected_version<1
    OR expected_catalog IS NULL OR expected_catalog NOT IN ('arena-utara','balai-utara','taman-selatan') THEN
    RETURN 'invalid_request';
  END IF;
  SELECT src.event_id INTO actual_event
    FROM ayn_office.staging_campaign_entry_catalog_source(target_workspace,target_campaign,target_entry) src;
  IF NOT FOUND OR actual_event<>expected_source THEN RETURN 'not_found'; END IF;

  -- Match the native plan-command locking order, then hold the exact event and
  -- parent against concurrent revision/closure until this decision commits.
  PERFORM 1 FROM ayn_office.campaign_registers c WHERE c.workspace_id=target_workspace AND c.id=target_campaign FOR UPDATE;
  PERFORM 1 FROM ayn_office.pora_events e JOIN ayn_office.pora_programs p ON p.workspace_id=e.workspace_id AND p.id=e.program_id
    WHERE e.workspace_id=target_workspace AND e.id=actual_event FOR SHARE OF e,p;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  SELECT * INTO source_row FROM ayn_office.staging_campaign_entry_catalog_source(target_workspace,target_campaign,target_entry);
  IF NOT FOUND OR source_row.event_id<>expected_source THEN RETURN 'not_found'; END IF;
  SELECT a.mandate_id,a.subject INTO actor_id,subject_id
    FROM ayn_office.staging_campaign_actor(target_workspace,source_row.event_id) a WHERE a.role='owner';
  IF NOT FOUND THEN RETURN 'not_found'; END IF;

  SELECT * INTO existing FROM ayn_office.campaign_entry_catalog_bindings b
    WHERE b.workspace_id=target_workspace AND b.campaign_id=target_campaign AND b.request_id=target_request;
  IF FOUND THEN
    IF existing.entry_id=target_entry AND existing.actor_mandate_id=actor_id AND existing.actor_subject=subject_id
      AND existing.source_event_id=expected_source AND existing.source_version=expected_version
      AND existing.catalog_id=expected_catalog THEN RETURN 'replayed'; END IF;
    RETURN 'conflict';
  END IF;
  IF NOT source_row.open_plan OR source_row.source_version<>expected_version OR source_row.catalog_id<>expected_catalog THEN
    RETURN 'conflict';
  END IF;

  INSERT INTO ayn_office.campaign_entry_catalog_bindings(
    workspace_id,campaign_id,entry_id,request_id,source_event_id,source_version,catalog_id,plan_version,
    actor_mandate_id,actor_subject,confirmed_at
  ) VALUES(target_workspace,target_campaign,target_entry,target_request,source_row.event_id,source_row.source_version,
    source_row.catalog_id,1,actor_id,subject_id,clock_timestamp()) ON CONFLICT DO NOTHING;
  IF FOUND THEN RETURN 'recorded'; END IF;
  RETURN 'conflict';
END;
$$;
REVOKE ALL ON FUNCTION staging_confirm_campaign_entry_catalog(text,uuid,uuid,uuid,text,bigint,text,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION staging_confirm_campaign_entry_catalog(text,uuid,uuid,uuid,text,bigint,text,boolean)
  TO ayn_staging_iam_agenda;
COMMIT;
