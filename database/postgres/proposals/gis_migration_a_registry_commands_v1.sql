-- PROPOSAL ONLY — depends on gis_migration_a_registry_v2.sql.
-- NOT a numbered migration. Do not execute before static review + disposable PG17 tests.
-- All commands derive the actor from staging_actor(true); no caller-supplied actor IDs.
BEGIN;
SET LOCAL search_path = ayn_office, pg_catalog;

CREATE FUNCTION gis_require_registry_actor(p_workspace_id text)
RETURNS TABLE(mandate_id text, actor_subject text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, ayn_office, pg_temp
AS $$
DECLARE candidate record; locked_subject text;
BEGIN
  SELECT a.id,a.subject INTO candidate
  FROM ayn_office.staging_actor(true) a
  WHERE a.workspace_id=p_workspace_id
    AND a.role IN ('owner','assistant')
    AND a.event_id IS NULL AND a.division_id IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'GIS registry access denied' USING ERRCODE='42501';
  END IF;

  -- Match IAM's global mutation order: workspace first, then mandate.
  PERFORM 1 FROM ayn_office.workspaces w
  WHERE w.id=p_workspace_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'GIS registry access denied' USING ERRCODE='42501';
  END IF;

  -- Re-evaluate actor after waiting for the workspace serialization lock.
  SELECT a.id,a.subject INTO candidate
  FROM ayn_office.staging_actor(true) a
  WHERE a.workspace_id=p_workspace_id
    AND a.role IN ('owner','assistant')
    AND a.event_id IS NULL AND a.division_id IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'GIS registry access denied' USING ERRCODE='42501';
  END IF;

  -- Serialize against mandate revocation/expiry updates.
  SELECT m.subject INTO locked_subject
  FROM ayn_office.mandates m
  WHERE m.id=candidate.id AND m.workspace_id=p_workspace_id
  FOR UPDATE;
  IF NOT FOUND OR locked_subject IS DISTINCT FROM candidate.subject THEN
    RAISE EXCEPTION 'GIS registry access denied' USING ERRCODE='42501';
  END IF;

  -- Re-evaluate session + active mandate after obtaining the row lock.
  IF NOT EXISTS (
    SELECT 1 FROM ayn_office.staging_actor(true) a
    WHERE a.id=candidate.id AND a.subject=candidate.subject
      AND a.workspace_id=p_workspace_id
      AND a.role IN ('owner','assistant')
      AND a.event_id IS NULL AND a.division_id IS NULL
  ) THEN
    RAISE EXCEPTION 'GIS registry access denied' USING ERRCODE='42501';
  END IF;
  mandate_id := candidate.id;
  actor_subject := candidate.subject;
  RETURN NEXT;
END;
$$;

-- Serialize one request UUID across all GIS command families in a workspace.
-- Hash collisions only cause extra serialization; they do not weaken uniqueness.
-- Scope commands must lock actor + target mandate rows in a stable global order.
-- Unlike gis_require_registry_actor(), this helper does not lock the actor first.
CREATE FUNCTION gis_require_registry_actor_pair(p_workspace_id text,p_target_mandate_id text)
RETURNS TABLE(mandate_id text,actor_subject text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=pg_catalog,ayn_office,pg_temp
AS $$
DECLARE candidate record; locked_count integer:=0; locked_mandate_id text;
BEGIN
  IF p_target_mandate_id IS NULL THEN
    RAISE EXCEPTION 'GIS target mandate required' USING ERRCODE='22023';
  END IF;
  SELECT a.id,a.subject INTO candidate
  FROM ayn_office.staging_actor(true) a
  WHERE a.workspace_id=p_workspace_id
    AND a.role IN ('owner','assistant')
    AND a.event_id IS NULL AND a.division_id IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'GIS registry access denied' USING ERRCODE='42501';
  END IF;

  -- Match IAM's global mutation order before taking either mandate lock.
  PERFORM 1 FROM ayn_office.workspaces w
  WHERE w.id=p_workspace_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'GIS registry access denied' USING ERRCODE='42501';
  END IF;

  -- The actor may have been revoked while this transaction waited for the workspace.
  SELECT a.id,a.subject INTO candidate
  FROM ayn_office.staging_actor(true) a
  WHERE a.workspace_id=p_workspace_id
    AND a.role IN ('owner','assistant')
    AND a.event_id IS NULL AND a.division_id IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'GIS registry access denied' USING ERRCODE='42501';
  END IF;

  -- Acquire one row lock at a time in a stable order. A sorted SELECT ... FOR UPDATE
  -- can be reordered after waiting at READ COMMITTED; the explicit loop avoids that ambiguity.
  FOR locked_mandate_id IN
    SELECT m.id FROM ayn_office.mandates m
    WHERE m.workspace_id=p_workspace_id
      AND m.id IN (candidate.id,p_target_mandate_id)
    ORDER BY m.id
  LOOP
    PERFORM 1 FROM ayn_office.mandates m
    WHERE m.id=locked_mandate_id AND m.workspace_id=p_workspace_id
    FOR UPDATE;
    IF FOUND THEN locked_count:=locked_count+1; END IF;
  END LOOP;
  IF locked_count <> (CASE WHEN candidate.id=p_target_mandate_id THEN 1 ELSE 2 END) THEN
    RAISE EXCEPTION 'GIS target mandate unavailable' USING ERRCODE='42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM ayn_office.staging_actor(true) a
    WHERE a.id=candidate.id AND a.subject=candidate.subject
      AND a.workspace_id=p_workspace_id
      AND a.role IN ('owner','assistant')
      AND a.event_id IS NULL AND a.division_id IS NULL
  ) THEN
    RAISE EXCEPTION 'GIS registry access denied' USING ERRCODE='42501';
  END IF;
  mandate_id:=candidate.id;
  actor_subject:=candidate.subject;
  RETURN NEXT;
END;
$$;
CREATE FUNCTION gis_lock_command_request(p_workspace_id text,p_request_id uuid)
RETURNS void
LANGUAGE sql
SET search_path=pg_catalog
AS $$
  SELECT pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('gis:req:'||p_workspace_id||':'||p_request_id::text,0)
  );
