-- GIS Registry V3 migration 0060 — registry schema, command layer and scope commands.
-- Source sections (one transaction): gis_registry_v3_schema, gis_registry_v3_commands, gis_migration_a_registry_scope_commands_v1.
-- Grouped because each later section depends on objects the earlier one creates and none of them transfers ownership.
-- Ownership of these functions moves to dedicated NOLOGIN roles only in 0063.
-- No geometry, PostGIS extension, external data import, or production scope. Feature allowlists stay rejected.
-- Run as the project's non-superuser migration role (Supabase `postgres`); see tests/postgres/gis-registry-v3-nonsuperuser-run.sh.
BEGIN;

-- >>> SECTION schema (from gis_registry_v3_schema.sql)
-- | Registry schema and invariants (migration 0060, section 1).
-- | No geometry storage, PostGIS, or external data in this section.
-- | No geometry, PostGIS extension, external data import, or production scope.
SET LOCAL search_path = ayn_office, pg_catalog;

-- Dataset identity is immutable metadata. Archival is an append-only decision,
-- not an UPDATE to this row.
CREATE TABLE gis_datasets (
  workspace_id text NOT NULL REFERENCES workspaces(id),
  dataset_id uuid NOT NULL,
  dataset_kind text NOT NULL CHECK (dataset_kind IN ('administrative_boundary','electoral_district_boundary')),
  producer_name text NOT NULL CHECK (length(btrim(producer_name)) BETWEEN 1 AND 180),
  steward_name text NOT NULL CHECK (length(btrim(steward_name)) BETWEEN 1 AND 180),
  source_portal text NOT NULL CHECK (length(btrim(source_portal)) BETWEEN 1 AND 180),
  source_item_id text NOT NULL CHECK (length(btrim(source_item_id)) BETWEEN 1 AND 240),
  jurisdiction_code text NOT NULL CHECK (jurisdiction_code = 'ID-JK'),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 180),
  source_url text NOT NULL CHECK (source_url ~ '^https://'),
  created_by_mandate_id text NOT NULL REFERENCES mandates(id),
  created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  PRIMARY KEY (workspace_id,dataset_id)
);

-- Version facts are immutable. Lifecycle state is derived from the append-only
-- decision stream; there is intentionally no mutable status column.
CREATE TABLE gis_dataset_versions (
  workspace_id text NOT NULL,
  dataset_id uuid NOT NULL,
  version_id uuid NOT NULL,
  source_release text NOT NULL CHECK (length(btrim(source_release)) BETWEEN 1 AND 120),
  source_published_at date,
  source_artifact_url text NOT NULL CHECK (source_artifact_url ~ '^https://'),
  source_metadata_url text NOT NULL CHECK (source_metadata_url ~ '^https://'),
  source_item_id_snapshot text NOT NULL CHECK (length(btrim(source_item_id_snapshot)) BETWEEN 1 AND 240),
  producer_name_snapshot text NOT NULL CHECK (length(btrim(producer_name_snapshot)) BETWEEN 1 AND 180),
  steward_name_snapshot text NOT NULL CHECK (length(btrim(steward_name_snapshot)) BETWEEN 1 AND 180),
  source_portal_snapshot text NOT NULL CHECK (length(btrim(source_portal_snapshot)) BETWEEN 1 AND 180),
  retrieved_at timestamptz NOT NULL,
  metadata_checked_at timestamptz NOT NULL,
  license_identifier text NOT NULL CHECK (length(btrim(license_identifier)) BETWEEN 1 AND 180),
  license_url text NOT NULL CHECK (license_url ~ '^https://'),
  reuse_status text NOT NULL CHECK (reuse_status IN ('unknown','permission_required','permission_requested','permission_granted','open_license_verified','prohibited')),
  permitted_operations text[] NOT NULL CHECK (permitted_operations <@ ARRAY['view_service','query_service','download','store_copy','transform','redistribute','commercial_use']::text[]),
  intended_operations text[] NOT NULL CHECK (cardinality(intended_operations)>0 AND intended_operations <@ ARRAY['view_service','query_service','download','store_copy','transform','redistribute','commercial_use']::text[]),
  attribution_text text NOT NULL CHECK (length(btrim(attribution_text)) BETWEEN 1 AND 1000),
  valid_from date NOT NULL,
  valid_until date,
  crs text NOT NULL CHECK (length(btrim(crs)) BETWEEN 1 AND 80),
  geometry_format text NOT NULL CHECK (geometry_format IN ('GeoJSON','GPKG','Shapefile','other_reviewed')),
  feature_count integer CHECK (feature_count IS NULL OR feature_count >= 0),
  artifact_sha256 text NOT NULL CHECK (artifact_sha256 ~ '^[0-9a-f]{64}$'),
  normalized_sha256 text CHECK (normalized_sha256 IS NULL OR normalized_sha256 ~ '^[0-9a-f]{64}$'),
  election_year integer,
  electoral_level text CHECK (electoral_level IS NULL OR electoral_level IN ('DPRD_PROVINSI','DPRD_KAB_KOTA','DPR_RI')),
  created_by_mandate_id text NOT NULL REFERENCES mandates(id),
  created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  PRIMARY KEY (workspace_id,dataset_id,version_id),
  FOREIGN KEY (workspace_id,dataset_id) REFERENCES gis_datasets(workspace_id,dataset_id),
  CHECK (valid_until IS NULL OR valid_until > valid_from),
  CHECK ((election_year IS NULL AND electoral_level IS NULL)
      OR (election_year BETWEEN 1950 AND 2100 AND electoral_level IS NOT NULL))
);

