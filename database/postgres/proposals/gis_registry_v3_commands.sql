-- PROPOSAL ONLY — GIS Registry V3 command layer.
-- Depends on gis_registry_v3_schema.sql. Do not execute as a migration.
-- No geometry import, PostGIS installation, or staging/production mutation.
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
  IF NOT FOUND THEN RAISE EXCEPTION 'GIS registry access denied' USING ERRCODE='42501'; END IF;

  PERFORM 1 FROM ayn_office.workspaces w WHERE w.id=p_workspace_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'GIS registry access denied' USING ERRCODE='42501'; END IF;

  -- Revalidate after the workspace lock, then serialize against mandate changes.
  SELECT a.id,a.subject INTO candidate
  FROM ayn_office.staging_actor(true) a
  WHERE a.workspace_id=p_workspace_id
    AND a.role IN ('owner','assistant')
    AND a.event_id IS NULL AND a.division_id IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'GIS registry access denied' USING ERRCODE='42501'; END IF;

  SELECT m.subject INTO locked_subject
  FROM ayn_office.mandates m
  WHERE m.id=candidate.id AND m.workspace_id=p_workspace_id
  FOR UPDATE;
  IF NOT FOUND OR locked_subject IS DISTINCT FROM candidate.subject THEN
    RAISE EXCEPTION 'GIS registry access denied' USING ERRCODE='42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM ayn_office.staging_actor(true) a
    WHERE a.id=candidate.id AND a.subject=candidate.subject
      AND a.workspace_id=p_workspace_id
      AND a.role IN ('owner','assistant')
      AND a.event_id IS NULL AND a.division_id IS NULL
  ) THEN RAISE EXCEPTION 'GIS registry access denied' USING ERRCODE='42501'; END IF;

  mandate_id:=candidate.id;
  actor_subject:=candidate.subject;
  RETURN NEXT;
END;
$$;

CREATE FUNCTION gis_lock_command_request(p_workspace_id text,p_request_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path=pg_catalog
AS $$
  SELECT pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('gis:req:'||p_workspace_id||':'||p_request_id::text,0)
  );
$$;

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
) RETURNS TABLE(result text,dataset_id uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=pg_catalog,ayn_office,pg_temp
AS $$
DECLARE actor record; existing ayn_office.gis_datasets%ROWTYPE;
BEGIN
  SELECT * INTO actor FROM ayn_office.gis_require_registry_actor(p_workspace_id);
  IF p_dataset_id IS NULL
     OR p_dataset_kind NOT IN ('administrative_boundary','electoral_district_boundary')
     OR p_producer_name IS NULL OR length(btrim(p_producer_name)) NOT BETWEEN 1 AND 180
     OR p_steward_name IS NULL OR length(btrim(p_steward_name)) NOT BETWEEN 1 AND 180
     OR p_source_portal IS NULL OR length(btrim(p_source_portal)) NOT BETWEEN 1 AND 180
     OR p_source_item_id IS NULL OR length(btrim(p_source_item_id)) NOT BETWEEN 1 AND 240
     OR p_title IS NULL OR length(btrim(p_title)) NOT BETWEEN 1 AND 180
     OR p_source_url IS NULL OR p_source_url !~ '^https://' THEN
    RAISE EXCEPTION 'Invalid GIS dataset metadata' USING ERRCODE='22023';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('gis:dataset:'||p_workspace_id||':'||p_dataset_id::text,0)
  );
  SELECT * INTO existing FROM ayn_office.gis_datasets d
  WHERE d.workspace_id=p_workspace_id AND d.dataset_id=p_dataset_id FOR UPDATE;
  IF FOUND THEN
    IF existing.dataset_kind=p_dataset_kind
       AND existing.producer_name=btrim(p_producer_name)
       AND existing.steward_name=btrim(p_steward_name)
       AND existing.source_portal=btrim(p_source_portal)
       AND existing.source_item_id=btrim(p_source_item_id)
       AND existing.title=btrim(p_title)
       AND existing.source_url=p_source_url
       AND existing.created_by_mandate_id=actor.mandate_id THEN
      RETURN QUERY SELECT 'replayed'::text,p_dataset_id;
      RETURN;
    END IF;
    RAISE EXCEPTION 'Dataset ID already used with different payload' USING ERRCODE='23505';
  END IF;

  INSERT INTO ayn_office.gis_datasets(
    workspace_id,dataset_id,dataset_kind,producer_name,steward_name,
    source_portal,source_item_id,jurisdiction_code,title,source_url,created_by_mandate_id
  ) VALUES (
    p_workspace_id,p_dataset_id,p_dataset_kind,btrim(p_producer_name),btrim(p_steward_name),
    btrim(p_source_portal),btrim(p_source_item_id),'ID-JK',btrim(p_title),p_source_url,actor.mandate_id
  );
  RETURN QUERY SELECT 'created'::text,p_dataset_id;
END;
$$;