$$;

-- Dataset creation is idempotent by dataset_id. Metadata is immutable after insert.
CREATE FUNCTION gis_create_dataset(
  p_workspace_id text,
  p_dataset_id uuid,
  p_dataset_kind text,
  p_producer_name text,
  p_steward_name text,
  p_source_portal text,
  p_source_item_id text,
  p_title text,
  p_source_url text
) RETURNS TABLE(result text, dataset_id uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, ayn_office, pg_temp
AS $$
DECLARE actor record; existing ayn_office.gis_datasets%ROWTYPE;
BEGIN
  SELECT * INTO actor FROM ayn_office.gis_require_registry_actor(p_workspace_id);
  IF p_dataset_id IS NULL OR p_title IS NULL OR length(btrim(p_title)) NOT BETWEEN 1 AND 180
     OR p_producer_name IS NULL OR length(btrim(p_producer_name)) NOT BETWEEN 1 AND 180
     OR p_steward_name IS NULL OR length(btrim(p_steward_name)) NOT BETWEEN 1 AND 180
     OR p_source_portal IS NULL OR length(btrim(p_source_portal)) NOT BETWEEN 1 AND 180
     OR p_source_item_id IS NULL OR length(btrim(p_source_item_id)) NOT BETWEEN 1 AND 240
     OR p_source_url IS NULL OR p_source_url !~ '^https://' THEN
    RAISE EXCEPTION 'Invalid GIS dataset metadata' USING ERRCODE='22023';
  END IF;

  -- A missing row cannot be row-locked; serialize the natural dataset key first.
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('gis:dataset:'||p_workspace_id||':'||p_dataset_id::text,0)
  );
  SELECT * INTO existing FROM ayn_office.gis_datasets d
  WHERE d.workspace_id=p_workspace_id AND d.dataset_id=p_dataset_id
  FOR UPDATE;
  IF FOUND THEN
    IF existing.dataset_kind=p_dataset_kind AND existing.producer_name=p_producer_name
       AND existing.steward_name=p_steward_name AND existing.source_portal=p_source_portal
       AND existing.source_item_id=p_source_item_id
       AND existing.title=p_title AND existing.source_url=p_source_url
       AND existing.created_by_mandate_id=actor.mandate_id THEN
      RETURN QUERY SELECT 'replayed'::text,p_dataset_id;
      RETURN;
    END IF;
    RAISE EXCEPTION 'Dataset ID already used with different payload' USING ERRCODE='23505';
  END IF;

  INSERT INTO ayn_office.gis_datasets(
    workspace_id,dataset_id,dataset_kind,producer_name,steward_name,source_portal,source_item_id,
    jurisdiction_code,title,source_url,created_by_mandate_id
  ) VALUES (
    p_workspace_id,p_dataset_id,p_dataset_kind,btrim(p_producer_name),btrim(p_steward_name),
    btrim(p_source_portal),btrim(p_source_item_id),'ID-JK',btrim(p_title),p_source_url,actor.mandate_id
  );
  RETURN QUERY SELECT 'created'::text,p_dataset_id;