-- Version-bound evidence ledger. Evidence is immutable and scoped to one version.
CREATE TABLE gis_dataset_version_evidence (
  workspace_id text NOT NULL,
  dataset_id uuid NOT NULL,
  version_id uuid NOT NULL,
  evidence_id text NOT NULL CHECK (length(btrim(evidence_id)) BETWEEN 1 AND 180),
  request_id uuid NOT NULL,
  evidence_kind text NOT NULL CHECK (evidence_kind IN ('license','permission','attribution','checksum','crs','topology','feature_codes','source_metadata')),
  evidence_uri text NOT NULL CHECK (evidence_uri ~ '^https://' OR evidence_uri ~ '^urn:'),
  evidence_sha256 text CHECK (evidence_sha256 IS NULL OR (length(evidence_sha256)=64 AND evidence_sha256 !~ '[^0-9a-f]')),
  captured_at timestamptz NOT NULL,
  captured_by_mandate_id text NOT NULL REFERENCES mandates(id),
  notes text CHECK (notes IS NULL OR length(notes) <= 1000),
  PRIMARY KEY (workspace_id,dataset_id,version_id,evidence_id),
  UNIQUE (workspace_id,request_id),
  FOREIGN KEY (workspace_id,dataset_id,version_id) REFERENCES gis_dataset_versions(workspace_id,dataset_id,version_id)
);
CREATE TABLE gis_dataset_decisions (
  workspace_id text NOT NULL,
  dataset_id uuid NOT NULL,
  version_id uuid,
  decision_id uuid NOT NULL,
  request_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('submitted','returned','approved_for_uat','rejected','archived')),
  decision_no integer,
  request_payload jsonb NOT NULL CHECK (jsonb_typeof(request_payload)='object'),
  actor_mandate_id text NOT NULL REFERENCES mandates(id),
  actor_subject text NOT NULL REFERENCES identities(subject),
  reason_code text NOT NULL CHECK (length(btrim(reason_code)) BETWEEN 1 AND 80),
  evidence_refs jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(evidence_refs)='object'),
  occurred_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  PRIMARY KEY (workspace_id,decision_id),
  UNIQUE (workspace_id,request_id),
  FOREIGN KEY (workspace_id,dataset_id) REFERENCES gis_datasets(workspace_id,dataset_id),
  FOREIGN KEY (workspace_id,dataset_id,version_id)
    REFERENCES gis_dataset_versions(workspace_id,dataset_id,version_id),
  CHECK (
    (action='archived' AND version_id IS NULL AND decision_no IS NULL)
    OR (action='submitted' AND version_id IS NOT NULL AND decision_no=1)
    OR (action IN ('returned','approved_for_uat','rejected') AND version_id IS NOT NULL AND decision_no=2)
  ),
  CHECK (action<>'approved_for_uat' OR
    (evidence_refs ?& ARRAY['license','permission','attribution','checksum','crs','topology','feature_codes','source_metadata']
      AND evidence_refs - ARRAY['license','permission','attribution','checksum','crs','topology','feature_codes','source_metadata'] = '{}'::jsonb))
);
CREATE UNIQUE INDEX gis_dataset_decision_sequence_uq
  ON gis_dataset_decisions(workspace_id,dataset_id,version_id,decision_no)
  WHERE version_id IS NOT NULL;