CREATE FUNCTION gis_submit_dataset_version(
  p_workspace_id text,p_dataset_id uuid,p_version_id uuid,p_request_id uuid,
  p_source_release text,p_source_published_at date,
  p_source_artifact_url text,p_source_metadata_url text,p_source_item_id_snapshot text,
  p_producer_name_snapshot text,p_steward_name_snapshot text,p_source_portal_snapshot text,
  p_retrieved_at timestamptz,p_metadata_checked_at timestamptz,
  p_license_identifier text,p_license_url text,p_reuse_status text,
  p_permitted_operations text[],p_intended_operations text[],p_attribution_text text,
  p_valid_from date,p_valid_until date,p_crs text,p_geometry_format text,p_feature_count integer,
  p_artifact_sha256 text,p_normalized_sha256 text,p_election_year integer,p_electoral_level text,
  p_reason_code text
) RETURNS TABLE(result text,decision_id uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=pg_catalog,ayn_office,pg_temp
AS $$
DECLARE actor record; ds ayn_office.gis_datasets%ROWTYPE; prior ayn_office.gis_dataset_decisions%ROWTYPE;
  new_decision uuid:=gen_random_uuid(); payload jsonb;
BEGIN
  SELECT * INTO actor FROM ayn_office.gis_require_registry_actor(p_workspace_id);
  IF p_request_id IS NULL OR p_dataset_id IS NULL OR p_version_id IS NULL
     OR p_source_release IS NULL OR length(btrim(p_source_release)) NOT BETWEEN 1 AND 120
     OR p_source_artifact_url IS NULL OR p_source_artifact_url !~ '^https://'
     OR p_source_metadata_url IS NULL OR p_source_metadata_url !~ '^https://'
     OR p_source_item_id_snapshot IS NULL OR length(btrim(p_source_item_id_snapshot)) NOT BETWEEN 1 AND 240
     OR p_producer_name_snapshot IS NULL OR length(btrim(p_producer_name_snapshot)) NOT BETWEEN 1 AND 180
     OR p_steward_name_snapshot IS NULL OR length(btrim(p_steward_name_snapshot)) NOT BETWEEN 1 AND 180
     OR p_source_portal_snapshot IS NULL OR length(btrim(p_source_portal_snapshot)) NOT BETWEEN 1 AND 180
     OR p_retrieved_at IS NULL OR p_metadata_checked_at IS NULL
     OR p_license_identifier IS NULL OR length(btrim(p_license_identifier)) NOT BETWEEN 1 AND 180
     OR p_license_url IS NULL OR p_license_url !~ '^https://'
     OR p_reuse_status NOT IN ('unknown','permission_required','permission_requested','permission_granted','open_license_verified','prohibited')
     OR p_permitted_operations IS NULL OR NOT (p_permitted_operations <@ ARRAY['view_service','query_service','download','store_copy','transform','redistribute','commercial_use']::text[])
     OR p_intended_operations IS NULL OR cardinality(p_intended_operations)=0
     OR NOT (p_intended_operations <@ ARRAY['view_service','query_service','download','store_copy','transform','redistribute','commercial_use']::text[])
     OR p_attribution_text IS NULL OR length(btrim(p_attribution_text)) NOT BETWEEN 1 AND 1000
     OR p_valid_from IS NULL OR (p_valid_until IS NOT NULL AND p_valid_until<=p_valid_from)
     OR p_crs IS NULL OR length(btrim(p_crs)) NOT BETWEEN 1 AND 80
     OR p_geometry_format NOT IN ('GeoJSON','GPKG','Shapefile','other_reviewed')
     OR (p_feature_count IS NOT NULL AND p_feature_count<0)
     OR p_artifact_sha256 IS NULL OR p_artifact_sha256 !~ '^[0-9a-f]{64}$'
     OR (p_normalized_sha256 IS NOT NULL AND p_normalized_sha256 !~ '^[0-9a-f]{64}$')
     OR (p_election_year IS NULL)<>(p_electoral_level IS NULL)
     OR (p_election_year IS NOT NULL AND (p_election_year NOT BETWEEN 1950 AND 2100 OR p_electoral_level NOT IN ('DPRD_PROVINSI','DPRD_KAB_KOTA','DPR_RI')))
     OR p_reason_code IS NULL OR length(btrim(p_reason_code)) NOT BETWEEN 1 AND 80 THEN
    RAISE EXCEPTION 'Invalid GIS version provenance' USING ERRCODE='22023';
  END IF;
  IF cardinality(p_permitted_operations)<>(SELECT count(DISTINCT x) FROM unnest(p_permitted_operations) x)
     OR cardinality(p_intended_operations)<>(SELECT count(DISTINCT x) FROM unnest(p_intended_operations) x) THEN
    RAISE EXCEPTION 'Duplicate GIS operation value' USING ERRCODE='22023';
  END IF;

  payload:=jsonb_build_object(
    'source_release',p_source_release,'source_published_at',p_source_published_at,
    'source_artifact_url',p_source_artifact_url,'source_metadata_url',p_source_metadata_url,
    'source_item_id_snapshot',p_source_item_id_snapshot,'producer_name_snapshot',p_producer_name_snapshot,
    'steward_name_snapshot',p_steward_name_snapshot,'source_portal_snapshot',p_source_portal_snapshot,
    'retrieved_at',p_retrieved_at,'metadata_checked_at',p_metadata_checked_at,
    'license_identifier',p_license_identifier,'license_url',p_license_url,'reuse_status',p_reuse_status,
    'permitted_operations',to_jsonb(p_permitted_operations),'intended_operations',to_jsonb(p_intended_operations),
    'attribution_text',p_attribution_text,'valid_from',p_valid_from,'valid_until',p_valid_until,
    'crs',p_crs,'geometry_format',p_geometry_format,'feature_count',p_feature_count,
    'artifact_sha256',p_artifact_sha256,'normalized_sha256',p_normalized_sha256,
    'election_year',p_election_year,'electoral_level',p_electoral_level,'reason_code',btrim(p_reason_code)
  );

  PERFORM ayn_office.gis_lock_command_request(p_workspace_id,p_request_id);
  SELECT * INTO prior FROM ayn_office.gis_dataset_decisions d
  WHERE d.workspace_id=p_workspace_id AND d.request_id=p_request_id;
  IF FOUND THEN
    IF prior.dataset_id=p_dataset_id AND prior.version_id=p_version_id AND prior.action='submitted'
       AND prior.actor_mandate_id=actor.mandate_id AND prior.actor_subject=actor.actor_subject
       AND prior.request_payload=payload THEN
      RETURN QUERY SELECT 'replayed'::text,prior.decision_id;
      RETURN;
    END IF;
    RAISE EXCEPTION 'Request ID already used with different payload' USING ERRCODE='23505';
  END IF;

  SELECT * INTO ds FROM ayn_office.gis_datasets d
  WHERE d.workspace_id=p_workspace_id AND d.dataset_id=p_dataset_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Dataset not found' USING ERRCODE='P0002'; END IF;
  IF p_source_item_id_snapshot IS DISTINCT FROM ds.source_item_id
     OR p_producer_name_snapshot IS DISTINCT FROM ds.producer_name
     OR p_steward_name_snapshot IS DISTINCT FROM ds.steward_name
     OR p_source_portal_snapshot IS DISTINCT FROM ds.source_portal THEN
    RAISE EXCEPTION 'Version provenance does not match immutable dataset identity' USING ERRCODE='22023';
  END IF;
  IF EXISTS (SELECT 1 FROM ayn_office.gis_dataset_decisions d
    WHERE d.workspace_id=p_workspace_id AND d.dataset_id=p_dataset_id AND d.action='archived') THEN
    RAISE EXCEPTION 'Dataset archived' USING ERRCODE='55000';
  END IF;
  IF EXISTS (SELECT 1 FROM ayn_office.gis_dataset_versions v
    WHERE v.workspace_id=p_workspace_id AND v.dataset_id=p_dataset_id AND v.version_id=p_version_id) THEN
    RAISE EXCEPTION 'Version ID already exists' USING ERRCODE='23505';
  END IF;
  -- A dataset may have only one unresolved submission at a time. Returned and
  -- rejected versions are immutable terminal records; corrections are submitted
  -- as a new version_id, preserving the full review history.
  IF EXISTS (
    SELECT 1 FROM ayn_office.gis_dataset_decisions d
    WHERE d.workspace_id=p_workspace_id AND d.dataset_id=p_dataset_id
      AND d.action='submitted' AND d.decision_no=1
      AND NOT EXISTS (
        SELECT 1 FROM ayn_office.gis_dataset_decisions terminal
        WHERE terminal.workspace_id=d.workspace_id AND terminal.dataset_id=d.dataset_id
          AND terminal.version_id=d.version_id AND terminal.decision_no=2
      )
  ) THEN
    RAISE EXCEPTION 'A dataset version is still awaiting a decision' USING ERRCODE='55000';
  END IF;

  INSERT INTO ayn_office.gis_dataset_versions(
    workspace_id,dataset_id,version_id,source_release,source_published_at,
    source_artifact_url,source_metadata_url,source_item_id_snapshot,
    producer_name_snapshot,steward_name_snapshot,source_portal_snapshot,
    retrieved_at,metadata_checked_at,license_identifier,license_url,reuse_status,
    permitted_operations,intended_operations,attribution_text,valid_from,valid_until,
    crs,geometry_format,feature_count,artifact_sha256,normalized_sha256,
    election_year,electoral_level,created_by_mandate_id
  ) VALUES (
    p_workspace_id,p_dataset_id,p_version_id,btrim(p_source_release),p_source_published_at,
    p_source_artifact_url,p_source_metadata_url,btrim(p_source_item_id_snapshot),
    btrim(p_producer_name_snapshot),btrim(p_steward_name_snapshot),btrim(p_source_portal_snapshot),
    p_retrieved_at,p_metadata_checked_at,btrim(p_license_identifier),p_license_url,p_reuse_status,
    p_permitted_operations,p_intended_operations,btrim(p_attribution_text),p_valid_from,p_valid_until,
    btrim(p_crs),p_geometry_format,p_feature_count,p_artifact_sha256,p_normalized_sha256,
    p_election_year,p_electoral_level,actor.mandate_id
  );
  INSERT INTO ayn_office.gis_dataset_decisions(
    workspace_id,dataset_id,version_id,decision_id,request_id,action,decision_no,request_payload,
    actor_mandate_id,actor_subject,reason_code
  ) VALUES (
    p_workspace_id,p_dataset_id,p_version_id,new_decision,p_request_id,'submitted',1,payload,
    actor.mandate_id,actor.actor_subject,btrim(p_reason_code)
  );
  RETURN QUERY SELECT 'submitted'::text,new_decision;
END;
$$;

CREATE FUNCTION gis_record_dataset_version_evidence(
  p_workspace_id text,p_dataset_id uuid,p_version_id uuid,p_evidence_id text,p_request_id uuid,
  p_evidence_kind text,p_evidence_uri text,p_evidence_sha256 text,p_notes text
) RETURNS TABLE(result text,evidence_id text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=pg_catalog,ayn_office,pg_temp
AS $$
DECLARE actor record; ver ayn_office.gis_dataset_versions%ROWTYPE;
  prior ayn_office.gis_dataset_version_evidence%ROWTYPE;
BEGIN
  SELECT * INTO actor FROM ayn_office.gis_require_registry_actor(p_workspace_id);
  IF p_request_id IS NULL OR p_dataset_id IS NULL OR p_version_id IS NULL
     OR p_evidence_id IS NULL OR length(btrim(p_evidence_id)) NOT BETWEEN 1 AND 180
     OR p_evidence_kind NOT IN ('license','permission','attribution','checksum','crs','topology','feature_codes','source_metadata')
     OR p_evidence_uri IS NULL OR (p_evidence_uri !~ '^https://' AND p_evidence_uri !~ '^urn:')
     OR (p_evidence_sha256 IS NOT NULL AND p_evidence_sha256 !~ '^[0-9a-f]{64}$')
     OR (p_notes IS NOT NULL AND length(p_notes)>1000) THEN
    RAISE EXCEPTION 'Invalid GIS evidence payload' USING ERRCODE='22023';
  END IF;

  PERFORM ayn_office.gis_lock_command_request(p_workspace_id,p_request_id);
  SELECT * INTO prior FROM ayn_office.gis_dataset_version_evidence e
  WHERE e.workspace_id=p_workspace_id AND e.request_id=p_request_id;
  IF FOUND THEN
    IF prior.dataset_id=p_dataset_id AND prior.version_id=p_version_id
       AND prior.evidence_id=btrim(p_evidence_id) AND prior.evidence_kind=p_evidence_kind
       AND prior.evidence_uri=p_evidence_uri AND prior.evidence_sha256 IS NOT DISTINCT FROM p_evidence_sha256
       AND prior.notes IS NOT DISTINCT FROM p_notes AND prior.captured_by_mandate_id=actor.mandate_id THEN
      RETURN QUERY SELECT 'replayed'::text,prior.evidence_id;
      RETURN;
    END IF;
    RAISE EXCEPTION 'Request ID already used with different payload' USING ERRCODE='23505';
  END IF;

  PERFORM 1 FROM ayn_office.gis_datasets d
  WHERE d.workspace_id=p_workspace_id AND d.dataset_id=p_dataset_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Dataset not found' USING ERRCODE='P0002'; END IF;
  SELECT * INTO ver FROM ayn_office.gis_dataset_versions v
  WHERE v.workspace_id=p_workspace_id AND v.dataset_id=p_dataset_id AND v.version_id=p_version_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Dataset version not found' USING ERRCODE='P0002'; END IF;
  IF NOT EXISTS (SELECT 1 FROM ayn_office.gis_dataset_decisions d
    WHERE d.workspace_id=p_workspace_id AND d.dataset_id=p_dataset_id
      AND d.version_id=p_version_id AND d.action='submitted' AND d.decision_no=1)
     OR EXISTS (SELECT 1 FROM ayn_office.gis_dataset_decisions d
       WHERE d.workspace_id=p_workspace_id AND d.dataset_id=p_dataset_id
         AND d.version_id=p_version_id AND d.decision_no=2) THEN
    RAISE EXCEPTION 'Evidence ledger is closed for this version' USING ERRCODE='55000';
  END IF;

  INSERT INTO ayn_office.gis_dataset_version_evidence(
    workspace_id,dataset_id,version_id,evidence_id,request_id,evidence_kind,
    evidence_uri,evidence_sha256,captured_at,captured_by_mandate_id,notes
  ) VALUES (
    p_workspace_id,p_dataset_id,p_version_id,btrim(p_evidence_id),p_request_id,p_evidence_kind,
    p_evidence_uri,p_evidence_sha256,statement_timestamp(),actor.mandate_id,p_notes
  );
  RETURN QUERY SELECT 'recorded'::text,btrim(p_evidence_id);
END;
$$;

CREATE FUNCTION gis_decide_dataset_version(
  p_workspace_id text,p_dataset_id uuid,p_version_id uuid,p_request_id uuid,
  p_action text,p_reason_code text,p_evidence_refs jsonb DEFAULT '{}'::jsonb
) RETURNS TABLE(result text,decision_id uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=pg_catalog,ayn_office,pg_temp
AS $$
DECLARE actor record; ver ayn_office.gis_dataset_versions%ROWTYPE;
  latest ayn_office.gis_dataset_decisions%ROWTYPE; prior ayn_office.gis_dataset_decisions%ROWTYPE;
  new_decision uuid:=gen_random_uuid(); payload jsonb;
BEGIN
  SELECT * INTO actor FROM ayn_office.gis_require_registry_actor(p_workspace_id);
  IF p_action NOT IN ('returned','approved_for_uat','rejected') OR p_request_id IS NULL
     OR p_dataset_id IS NULL OR p_version_id IS NULL
     OR p_reason_code IS NULL OR length(btrim(p_reason_code)) NOT BETWEEN 1 AND 80
     OR p_evidence_refs IS NULL OR jsonb_typeof(p_evidence_refs)<>'object' THEN
    RAISE EXCEPTION 'Invalid GIS decision payload' USING ERRCODE='22023';
  END IF;
  payload:=jsonb_build_object('action',p_action,'reason_code',btrim(p_reason_code),'evidence_refs',p_evidence_refs);
  PERFORM ayn_office.gis_lock_command_request(p_workspace_id,p_request_id);
  SELECT * INTO prior FROM ayn_office.gis_dataset_decisions d
  WHERE d.workspace_id=p_workspace_id AND d.request_id=p_request_id;
  IF FOUND THEN
    IF prior.dataset_id=p_dataset_id AND prior.version_id=p_version_id AND prior.action=p_action
       AND prior.actor_mandate_id=actor.mandate_id AND prior.actor_subject=actor.actor_subject
       AND prior.request_payload=payload THEN
      RETURN QUERY SELECT 'replayed'::text,prior.decision_id;
      RETURN;
    END IF;
    RAISE EXCEPTION 'Request ID already used with different payload' USING ERRCODE='23505';
  END IF;

  PERFORM 1 FROM ayn_office.gis_datasets d
  WHERE d.workspace_id=p_workspace_id AND d.dataset_id=p_dataset_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Dataset not found' USING ERRCODE='P0002'; END IF;
  IF EXISTS (SELECT 1 FROM ayn_office.gis_dataset_decisions d
    WHERE d.workspace_id=p_workspace_id AND d.dataset_id=p_dataset_id AND d.action='archived') THEN
    RAISE EXCEPTION 'Dataset archived' USING ERRCODE='55000';
  END IF;
  SELECT * INTO ver FROM ayn_office.gis_dataset_versions v
  WHERE v.workspace_id=p_workspace_id AND v.dataset_id=p_dataset_id AND v.version_id=p_version_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Dataset version not found' USING ERRCODE='P0002'; END IF;
  SELECT * INTO latest FROM ayn_office.gis_dataset_decisions d
  WHERE d.workspace_id=p_workspace_id AND d.dataset_id=p_dataset_id AND d.version_id=p_version_id
  ORDER BY d.decision_no DESC LIMIT 1;
  IF NOT FOUND OR latest.action<>'submitted' OR latest.decision_no<>1 THEN
    RAISE EXCEPTION 'Only a submitted version can receive a decision' USING ERRCODE='55000';
  END IF;

  IF p_action='approved_for_uat' THEN
    IF ver.reuse_status NOT IN ('permission_granted','open_license_verified')
       OR cardinality(ver.intended_operations)=0
       OR NOT (ver.intended_operations <@ ver.permitted_operations)
       OR (SELECT count(*) FROM jsonb_object_keys(p_evidence_refs))<>8
       OR NOT (p_evidence_refs ?& ARRAY['license','permission','attribution','checksum','crs','topology','feature_codes','source_metadata']) THEN
      RAISE EXCEPTION 'Reuse permission or evidence set incomplete' USING ERRCODE='22023';
    END IF;
    IF EXISTS (
      SELECT 1 FROM jsonb_each_text(p_evidence_refs) e(kind,evidence_id)
      LEFT JOIN ayn_office.gis_dataset_version_evidence ev
        ON ev.workspace_id=p_workspace_id AND ev.dataset_id=p_dataset_id
       AND ev.version_id=p_version_id AND ev.evidence_id=e.evidence_id
       AND ev.evidence_kind=e.kind
      WHERE ev.evidence_id IS NULL
    ) THEN
      RAISE EXCEPTION 'Evidence reference is not bound to this version and kind' USING ERRCODE='22023';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM jsonb_each_text(p_evidence_refs) e(kind,evidence_id)
      JOIN ayn_office.gis_dataset_version_evidence ev
        ON ev.workspace_id=p_workspace_id AND ev.dataset_id=p_dataset_id
       AND ev.version_id=p_version_id AND ev.evidence_id=e.evidence_id
      WHERE e.kind='checksum' AND ev.evidence_sha256=ver.artifact_sha256
    ) THEN
      RAISE EXCEPTION 'Checksum evidence does not match source artifact' USING ERRCODE='22023';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM jsonb_each_text(p_evidence_refs) e(kind,evidence_id)
      JOIN ayn_office.gis_dataset_version_evidence ev
        ON ev.workspace_id=p_workspace_id AND ev.dataset_id=p_dataset_id
       AND ev.version_id=p_version_id AND ev.evidence_id=e.evidence_id
      WHERE e.kind='license' AND ev.evidence_uri=ver.license_url
    ) OR NOT EXISTS (
      SELECT 1 FROM jsonb_each_text(p_evidence_refs) e(kind,evidence_id)
      JOIN ayn_office.gis_dataset_version_evidence ev
        ON ev.workspace_id=p_workspace_id AND ev.dataset_id=p_dataset_id
       AND ev.version_id=p_version_id AND ev.evidence_id=e.evidence_id
      WHERE e.kind='source_metadata' AND ev.evidence_uri=ver.source_metadata_url
    ) THEN
      RAISE EXCEPTION 'License or source metadata evidence URL mismatch' USING ERRCODE='22023';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM jsonb_each_text(p_evidence_refs) e(kind,evidence_id)
      JOIN ayn_office.gis_dataset_version_evidence ev
        ON ev.workspace_id=p_workspace_id AND ev.dataset_id=p_dataset_id
       AND ev.version_id=p_version_id AND ev.evidence_id=e.evidence_id
      WHERE e.kind='permission' AND ev.evidence_sha256 IS NOT NULL
    ) THEN
      RAISE EXCEPTION 'Permission evidence must have a captured artifact checksum' USING ERRCODE='22023';
    END IF;
    IF ver.source_artifact_url !~ '^https://' OR ver.source_metadata_url !~ '^https://'
       OR ver.attribution_text IS NULL OR length(btrim(ver.attribution_text))=0 THEN
      RAISE EXCEPTION 'Source provenance incomplete' USING ERRCODE='22023';
    END IF;
  ELSIF p_evidence_refs<>'{}'::jsonb THEN
    RAISE EXCEPTION 'Evidence references are only accepted for approval' USING ERRCODE='22023';
  END IF;

  INSERT INTO ayn_office.gis_dataset_decisions(
    workspace_id,dataset_id,version_id,decision_id,request_id,action,decision_no,
    request_payload,actor_mandate_id,actor_subject,reason_code,evidence_refs
  ) VALUES (
    p_workspace_id,p_dataset_id,p_version_id,new_decision,p_request_id,p_action,2,
    payload,actor.mandate_id,actor.actor_subject,btrim(p_reason_code),p_evidence_refs
  );
  RETURN QUERY SELECT p_action,new_decision;