END;
$$;

-- Submit a new immutable version. Corrections after return/rejection use a NEW version_id.
CREATE FUNCTION gis_submit_dataset_version(
  p_workspace_id text,
  p_dataset_id uuid,
  p_version_id uuid,
  p_request_id uuid,
  p_source_release text,
  p_source_published_at date,
  p_source_artifact_url text,
  p_source_metadata_url text,
  p_source_item_id_snapshot text,
  p_producer_name_snapshot text,
  p_steward_name_snapshot text,
  p_retrieved_at timestamptz,
  p_license_identifier text,
  p_license_url text,
  p_reuse_status text,
  p_permitted_operations text[],
  p_intended_operations text[],
  p_attribution_text text,
  p_valid_from date,
  p_valid_until date,
  p_crs text,
  p_geometry_format text,
  p_feature_count integer,
  p_artifact_sha256 text,
  p_normalized_sha256 text,
  p_license_evidence_ref text,
  p_attribution_evidence_ref text,
  p_topology_evidence_ref text,
  p_feature_code_evidence_ref text,
  p_election_year integer,
  p_electoral_level text,
  p_reason_code text
) RETURNS TABLE(result text, decision_id uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, ayn_office, pg_temp
AS $$
DECLARE actor record; ds ayn_office.gis_datasets%ROWTYPE; prior ayn_office.gis_dataset_decisions%ROWTYPE;
  new_decision uuid := gen_random_uuid();
BEGIN
  SELECT * INTO actor FROM ayn_office.gis_require_registry_actor(p_workspace_id);
  IF p_request_id IS NULL OR p_version_id IS NULL
     OR p_source_artifact_url IS NULL OR p_source_artifact_url !~ '^https://'
     OR p_source_metadata_url IS NULL OR p_source_metadata_url !~ '^https://'
     OR p_source_item_id_snapshot IS NULL OR length(btrim(p_source_item_id_snapshot)) NOT BETWEEN 1 AND 240
     OR p_producer_name_snapshot IS NULL OR length(btrim(p_producer_name_snapshot)) NOT BETWEEN 1 AND 180
     OR p_steward_name_snapshot IS NULL OR length(btrim(p_steward_name_snapshot)) NOT BETWEEN 1 AND 180
     OR p_retrieved_at IS NULL
     OR p_license_identifier IS NULL OR length(btrim(p_license_identifier)) NOT BETWEEN 1 AND 180
     OR p_license_url IS NULL OR p_license_url !~ '^https://'
     OR p_reuse_status NOT IN ('unknown','permission_requested','permitted','restricted','prohibited')
     OR p_permitted_operations IS NULL
     OR NOT (p_permitted_operations <@ ARRAY['view_service','query_service','download','store_copy','transform','redistribute','commercial_use']::text[])
     OR p_intended_operations IS NULL OR cardinality(p_intended_operations)=0
     OR NOT (p_intended_operations <@ ARRAY['view_service','query_service','download','store_copy','transform','redistribute','commercial_use']::text[])
     OR NOT (p_intended_operations <@ p_permitted_operations)
     OR p_attribution_text IS NULL OR length(btrim(p_attribution_text)) NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION 'Invalid GIS source provenance or reuse declaration' USING ERRCODE='22023';
  END IF;

  PERFORM ayn_office.gis_lock_command_request(p_workspace_id,p_request_id);
  SELECT * INTO prior FROM ayn_office.gis_dataset_decisions d
  WHERE d.workspace_id=p_workspace_id AND d.request_id=p_request_id;
  IF FOUND THEN
    IF prior.dataset_id=p_dataset_id AND prior.version_id=p_version_id AND prior.action='submitted'
       AND prior.actor_mandate_id=actor.mandate_id AND prior.actor_subject=actor.actor_subject
       AND prior.reason_code=coalesce(nullif(btrim(p_reason_code),''),'submitted')
       AND prior.request_payload=jsonb_build_object(
         'source_release',p_source_release,'source_published_at',p_source_published_at,
         'source_artifact_url',p_source_artifact_url,'source_metadata_url',p_source_metadata_url,
         'source_item_id_snapshot',p_source_item_id_snapshot,'producer_name_snapshot',p_producer_name_snapshot,
         'steward_name_snapshot',p_steward_name_snapshot,'retrieved_at',p_retrieved_at,
         'license_identifier',p_license_identifier,'license_url',p_license_url,
         'reuse_status',p_reuse_status,'permitted_operations',to_jsonb(p_permitted_operations),
         'intended_operations',to_jsonb(p_intended_operations),'attribution_text',p_attribution_text,
         'valid_from',p_valid_from,'valid_until',p_valid_until,'crs',p_crs,
         'geometry_format',p_geometry_format,'feature_count',p_feature_count,
         'artifact_sha256',p_artifact_sha256,'normalized_sha256',p_normalized_sha256,
         'license_evidence_ref',p_license_evidence_ref,'attribution_evidence_ref',p_attribution_evidence_ref,
         'topology_evidence_ref',p_topology_evidence_ref,'feature_code_evidence_ref',p_feature_code_evidence_ref,
         'election_year',p_election_year,'electoral_level',p_electoral_level
       ) THEN
      RETURN QUERY SELECT 'replayed'::text,prior.decision_id;
      RETURN;
    END IF;
    RAISE EXCEPTION 'Request ID already used with different payload' USING ERRCODE='23505';
  END IF;

  SELECT * INTO ds FROM ayn_office.gis_datasets d
  WHERE d.workspace_id=p_workspace_id AND d.dataset_id=p_dataset_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Dataset not found' USING ERRCODE='P0002'; END IF;
  IF ds.producer_name IS DISTINCT FROM btrim(p_producer_name_snapshot)
     OR ds.steward_name IS DISTINCT FROM btrim(p_steward_name_snapshot)
     OR ds.source_item_id IS DISTINCT FROM btrim(p_source_item_id_snapshot)
     OR ds.source_url IS DISTINCT FROM p_source_metadata_url THEN
    RAISE EXCEPTION 'Version provenance does not match immutable dataset identity' USING ERRCODE='22023';
  END IF;

  IF EXISTS (
    SELECT 1 FROM ayn_office.gis_dataset_decisions d
    WHERE d.workspace_id=p_workspace_id AND d.dataset_id=p_dataset_id AND d.action='archived'
  ) THEN
    RAISE EXCEPTION 'Dataset archived' USING ERRCODE='55000';
  END IF;

  IF EXISTS (SELECT 1 FROM ayn_office.gis_dataset_versions v
    WHERE v.workspace_id=p_workspace_id AND v.dataset_id=p_dataset_id AND v.version_id=p_version_id) THEN
    RAISE EXCEPTION 'Version ID already exists' USING ERRCODE='23505';
  END IF;

  INSERT INTO ayn_office.gis_dataset_versions(
    workspace_id,dataset_id,version_id,source_release,source_published_at,
    source_artifact_url,source_metadata_url,source_item_id_snapshot,producer_name_snapshot,
    steward_name_snapshot,retrieved_at,license_identifier,license_url,reuse_status,
    permitted_operations,intended_operations,attribution_text,valid_from,valid_until,
    crs,geometry_format,feature_count,artifact_sha256,normalized_sha256,license_evidence_ref,
    attribution_evidence_ref,topology_evidence_ref,feature_code_evidence_ref,election_year,
    electoral_level,created_by_mandate_id
  ) VALUES (
    p_workspace_id,p_dataset_id,p_version_id,p_source_release,p_source_published_at,
    p_source_artifact_url,p_source_metadata_url,btrim(p_source_item_id_snapshot),btrim(p_producer_name_snapshot),
    btrim(p_steward_name_snapshot),p_retrieved_at,btrim(p_license_identifier),p_license_url,p_reuse_status,
    p_permitted_operations,p_intended_operations,btrim(p_attribution_text),p_valid_from,p_valid_until,
    p_crs,p_geometry_format,p_feature_count,p_artifact_sha256,p_normalized_sha256,p_license_evidence_ref,
    p_attribution_evidence_ref,p_topology_evidence_ref,p_feature_code_evidence_ref,p_election_year,
    p_electoral_level,actor.mandate_id
  );

  INSERT INTO ayn_office.gis_dataset_decisions(
    workspace_id,dataset_id,version_id,decision_id,request_id,action,decision_no,request_payload,actor_mandate_id,actor_subject,reason_code
  ) VALUES (
    p_workspace_id,p_dataset_id,p_version_id,new_decision,p_request_id,'submitted',1,
    jsonb_build_object(
      'source_release',p_source_release,'source_published_at',p_source_published_at,
      'source_artifact_url',p_source_artifact_url,'source_metadata_url',p_source_metadata_url,
      'source_item_id_snapshot',p_source_item_id_snapshot,'producer_name_snapshot',p_producer_name_snapshot,
      'steward_name_snapshot',p_steward_name_snapshot,'retrieved_at',p_retrieved_at,
      'license_identifier',p_license_identifier,'license_url',p_license_url,
      'reuse_status',p_reuse_status,'permitted_operations',to_jsonb(p_permitted_operations),
      'intended_operations',to_jsonb(p_intended_operations),'attribution_text',p_attribution_text,
      'valid_from',p_valid_from,'valid_until',p_valid_until,'crs',p_crs,
      'geometry_format',p_geometry_format,'feature_count',p_feature_count,
      'artifact_sha256',p_artifact_sha256,'normalized_sha256',p_normalized_sha256,
      'license_evidence_ref',p_license_evidence_ref,'attribution_evidence_ref',p_attribution_evidence_ref,
      'topology_evidence_ref',p_topology_evidence_ref,'feature_code_evidence_ref',p_feature_code_evidence_ref,
      'election_year',p_election_year,'electoral_level',p_electoral_level
    ),
    actor.mandate_id,actor.actor_subject,coalesce(nullif(btrim(p_reason_code),''),'submitted')
  );
  RETURN QUERY SELECT 'submitted'::text,new_decision;
END;
$$;

-- A submitted version may be returned, approved for staging UAT, or rejected exactly once.
-- A returned/rejected version is terminal; corrections require a new immutable version.
CREATE FUNCTION gis_decide_dataset_version(
  p_workspace_id text,
  p_dataset_id uuid,
  p_version_id uuid,
  p_request_id uuid,
  p_action text,
  p_reason_code text,
  p_evidence_refs jsonb DEFAULT '{}'::jsonb
) RETURNS TABLE(result text, decision_id uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, ayn_office, pg_temp
AS $$
DECLARE actor record; ds ayn_office.gis_datasets%ROWTYPE; ver ayn_office.gis_dataset_versions%ROWTYPE;
  latest ayn_office.gis_dataset_decisions%ROWTYPE; prior ayn_office.gis_dataset_decisions%ROWTYPE;
  new_decision uuid := gen_random_uuid();
BEGIN
  SELECT * INTO actor FROM ayn_office.gis_require_registry_actor(p_workspace_id);
  IF p_action NOT IN ('returned','approved_for_uat','rejected') OR p_request_id IS NULL
     OR p_reason_code IS NULL OR length(btrim(p_reason_code)) NOT BETWEEN 1 AND 80
     OR p_evidence_refs IS NULL OR jsonb_typeof(p_evidence_refs)<>'object' THEN
    RAISE EXCEPTION 'Invalid GIS decision payload' USING ERRCODE='22023';
  END IF;

  PERFORM ayn_office.gis_lock_command_request(p_workspace_id,p_request_id);
  SELECT * INTO prior FROM ayn_office.gis_dataset_decisions d
  WHERE d.workspace_id=p_workspace_id AND d.request_id=p_request_id;
  IF FOUND THEN
    IF prior.dataset_id=p_dataset_id AND prior.version_id=p_version_id AND prior.action=p_action
       AND prior.actor_mandate_id=actor.mandate_id AND prior.actor_subject=actor.actor_subject
       AND prior.reason_code=btrim(p_reason_code) AND prior.evidence_refs=p_evidence_refs
       AND prior.decision_no=2
       AND prior.request_payload=jsonb_build_object('action',p_action,'reason_code',btrim(p_reason_code),'evidence_refs',p_evidence_refs) THEN
      RETURN QUERY SELECT 'replayed'::text,prior.decision_id;
      RETURN;
    END IF;
    RAISE EXCEPTION 'Request ID already used with different payload' USING ERRCODE='23505';
  END IF;

  SELECT * INTO ds FROM ayn_office.gis_datasets d
  WHERE d.workspace_id=p_workspace_id AND d.dataset_id=p_dataset_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Dataset not found' USING ERRCODE='P0002'; END IF;
  IF EXISTS (SELECT 1 FROM ayn_office.gis_dataset_decisions d
    WHERE d.workspace_id=p_workspace_id AND d.dataset_id=p_dataset_id AND d.action='archived') THEN
    RAISE EXCEPTION 'Dataset archived' USING ERRCODE='55000';
  END IF;

  SELECT * INTO ver FROM ayn_office.gis_dataset_versions v
  WHERE v.workspace_id=p_workspace_id AND v.dataset_id=p_dataset_id AND v.version_id=p_version_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Dataset version not found' USING ERRCODE='P0002'; END IF;

  SELECT * INTO latest FROM ayn_office.gis_dataset_decisions d
  WHERE d.workspace_id=p_workspace_id AND d.dataset_id=p_dataset_id AND d.version_id=p_version_id
  ORDER BY d.decision_no DESC LIMIT 1;
  IF NOT FOUND OR latest.action<>'submitted' THEN
    RAISE EXCEPTION 'Only a submitted version can receive a decision' USING ERRCODE='55000';
  END IF;

  IF p_action='approved_for_uat' THEN
    IF ver.reuse_status <> 'permitted'
       OR ver.license_identifier IS NULL OR ver.license_url IS NULL
       OR ver.attribution_text IS NULL OR ver.source_artifact_url IS NULL
       OR ver.source_metadata_url IS NULL OR ver.source_item_id_snapshot IS NULL
       OR ver.artifact_sha256 IS NULL
       OR NOT (ver.intended_operations <@ ver.permitted_operations)
       OR NOT (p_evidence_refs ?& ARRAY['license','attribution','checksum','crs','topology','feature_codes'])
       OR EXISTS (
         SELECT 1 FROM unnest(ARRAY['license','attribution','checksum','crs','topology','feature_codes']) k(kind)
         WHERE NOT EXISTS (
           SELECT 1 FROM ayn_office.gis_dataset_version_evidence e
           WHERE e.workspace_id=p_workspace_id AND e.dataset_id=p_dataset_id
             AND e.version_id=p_version_id AND e.evidence_kind=k.kind
             AND e.evidence_id=p_evidence_refs->>k.kind
         )
       ) THEN
      RAISE EXCEPTION 'Approval permission or version-bound evidence incomplete' USING ERRCODE='22023';
    END IF;
  END IF;

  INSERT INTO ayn_office.gis_dataset_decisions(
    workspace_id,dataset_id,version_id,decision_id,request_id,action,decision_no,request_payload,
    actor_mandate_id,actor_subject,reason_code,evidence_refs
  ) VALUES (
    p_workspace_id,p_dataset_id,p_version_id,new_decision,p_request_id,p_action,2,
    jsonb_build_object('action',p_action,'reason_code',btrim(p_reason_code),'evidence_refs',p_evidence_refs),
    actor.mandate_id,actor.actor_subject,btrim(p_reason_code),p_evidence_refs
  );
  RETURN QUERY SELECT p_action,new_decision;
END;
$$;

CREATE FUNCTION gis_archive_dataset(
  p_workspace_id text,
  p_dataset_id uuid,
  p_request_id uuid,
  p_reason_code text
) RETURNS TABLE(result text, decision_id uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, ayn_office, pg_temp
AS $$
DECLARE actor record; ds ayn_office.gis_datasets%ROWTYPE; prior ayn_office.gis_dataset_decisions%ROWTYPE;
  new_decision uuid := gen_random_uuid();
BEGIN
  SELECT * INTO actor FROM ayn_office.gis_require_registry_actor(p_workspace_id);
  IF p_request_id IS NULL OR p_reason_code IS NULL OR length(btrim(p_reason_code)) NOT BETWEEN 1 AND 80 THEN
    RAISE EXCEPTION 'Invalid archive request' USING ERRCODE='22023';
  END IF;
  PERFORM ayn_office.gis_lock_command_request(p_workspace_id,p_request_id);
  SELECT * INTO prior FROM ayn_office.gis_dataset_decisions d
  WHERE d.workspace_id=p_workspace_id AND d.request_id=p_request_id;
  IF FOUND THEN
    IF prior.dataset_id=p_dataset_id AND prior.version_id IS NULL AND prior.action='archived'
       AND prior.actor_mandate_id=actor.mandate_id AND prior.actor_subject=actor.actor_subject
       AND prior.reason_code=btrim(p_reason_code)
       AND prior.request_payload=jsonb_build_object('action','archived','reason_code',btrim(p_reason_code)) THEN
      RETURN QUERY SELECT 'replayed'::text,prior.decision_id;
      RETURN;
    END IF;
    RAISE EXCEPTION 'Request ID already used with different payload' USING ERRCODE='23505';
  END IF;
  SELECT * INTO ds FROM ayn_office.gis_datasets d
  WHERE d.workspace_id=p_workspace_id AND d.dataset_id=p_dataset_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Dataset not found' USING ERRCODE='P0002'; END IF;
  IF EXISTS (SELECT 1 FROM ayn_office.gis_dataset_decisions d
    WHERE d.workspace_id=p_workspace_id AND d.dataset_id=p_dataset_id AND d.action='archived') THEN
    RAISE EXCEPTION 'Dataset already archived' USING ERRCODE='55000';
  END IF;
  INSERT INTO ayn_office.gis_dataset_decisions(
    workspace_id,dataset_id,version_id,decision_id,request_id,action,decision_no,request_payload,
    actor_mandate_id,actor_subject,reason_code
  ) VALUES (
    p_workspace_id,p_dataset_id,NULL,new_decision,p_request_id,'archived',NULL,
    jsonb_build_object('action','archived','reason_code',btrim(p_reason_code)),
    actor.mandate_id,actor.actor_subject,btrim(p_reason_code)
  );
  RETURN QUERY SELECT 'archived'::text,new_decision;
END;
$$;

-- Record one immutable evidence item against an existing version.
-- Evidence IDs are supplied by the caller but are unique only within that version.
CREATE FUNCTION gis_record_dataset_version_evidence(
  p_workspace_id text,
  p_dataset_id uuid,
  p_version_id uuid,
  p_evidence_id text,
  p_evidence_kind text,
  p_evidence_uri text,
  p_evidence_sha256 text,
  p_notes text
) RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=pg_catalog,ayn_office,pg_temp
AS $
DECLARE actor record;
BEGIN
  SELECT * INTO actor FROM ayn_office.gis_require_registry_actor(p_workspace_id);
  IF p_evidence_id IS NULL OR length(btrim(p_evidence_id)) NOT BETWEEN 1 AND 180
     OR p_evidence_kind NOT IN ('license','attribution','checksum','crs','topology','feature_codes')
     OR p_evidence_uri IS NULL OR (p_evidence_uri !~ '^https://' AND p_evidence_uri !~ '^urn:')
     OR (p_evidence_sha256 IS NOT NULL AND p_evidence_sha256 !~ '^[0-9a-f]{64} gis_require_registry_actor(text), gis_require_registry_actor_pair(text,text),
  gis_create_dataset(text,uuid,text,text,text,text,text,text,text),
  gis_submit_dataset_version(text,uuid,uuid,uuid,text,date,text,text,text,text,text,timestamptz,text,text,text,text,text[],text[],text,date,date,date,text,text,integer,text,text,text,text,text,text,integer,text,text),
  gis_record_dataset_version_evidence(text,uuid,uuid,text,text,text,text,text),
  gis_decide_dataset_version(text,uuid,uuid,uuid,text,text,jsonb),
  gis_archive_dataset(text,uuid,uuid,text)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION gis_record_dataset_version_evidence(text,uuid,uuid,text,text,text,text,text),
  gis_create_dataset(text,uuid,text,text,text,text,text,text,text),
  gis_submit_dataset_version(text,uuid,uuid,uuid,text,date,text,text,text,text,text,timestamptz,text,text,text,text,text[],text[],text,date,date,date,text,text,integer,text,text,text,text,text,text,integer,text,text),
  gis_decide_dataset_version(text,uuid,uuid,uuid,text,text,jsonb),
  gis_archive_dataset(text,uuid,uuid,text)
TO ayn_staging_iam_agenda;

REVOKE ALL ON FUNCTION gis_record_dataset_version_evidence(text,uuid,uuid,text,text,text,text,text)
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION gis_record_dataset_version_evidence(text,uuid,uuid,text,text,text,text,text)
TO ayn_staging_iam_agenda;

COMMIT;

-- Static review blockers:
-- - Verify PL/pgSQL composite row/record behavior and trigger interaction on PostgreSQL 17.12.
-- - Verify actor context is set transaction-locally by the Worker before RPC execution.
-- - Verify SECURITY DEFINER owner and ACLs in disposable PostgreSQL tests.
-- - Add tests for exact payload replay, request UUID conflict, concurrent archive/approval,
--   actor revocation races, and all denied mandate/workspace cases.
-- - Do not apply or enable routes until test and Product Owner gates pass.
)
     OR (p_notes IS NOT NULL AND length(p_notes)>1000) THEN
    RAISE EXCEPTION 'Invalid GIS evidence record' USING ERRCODE='22023';
  END IF;
  PERFORM 1 FROM ayn_office.gis_datasets d
  WHERE d.workspace_id=p_workspace_id AND d.dataset_id=p_dataset_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Dataset not found' USING ERRCODE='P0002'; END IF;
  PERFORM 1 FROM ayn_office.gis_dataset_versions v
  WHERE v.workspace_id=p_workspace_id AND v.dataset_id=p_dataset_id AND v.version_id=p_version_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Dataset version not found' USING ERRCODE='P0002'; END IF;
  IF EXISTS (SELECT 1 FROM ayn_office.gis_dataset_decisions d
    WHERE d.workspace_id=p_workspace_id AND d.dataset_id=p_dataset_id
      AND d.version_id=p_version_id AND d.decision_no=2) THEN
    RAISE EXCEPTION 'Evidence is closed after version decision' USING ERRCODE='55000';
  END IF;
  INSERT INTO ayn_office.gis_dataset_version_evidence(
    workspace_id,dataset_id,version_id,evidence_id,evidence_kind,evidence_uri,
    evidence_sha256,captured_at,captured_by_mandate_id,notes
  ) VALUES (
    p_workspace_id,p_dataset_id,p_version_id,btrim(p_evidence_id),p_evidence_kind,
    p_evidence_uri,p_evidence_sha256,clock_timestamp(),actor.mandate_id,p_notes
  );
  RETURN 'recorded';
END;
$;

REVOKE ALL ON FUNCTION gis_lock_command_request(text,uuid), gis_require_registry_actor(text), gis_require_registry_actor_pair(text,text),
  gis_create_dataset(text,uuid,text,text,text,text,text,text,text),
  gis_submit_dataset_version(text,uuid,uuid,uuid,text,date,text,text,text,text,text,timestamptz,text,text,text,text,text[],text[],text,date,date,date,text,text,integer,text,text,text,text,text,text,integer,text,text),
  gis_decide_dataset_version(text,uuid,uuid,uuid,text,text,jsonb),
  gis_archive_dataset(text,uuid,uuid,text)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION gis_create_dataset(text,uuid,text,text,text,text,text,text,text),
  gis_submit_dataset_version(text,uuid,uuid,uuid,text,date,text,text,text,text,text,timestamptz,text,text,text,text,text[],text[],text,date,date,date,text,text,integer,text,text,text,text,text,text,integer,text,text),
  gis_decide_dataset_version(text,uuid,uuid,uuid,text,text,jsonb),
  gis_archive_dataset(text,uuid,uuid,text)
TO ayn_staging_iam_agenda;

COMMIT;

-- Static review blockers:
-- - Verify PL/pgSQL composite row/record behavior and trigger interaction on PostgreSQL 17.12.
-- - Verify actor context is set transaction-locally by the Worker before RPC execution.
-- - Verify SECURITY DEFINER owner and ACLs in disposable PostgreSQL tests.
-- - Add tests for exact payload replay, request UUID conflict, concurrent archive/approval,
--   actor revocation races, and all denied mandate/workspace cases.
-- - Do not apply or enable routes until test and Product Owner gates pass.