-- Scope history is an event stream. A revoke points to the original grant;
-- neither event is updated or deleted. Feature allowlists stay disabled until
-- an approved version has a validated feature-code inventory.
CREATE TABLE gis_mandate_dataset_scope_events (
  workspace_id text NOT NULL,
  event_id uuid NOT NULL,
  request_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('granted','revoked')),
  target_mandate_id text NOT NULL REFERENCES mandates(id),
  dataset_id uuid NOT NULL,
  version_id uuid NOT NULL,
  grant_event_id uuid,
  scope_kind text NOT NULL CHECK (scope_kind IN ('all_features','feature_allowlist')),
  feature_codes text[] NOT NULL DEFAULT '{}',
  actor_mandate_id text NOT NULL REFERENCES mandates(id),
  actor_subject text NOT NULL REFERENCES identities(subject),
  reason_code text NOT NULL CHECK (length(btrim(reason_code)) BETWEEN 1 AND 80),
  occurred_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  PRIMARY KEY (workspace_id,event_id),
  UNIQUE (workspace_id,request_id),
  FOREIGN KEY (workspace_id,dataset_id,version_id)
    REFERENCES gis_dataset_versions(workspace_id,dataset_id,version_id),
  FOREIGN KEY (workspace_id,grant_event_id)
    REFERENCES gis_mandate_dataset_scope_events(workspace_id,event_id),
  CHECK ((scope_kind='all_features' AND cardinality(feature_codes)=0)
      OR (scope_kind='feature_allowlist' AND cardinality(feature_codes)>0)),
  CHECK ((action='granted' AND grant_event_id IS NULL)
      OR (action='revoked' AND grant_event_id IS NOT NULL))
);
CREATE UNIQUE INDEX gis_scope_single_revoke_uq
  ON gis_mandate_dataset_scope_events(workspace_id,grant_event_id)
  WHERE action='revoked';

-- No geometry storage is introduced by this migration.

