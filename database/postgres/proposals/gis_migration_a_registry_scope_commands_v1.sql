-- PROPOSAL ONLY — GIS Registry V3 scope command layer.
-- Depends on gis_registry_v3_schema.sql and gis_registry_v3_commands.sql.
-- NOT a numbered migration; do not execute before PostgreSQL 17.12 acceptance.
-- Feature allowlists are intentionally rejected until a validated feature inventory exists.
BEGIN;
SET LOCAL search_path=ayn_office,pg_catalog;

CREATE FUNCTION gis_grant_dataset_scope(
  p_workspace_id text,
  p_event_id uuid,
  p_request_id uuid,
  p_target_mandate_id text,
  p_dataset_id uuid,
  p_version_id uuid,
  p_reason_code text
) RETURNS TABLE(result text,event_id uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=pg_catalog,ayn_office,pg_temp
AS $$
DECLARE actor record; prior ayn_office.gis_mandate_dataset_scope_events%ROWTYPE;
  new_event uuid:=p_event_id;
BEGIN
  IF p_event_id IS NULL OR p_request_id IS NULL OR p_target_mandate_id IS NULL
     OR p_dataset_id IS NULL OR p_version_id IS NULL
     OR p_reason_code IS NULL OR length(btrim(p_reason_code)) NOT BETWEEN 1 AND 80 THEN
    RAISE EXCEPTION 'Invalid GIS scope grant' USING ERRCODE='22023';
  END IF;

  -- Authenticate the actor without requiring the target to remain active for replay.
  SELECT * INTO actor FROM ayn_office.gis_require_registry_actor(p_workspace_id);
  PERFORM ayn_office.gis_lock_command_request(p_workspace_id,p_request_id);
  SELECT * INTO prior FROM ayn_office.gis_mandate_dataset_scope_events e
  WHERE e.workspace_id=p_workspace_id AND e.request_id=p_request_id;
  IF FOUND THEN
    IF prior.action='granted' AND prior.event_id=p_event_id AND prior.target_mandate_id=p_target_mandate_id
       AND prior.dataset_id=p_dataset_id AND prior.version_id=p_version_id
       AND prior.scope_kind='all_features' AND cardinality(prior.feature_codes)=0
       AND prior.actor_mandate_id=actor.mandate_id AND prior.actor_subject=actor.actor_subject
       AND prior.reason_code=btrim(p_reason_code) THEN
      RETURN QUERY SELECT 'replayed'::text,prior.event_id;
      RETURN;
    END IF;
    RAISE EXCEPTION 'Request ID already used with different payload' USING ERRCODE='23505';
  END IF;

  -- New grants require an active target; lock actor + target in deterministic order.
  SELECT * INTO actor FROM ayn_office.gis_require_registry_actor_pair(p_workspace_id,p_target_mandate_id);
  -- gis_require_registry_actor_pair() has already locked and validated the
  -- exact target plus its complete delegation ancestry under the dedicated
  -- target-lookup RLS policy. Do not re-query active_mandates here: its
  -- subject-scoped RLS intentionally hides a valid cross-subject target.

  PERFORM 1 FROM ayn_office.gis_datasets d
  WHERE d.workspace_id=p_workspace_id AND d.dataset_id=p_dataset_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Dataset not found' USING ERRCODE='P0002'; END IF;

  PERFORM 1 FROM ayn_office.gis_dataset_versions v
  WHERE v.workspace_id=p_workspace_id AND v.dataset_id=p_dataset_id AND v.version_id=p_version_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Dataset version not found' USING ERRCODE='P0002'; END IF;

  IF EXISTS (SELECT 1 FROM ayn_office.gis_dataset_decisions d
    WHERE d.workspace_id=p_workspace_id AND d.dataset_id=p_dataset_id AND d.action='archived')
    OR NOT EXISTS (SELECT 1 FROM ayn_office.gis_dataset_decisions d
      WHERE d.workspace_id=p_workspace_id AND d.dataset_id=p_dataset_id
        AND d.version_id=p_version_id AND d.action='approved_for_uat' AND d.decision_no=2) THEN
    RAISE EXCEPTION 'Dataset version is not eligible for scope grant' USING ERRCODE='55000';
  END IF;

  INSERT INTO ayn_office.gis_mandate_dataset_scope_events(
    workspace_id,event_id,request_id,action,target_mandate_id,dataset_id,version_id,
    grant_event_id,scope_kind,feature_codes,actor_mandate_id,actor_subject,reason_code
  ) VALUES (
    p_workspace_id,new_event,p_request_id,'granted',p_target_mandate_id,p_dataset_id,p_version_id,
    NULL,'all_features','{}',actor.mandate_id,actor.actor_subject,btrim(p_reason_code)
  );
  RETURN QUERY SELECT 'granted'::text,new_event;
END;
$$;

CREATE FUNCTION gis_revoke_dataset_scope(
  p_workspace_id text,
  p_event_id uuid,
  p_request_id uuid,
  p_grant_event_id uuid,
  p_reason_code text
) RETURNS TABLE(result text,event_id uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=pg_catalog,ayn_office,pg_temp
AS $$
DECLARE actor record; grant_row ayn_office.gis_mandate_dataset_scope_events%ROWTYPE;
  prior ayn_office.gis_mandate_dataset_scope_events%ROWTYPE; new_event uuid:=p_event_id;
BEGIN
  IF p_event_id IS NULL OR p_request_id IS NULL OR p_grant_event_id IS NULL
     OR p_reason_code IS NULL OR length(btrim(p_reason_code)) NOT BETWEEN 1 AND 80 THEN
    RAISE EXCEPTION 'Invalid GIS scope revoke' USING ERRCODE='22023';
  END IF;

  -- Authenticate only the actor first so a valid replay survives target mandate revocation.
  SELECT * INTO actor FROM ayn_office.gis_require_registry_actor(p_workspace_id);
  PERFORM ayn_office.gis_lock_command_request(p_workspace_id,p_request_id);
  SELECT * INTO prior FROM ayn_office.gis_mandate_dataset_scope_events e
  WHERE e.workspace_id=p_workspace_id AND e.request_id=p_request_id;
  IF FOUND THEN
    IF prior.action='revoked' AND prior.event_id=p_event_id AND prior.grant_event_id=p_grant_event_id
       AND prior.actor_mandate_id=actor.mandate_id AND prior.actor_subject=actor.actor_subject
       AND prior.reason_code=btrim(p_reason_code) THEN
      RETURN QUERY SELECT 'replayed'::text,prior.event_id;
      RETURN;
    END IF;
    RAISE EXCEPTION 'Request ID already used with different payload' USING ERRCODE='23505';
  END IF;

  SELECT * INTO grant_row FROM ayn_office.gis_mandate_dataset_scope_events e
  WHERE e.workspace_id=p_workspace_id AND e.event_id=p_grant_event_id AND e.action='granted';
  IF NOT FOUND THEN RAISE EXCEPTION 'Scope grant not found' USING ERRCODE='P0002'; END IF;
  SELECT * INTO actor FROM ayn_office.gis_require_registry_actor_pair(p_workspace_id,grant_row.target_mandate_id);

  SELECT * INTO grant_row FROM ayn_office.gis_mandate_dataset_scope_events e
  WHERE e.workspace_id=p_workspace_id AND e.event_id=p_grant_event_id AND e.action='granted'
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Scope grant not found' USING ERRCODE='P0002'; END IF;

  IF EXISTS (SELECT 1 FROM ayn_office.gis_mandate_dataset_scope_events e
    WHERE e.workspace_id=p_workspace_id AND e.action='revoked' AND e.grant_event_id=p_grant_event_id) THEN
    RAISE EXCEPTION 'Scope grant already revoked' USING ERRCODE='55000';
  END IF;

  INSERT INTO ayn_office.gis_mandate_dataset_scope_events(
    workspace_id,event_id,request_id,action,target_mandate_id,dataset_id,version_id,
    grant_event_id,scope_kind,feature_codes,actor_mandate_id,actor_subject,reason_code
  ) VALUES (
    p_workspace_id,new_event,p_request_id,'revoked',grant_row.target_mandate_id,
    grant_row.dataset_id,grant_row.version_id,p_grant_event_id,grant_row.scope_kind,
    grant_row.feature_codes,actor.mandate_id,actor.actor_subject,btrim(p_reason_code)
  );
  RETURN QUERY SELECT 'revoked'::text,new_event;
END;
$$;

REVOKE ALL ON FUNCTION gis_grant_dataset_scope(text,uuid,uuid,text,uuid,uuid,text),
  gis_revoke_dataset_scope(text,uuid,uuid,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION gis_grant_dataset_scope(text,uuid,uuid,text,uuid,uuid,text),
  gis_revoke_dataset_scope(text,uuid,uuid,uuid,text) TO ayn_staging_iam_agenda;

COMMIT;

-- Static review/test blockers:
-- 1. Verify grant/revoke replay payloads, duplicate revoke concurrency and lock ordering.
-- 2. Confirm active_mandates view semantics and transaction-local session context in Worker.
-- 3. Confirm grant/revoke functions execute under the expected owner and exact ACL.
-- 4. Feature allowlists are not supported; only all_features grants are possible here.
-- 5. Do not run this proposal on staging or production without explicit approval.