END;
$$;

CREATE FUNCTION gis_archive_dataset(
  p_workspace_id text,p_dataset_id uuid,p_request_id uuid,p_reason_code text
) RETURNS TABLE(result text,decision_id uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=pg_catalog,ayn_office,pg_temp
AS $$
DECLARE actor record; prior ayn_office.gis_dataset_decisions%ROWTYPE; new_decision uuid:=gen_random_uuid();
  payload jsonb;
BEGIN
  SELECT * INTO actor FROM ayn_office.gis_require_registry_actor(p_workspace_id);
  IF p_request_id IS NULL OR p_dataset_id IS NULL
     OR p_reason_code IS NULL OR length(btrim(p_reason_code)) NOT BETWEEN 1 AND 80 THEN
    RAISE EXCEPTION 'Invalid GIS archive request' USING ERRCODE='22023';
  END IF;
  payload:=jsonb_build_object('action','archived','reason_code',btrim(p_reason_code));
  PERFORM ayn_office.gis_lock_command_request(p_workspace_id,p_request_id);
  SELECT * INTO prior FROM ayn_office.gis_dataset_decisions d
  WHERE d.workspace_id=p_workspace_id AND d.request_id=p_request_id;
  IF FOUND THEN
    IF prior.dataset_id=p_dataset_id AND prior.version_id IS NULL AND prior.action='archived'
       AND prior.actor_mandate_id=actor.mandate_id AND prior.actor_subject=actor.actor_subject
       AND prior.request_payload=payload THEN
      RETURN QUERY SELECT 'replayed'::text,prior.decision_id;
      RETURN;
    END IF;
    RAISE EXCEPTION 'Request ID already used with different payload' USING ERRCODE='23505';
  END IF;
  PERFORM 1 FROM ayn_office.gis_datasets d
  WHERE d.workspace_id=p_workspace_id AND d.dataset_id=p_dataset_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Dataset not found' USING ERRCODE='P0002'; END IF;
  IF EXISTS (SELECT 1 FROM ayn_office.gis_dataset_decisions d
    WHERE d.workspace_id=p_workspace_id AND d.dataset_id=p_dataset_id AND d.action='archived') THEN
    RAISE EXCEPTION 'Dataset already archived' USING ERRCODE='55000';
  END IF;
  -- Do not strand an unresolved version: decisions are blocked after archival.
  IF EXISTS (
    SELECT 1 FROM ayn_office.gis_dataset_decisions submitted
    WHERE submitted.workspace_id=p_workspace_id AND submitted.dataset_id=p_dataset_id
      AND submitted.action='submitted' AND submitted.decision_no=1
      AND NOT EXISTS (
        SELECT 1 FROM ayn_office.gis_dataset_decisions terminal
        WHERE terminal.workspace_id=submitted.workspace_id
          AND terminal.dataset_id=submitted.dataset_id
          AND terminal.version_id=submitted.version_id
          AND terminal.decision_no=2
      )
  ) THEN
    RAISE EXCEPTION 'Cannot archive dataset with a pending version decision' USING ERRCODE='55000';
  END IF;
  INSERT INTO ayn_office.gis_dataset_decisions(
    workspace_id,dataset_id,version_id,decision_id,request_id,action,decision_no,
    request_payload,actor_mandate_id,actor_subject,reason_code
  ) VALUES (
    p_workspace_id,p_dataset_id,NULL,new_decision,p_request_id,'archived',NULL,
    payload,actor.mandate_id,actor.actor_subject,btrim(p_reason_code)
  );
  RETURN QUERY SELECT 'archived'::text,new_decision;
END;
$$;

-- Exact-target lookup runs under a separate non-login owner with a narrowly
-- scoped RLS policy. It never exposes a workspace-wide mandate listing.
CREATE FUNCTION gis_lookup_exact_target_chain(
  p_workspace_id text,
  p_target_mandate_id text
) RETURNS TABLE (
  target_mandate_id text,
  target_subject text,
  target_role text,
  parent_mandate_id text,
  delegation_depth integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=pg_catalog,ayn_office,pg_temp
SET row_security=on
AS $$
DECLARE
  actor record;
  current_mandate record;
  child_mandate record;
  has_child boolean:=false;
  current_id text;
  initial_target_subject text;
  initial_target_role text;
  initial_target_parent text;
  chain_ids text[]:=ARRAY[]::text[];
  depth integer:=0;
  target_found boolean;
BEGIN
  IF p_workspace_id IS NULL OR length(btrim(p_workspace_id))=0
     OR p_target_mandate_id IS NULL OR length(btrim(p_target_mandate_id))=0 THEN
    RAISE EXCEPTION 'GIS target mandate required' USING ERRCODE='22023';
  END IF;

  -- The caller must already hold the workspace lock via
  -- gis_require_registry_actor(); that serializes every mandate mutation.
  SELECT a.id,a.subject,a.workspace_id,a.role,a.event_id,a.division_id
    INTO actor
  FROM ayn_office.staging_actor(true) a
  WHERE a.workspace_id=p_workspace_id
    AND a.role IN ('owner','assistant')
    AND a.event_id IS NULL AND a.division_id IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'GIS registry access denied' USING ERRCODE='42501';
  END IF;

  current_id:=p_target_mandate_id;
  LOOP
    IF current_id=ANY(chain_ids) OR depth>=16 THEN
      RAISE EXCEPTION 'GIS target delegation chain invalid' USING ERRCODE='42501';
    END IF;
    chain_ids:=array_append(chain_ids,current_id);
    depth:=depth+1;

    -- One exact ID is exposed to the target-lookup RLS policy at a time.
    PERFORM set_config('ayn.gis_target_mandate_id',current_id,true);
    PERFORM set_config('ayn.gis_target_workspace_id',p_workspace_id,true);
    PERFORM set_config('ayn.gis_target_lookup','1',true);
    SELECT m.id,m.subject,m.workspace_id,m.event_id,m.division_id,m.role,
           m.parent_id,m.starts_at,m.expires_at,m.revoked_at
      INTO current_mandate
    FROM ayn_office.mandates m
    WHERE m.id=current_id AND m.workspace_id=p_workspace_id
    FOR UPDATE;
    target_found:=FOUND;
    IF depth=1 AND target_found THEN
      initial_target_subject:=current_mandate.subject;
      initial_target_role:=current_mandate.role;
      initial_target_parent:=current_mandate.parent_id;
    END IF;
    PERFORM set_config('ayn.gis_target_mandate_id','',true);
    PERFORM set_config('ayn.gis_target_workspace_id','',true);
    PERFORM set_config('ayn.gis_target_lookup','',true);

    IF NOT target_found
       OR current_mandate.revoked_at IS NOT NULL
       OR current_mandate.starts_at>ayn_office.epoch_seconds()
       OR current_mandate.expires_at<=ayn_office.epoch_seconds() THEN
      RAISE EXCEPTION 'GIS target mandate unavailable' USING ERRCODE='42501';
    END IF;

    IF has_child THEN
      IF child_mandate.expires_at>current_mandate.expires_at
         OR (current_mandate.event_id IS NOT NULL
             AND child_mandate.event_id IS DISTINCT FROM current_mandate.event_id)
         OR (current_mandate.division_id IS NOT NULL
             AND child_mandate.division_id IS DISTINCT FROM current_mandate.division_id)
         OR NOT EXISTS (
           SELECT 1 FROM ayn_office.access_delegation_rules r
           WHERE r.parent_role=current_mandate.role
             AND r.child_role=child_mandate.role
             AND r.scope_kind=CASE
               WHEN current_mandate.event_id IS NULL
                 AND current_mandate.division_id IS NULL
                 AND child_mandate.event_id IS NULL
                 AND child_mandate.division_id IS NULL THEN 'workspace'
               WHEN current_mandate.event_id IS NULL
                 AND current_mandate.division_id IS NULL
                 AND child_mandate.event_id IS NOT NULL
                 AND child_mandate.division_id IS NULL THEN 'event'
               WHEN current_mandate.event_id IS NOT NULL
                 AND current_mandate.division_id IS NULL
                 AND child_mandate.event_id IS NOT DISTINCT FROM current_mandate.event_id
                 AND child_mandate.division_id IS NOT NULL THEN 'division'
               WHEN current_mandate.division_id IS NOT NULL
                 AND child_mandate.event_id IS NOT DISTINCT FROM current_mandate.event_id
                 AND child_mandate.division_id IS NOT DISTINCT FROM current_mandate.division_id THEN 'inherit'
               ELSE 'invalid'
             END
         ) THEN
        RAISE EXCEPTION 'GIS target delegation chain inactive' USING ERRCODE='42501';
      END IF;
    END IF;

    IF current_mandate.parent_id IS NULL THEN
      IF current_mandate.role<>'owner'
         OR current_mandate.event_id IS NOT NULL
         OR current_mandate.division_id IS NOT NULL THEN
        RAISE EXCEPTION 'GIS target delegation root invalid' USING ERRCODE='42501';
      END IF;
      EXIT;
    END IF;

    child_mandate:=current_mandate;
    has_child:=true;
    current_id:=current_mandate.parent_id;
  END LOOP;

  -- Revalidate the selected actor after the entire target chain is locked.
  IF NOT EXISTS (
    SELECT 1 FROM ayn_office.staging_actor(true) a
    WHERE a.id=actor.id AND a.subject=actor.subject
      AND a.workspace_id=p_workspace_id
      AND a.role IN ('owner','assistant')
      AND a.event_id IS NULL AND a.division_id IS NULL
  ) THEN
    RAISE EXCEPTION 'GIS registry access denied' USING ERRCODE='42501';
  END IF;

  target_mandate_id:=p_target_mandate_id;
  target_subject:=initial_target_subject;
  target_role:=initial_target_role;
  parent_mandate_id:=initial_target_parent;
  delegation_depth:=depth-1;
  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION gis_lookup_exact_target_chain(text,text) FROM PUBLIC;

CREATE FUNCTION gis_require_registry_actor_pair(
  p_workspace_id text,
  p_target_mandate_id text
) RETURNS TABLE(mandate_id text, actor_subject text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=pg_catalog,ayn_office,pg_temp
AS $$
DECLARE candidate record; target record;
BEGIN
  SELECT a.id,a.subject INTO candidate
  FROM ayn_office.staging_actor(true) a
  WHERE a.workspace_id=p_workspace_id
    AND a.role IN ('owner','assistant')
    AND a.event_id IS NULL AND a.division_id IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'GIS registry access denied' USING ERRCODE='42501'; END IF;

  -- This private primitive exposes/locks the exact target and its delegation
  -- ancestry under a dedicated RLS policy, never through the GIS definer role.
  SELECT * INTO target
  FROM ayn_office.gis_lookup_exact_target_chain(p_workspace_id,p_target_mandate_id);
  IF NOT FOUND THEN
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

REVOKE ALL ON FUNCTION
  gis_require_registry_actor(text),gis_require_registry_actor_pair(text,text),gis_lock_command_request(text,uuid),
  gis_create_dataset(text,uuid,text,text,text,text,text,text,text),
  gis_submit_dataset_version(text,uuid,uuid,uuid,text,date,text,text,text,text,text,text,timestamptz,timestamptz,text,text,text,text[],text[],text,date,date,text,text,integer,text,text,integer,text,text),
  gis_record_dataset_version_evidence(text,uuid,uuid,text,uuid,text,text,text,text),
  gis_decide_dataset_version(text,uuid,uuid,uuid,text,text,jsonb),
  gis_archive_dataset(text,uuid,uuid,text)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION
  gis_create_dataset(text,uuid,text,text,text,text,text,text,text),
  gis_submit_dataset_version(text,uuid,uuid,uuid,text,date,text,text,text,text,text,text,timestamptz,timestamptz,text,text,text,text[],text[],text,date,date,text,text,integer,text,text,integer,text,text),
  gis_record_dataset_version_evidence(text,uuid,uuid,text,uuid,text,text,text,text),
  gis_decide_dataset_version(text,uuid,uuid,uuid,text,text,jsonb),
  gis_archive_dataset(text,uuid,uuid,text)
TO ayn_staging_iam_agenda;

COMMIT;

-- Required next gates: parse/install and acceptance tests on disposable PostgreSQL 17.12.
-- Do not apply to staging or production. Scope grant/revoke commands remain a separate package.