-- Database-enforced workspace + actor checks. Existing mandates(id) remains the
-- only mandate key; no unsupported composite FK is assumed.
CREATE FUNCTION gis_assert_mandate_workspace(
  target_workspace text,
  target_mandate text,
  expected_subject text DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, ayn_office, pg_temp
AS $$
DECLARE mandate_workspace text; mandate_subject text;
BEGIN
  SELECT m.workspace_id,m.subject INTO mandate_workspace,mandate_subject
  FROM ayn_office.mandates m
  WHERE m.id=target_mandate
  FOR UPDATE;
  IF NOT FOUND OR mandate_workspace IS DISTINCT FROM target_workspace
     OR (expected_subject IS NOT NULL AND mandate_subject IS DISTINCT FROM expected_subject) THEN
    RAISE EXCEPTION 'GIS mandate scope invalid' USING ERRCODE='42501';
  END IF;
END;
$$;



CREATE FUNCTION gis_registry_insert_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, ayn_office, pg_temp
AS $$
DECLARE actor_found boolean := false;
BEGIN
  IF TG_TABLE_NAME='gis_datasets' THEN
    PERFORM ayn_office.gis_assert_mandate_workspace(NEW.workspace_id,NEW.created_by_mandate_id);
    SELECT EXISTS (SELECT 1 FROM ayn_office.staging_actor(true) a
      WHERE a.workspace_id=NEW.workspace_id AND a.id=NEW.created_by_mandate_id
        AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL)
      INTO actor_found;
  ELSIF TG_TABLE_NAME='gis_dataset_versions' THEN
    PERFORM ayn_office.gis_assert_mandate_workspace(NEW.workspace_id,NEW.created_by_mandate_id);
    SELECT EXISTS (SELECT 1 FROM ayn_office.staging_actor(true) a
      WHERE a.workspace_id=NEW.workspace_id AND a.id=NEW.created_by_mandate_id
        AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL)
      INTO actor_found;
  ELSIF TG_TABLE_NAME='gis_dataset_version_evidence' THEN
    PERFORM ayn_office.gis_assert_mandate_workspace(NEW.workspace_id,NEW.captured_by_mandate_id);
    SELECT EXISTS (SELECT 1 FROM ayn_office.staging_actor(true) a WHERE a.workspace_id=NEW.workspace_id AND a.id=NEW.captured_by_mandate_id AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL) INTO actor_found;
  ELSIF TG_TABLE_NAME='gis_dataset_decisions' THEN
    PERFORM ayn_office.gis_assert_mandate_workspace(NEW.workspace_id,NEW.actor_mandate_id,NEW.actor_subject);
    SELECT EXISTS (SELECT 1 FROM ayn_office.staging_actor(true) a
      WHERE a.workspace_id=NEW.workspace_id AND a.id=NEW.actor_mandate_id
        AND a.subject=NEW.actor_subject
        AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL)
      INTO actor_found;
  ELSIF TG_TABLE_NAME='gis_mandate_dataset_scope_events' THEN
    PERFORM ayn_office.gis_assert_mandate_workspace(NEW.workspace_id,NEW.actor_mandate_id,NEW.actor_subject);
    -- The command has already validated the exact target chain. Revalidate through
    -- the isolated target-lookup definer; the registry definer's subject-scoped
    -- mandates policy must not be widened for cross-subject targets.
    PERFORM 1 FROM ayn_office.gis_lookup_exact_target_chain(
      NEW.workspace_id,NEW.target_mandate_id
    );
    IF NOT FOUND THEN
      RAISE EXCEPTION 'GIS target mandate unavailable' USING ERRCODE='42501';
    END IF;
    SELECT EXISTS (SELECT 1 FROM ayn_office.staging_actor(true) a
      WHERE a.workspace_id=NEW.workspace_id AND a.id=NEW.actor_mandate_id
        AND a.subject=NEW.actor_subject
        AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL)
      INTO actor_found;
  END IF;
  IF NOT actor_found THEN
    RAISE EXCEPTION 'GIS registry actor invalid' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER gis_datasets_insert_guard
BEFORE INSERT ON gis_datasets
FOR EACH ROW EXECUTE FUNCTION gis_registry_insert_guard();
CREATE TRIGGER gis_dataset_versions_insert_guard
BEFORE INSERT ON gis_dataset_versions
FOR EACH ROW EXECUTE FUNCTION gis_registry_insert_guard();
CREATE TRIGGER gis_dataset_decisions_insert_guard
BEFORE INSERT ON gis_dataset_decisions
FOR EACH ROW EXECUTE FUNCTION gis_registry_insert_guard();
CREATE TRIGGER gis_dataset_evidence_insert_guard
BEFORE INSERT ON gis_dataset_version_evidence
FOR EACH ROW EXECUTE FUNCTION gis_registry_insert_guard();
CREATE TRIGGER gis_scope_events_insert_guard
BEFORE INSERT ON gis_mandate_dataset_scope_events
FOR EACH ROW EXECUTE FUNCTION gis_registry_insert_guard();

-- Append-only enforcement for version, decision, and scope-event history.
CREATE FUNCTION gis_reject_history_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, ayn_office
AS $$
BEGIN
  RAISE EXCEPTION 'GIS history is append-only' USING ERRCODE='55000';
END;
$$;
CREATE TRIGGER gis_dataset_versions_immutable
BEFORE UPDATE OR DELETE ON gis_dataset_versions
FOR EACH ROW EXECUTE FUNCTION gis_reject_history_mutation();
CREATE TRIGGER gis_dataset_evidence_immutable
BEFORE UPDATE OR DELETE ON gis_dataset_version_evidence
FOR EACH ROW EXECUTE FUNCTION gis_reject_history_mutation();
CREATE TRIGGER gis_dataset_decisions_immutable
BEFORE UPDATE OR DELETE ON gis_dataset_decisions
FOR EACH ROW EXECUTE FUNCTION gis_reject_history_mutation();
CREATE TRIGGER gis_scope_events_immutable
BEFORE UPDATE OR DELETE ON gis_mandate_dataset_scope_events
FOR EACH ROW EXECUTE FUNCTION gis_reject_history_mutation();
CREATE TRIGGER gis_datasets_immutable
BEFORE UPDATE OR DELETE ON gis_datasets
FOR EACH ROW EXECUTE FUNCTION gis_reject_history_mutation();

ALTER TABLE gis_datasets ENABLE ROW LEVEL SECURITY;
ALTER TABLE gis_dataset_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE gis_dataset_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE gis_dataset_version_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE gis_mandate_dataset_scope_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON gis_datasets, gis_dataset_versions, gis_dataset_decisions,
  gis_mandate_dataset_scope_events, gis_dataset_version_evidence FROM PUBLIC;
-- Trigger execution runs as the trigger function owner. Keep the assertion
-- helpers private: direct application EXECUTE would expose an arbitrary
-- mandate/workspace existence check and row-lock primitive.
REVOKE ALL ON FUNCTION gis_assert_mandate_workspace(text,text,text),
  gis_registry_insert_guard(),gis_reject_history_mutation()
  FROM PUBLIC, ayn_staging_iam_agenda;

GRANT SELECT ON gis_datasets, gis_dataset_versions, gis_dataset_decisions,
  gis_mandate_dataset_scope_events, gis_dataset_version_evidence TO ayn_staging_iam_agenda;

-- Direct registry metadata is governance-only. A delegated assistant may
-- receive a version-bound feature grant, but that grant does not expose the
-- workspace registry, evidence, decisions, or other recipients' grant events.
-- Any future grantee read must use a separate exact-mandate authorization
-- function; do not broaden these policies to assistant.
CREATE POLICY gis_dataset_read ON gis_datasets FOR SELECT TO ayn_staging_iam_agenda
USING (EXISTS (
  SELECT 1 FROM ayn_office.staging_actor(true) a
  WHERE a.workspace_id=gis_datasets.workspace_id
    AND a.role='owner' AND a.event_id IS NULL AND a.division_id IS NULL
));
CREATE POLICY gis_dataset_version_read ON gis_dataset_versions FOR SELECT TO ayn_staging_iam_agenda
USING (EXISTS (
  SELECT 1 FROM ayn_office.staging_actor(true) a
  WHERE a.workspace_id=gis_dataset_versions.workspace_id
    AND a.role='owner' AND a.event_id IS NULL AND a.division_id IS NULL
));
CREATE POLICY gis_dataset_evidence_read ON gis_dataset_version_evidence FOR SELECT TO ayn_staging_iam_agenda
USING (EXISTS (SELECT 1 FROM ayn_office.staging_actor(true) a WHERE a.workspace_id=gis_dataset_version_evidence.workspace_id AND a.role='owner' AND a.event_id IS NULL AND a.division_id IS NULL));
CREATE POLICY gis_dataset_decision_read ON gis_dataset_decisions FOR SELECT TO ayn_staging_iam_agenda
USING (EXISTS (
  SELECT 1 FROM ayn_office.staging_actor(true) a
  WHERE a.workspace_id=gis_dataset_decisions.workspace_id
    AND a.role='owner' AND a.event_id IS NULL AND a.division_id IS NULL
));
CREATE POLICY gis_scope_event_read ON gis_mandate_dataset_scope_events FOR SELECT TO ayn_staging_iam_agenda
USING (EXISTS (
  SELECT 1 FROM ayn_office.staging_actor(true) a
  WHERE a.workspace_id=gis_mandate_dataset_scope_events.workspace_id
    AND a.role='owner' AND a.event_id IS NULL AND a.division_id IS NULL
));


-- OPEN REVIEW NOTES (carried over from the draft; tracked in docs/gis, none weakens the invariants above):
-- 1. Lifecycle command functions (create/submit/return/approve/reject/archive) are not
--    exposed yet. Direct INSERT is not granted to the application role.
-- 2. Scope grant/revoke command functions are not exposed yet. Allowlist grants must
--    remain disabled until an approved feature-code inventory exists.
-- 3. Validate SECURITY DEFINER owner, role membership, function ACLs, lock order,
--    request replay behavior, and trigger interaction in disposable PostgreSQL tests.
-- 4. Validate PostgreSQL syntax/behavior against the exact staging PostgreSQL 17.12
--    schema before assigning a numbered migration.
-- 5. The generic trigger function uses table-name dispatch and requires dedicated
--    negative tests for each branch; simplify into per-table trigger functions if
--    the static SQL/security review finds ambiguity.
-- <<< END SECTION schema

-- >>> SECTION commands (from gis_registry_v3_commands.sql)
-- | GIS Registry V3 command layer (migration 0060, section 2).
-- | Depends on section 1 (schema).
-- | No geometry import, PostGIS installation, or staging/production mutation.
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


-- Required next gates: parse/install and acceptance tests on disposable PostgreSQL 17.12.
-- Do not apply to staging or production. Scope grant/revoke commands remain a separate package.
-- <<< END SECTION commands

-- >>> SECTION scope_commands (from gis_migration_a_registry_scope_commands_v1.sql)
-- | GIS Registry V3 scope command layer (migration 0060, section 3). Shared verbatim with the legacy Migration A fixture.
-- | Depends on gis_registry_v3_schema.sql and gis_registry_v3_commands.sql.
-- | Applied only through the numbered migration procedure; verified on PostgreSQL 17.12 as a non-superuser role.
-- | Feature allowlists are intentionally rejected until a validated feature inventory exists.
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


-- Static review/test blockers:
-- 1. Verify grant/revoke replay payloads, duplicate revoke concurrency and lock ordering.
-- 2. Confirm active_mandates view semantics and transaction-local session context in Worker.
-- 3. Confirm grant/revoke functions execute under the expected owner and exact ACL.
-- 4. Feature allowlists are not supported; only all_features grants are possible here.
-- 5. Staging application follows docs/gis/GIS_REGISTRY_V3_MIGRATIONS_0060_0063.md.
-- <<< END SECTION scope_commands

COMMIT;
