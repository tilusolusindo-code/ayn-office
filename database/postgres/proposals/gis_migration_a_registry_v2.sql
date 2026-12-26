-- PROPOSAL ONLY — NOT A NUMBERED MIGRATION.
-- V2 schema/invariant draft. Do not execute until separately approved.
-- No geometry, PostGIS extension, external data import, or production scope.
BEGIN;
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
  PRIMARY KEY (workspace_id,dataset_id),
  CHECK (dataset_kind IN ('administrative_boundary','electoral_district_boundary'))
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
  retrieved_at timestamptz NOT NULL,
  license_identifier text NOT NULL CHECK (length(btrim(license_identifier)) BETWEEN 1 AND 180),
  license_url text NOT NULL CHECK (license_url ~ '^https://'),
  reuse_status text NOT NULL CHECK (reuse_status IN ('unknown','permission_requested','permitted','restricted','prohibited')),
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
  license_evidence_ref text NOT NULL,
  attribution_evidence_ref text NOT NULL,
  topology_evidence_ref text,
  feature_code_evidence_ref text,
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

-- Evidence records are immutable and explicitly bound to one dataset version.
CREATE TABLE gis_dataset_version_evidence (
  workspace_id text NOT NULL,
  dataset_id uuid NOT NULL,
  version_id uuid NOT NULL,
  evidence_id text NOT NULL CHECK (length(btrim(evidence_id)) BETWEEN 1 AND 180),
  evidence_kind text NOT NULL CHECK (evidence_kind IN ('license','attribution','checksum','crs','topology','feature_codes')),
  evidence_uri text NOT NULL CHECK (evidence_uri ~ '^https://' OR evidence_uri ~ '^urn:'),
  evidence_sha256 text CHECK (evidence_sha256 IS NULL OR evidence_sha256 ~ '^[0-9a-f]{64}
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
    (evidence_refs ?& ARRAY['license','attribution','checksum','crs','topology','feature_codes']))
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

-- No geometry storage is introduced by this proposal.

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
    SELECT EXISTS (SELECT 1 FROM ayn_office.staging_actor(true) a
      WHERE a.workspace_id=NEW.workspace_id AND a.id=NEW.captured_by_mandate_id
        AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL)
      INTO actor_found;
  ELSIF TG_TABLE_NAME='gis_dataset_decisions' THEN
    PERFORM ayn_office.gis_assert_mandate_workspace(NEW.workspace_id,NEW.actor_mandate_id,NEW.actor_subject);
    SELECT EXISTS (SELECT 1 FROM ayn_office.staging_actor(true) a
      WHERE a.workspace_id=NEW.workspace_id AND a.id=NEW.actor_mandate_id
        AND a.subject=NEW.actor_subject
        AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL)
      INTO actor_found;
  ELSIF TG_TABLE_NAME='gis_mandate_dataset_scope_events' THEN
    PERFORM ayn_office.gis_assert_mandate_workspace(NEW.workspace_id,NEW.actor_mandate_id,NEW.actor_subject);
    PERFORM ayn_office.gis_assert_mandate_workspace(NEW.workspace_id,NEW.target_mandate_id);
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

CREATE POLICY gis_dataset_read ON gis_datasets FOR SELECT TO ayn_staging_iam_agenda
USING (EXISTS (
  SELECT 1 FROM ayn_office.staging_actor(true) a
  WHERE a.workspace_id=gis_datasets.workspace_id
    AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL
));
CREATE POLICY gis_dataset_version_read ON gis_dataset_versions FOR SELECT TO ayn_staging_iam_agenda
USING (EXISTS (
  SELECT 1 FROM ayn_office.staging_actor(true) a
  WHERE a.workspace_id=gis_dataset_versions.workspace_id
    AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL
));
CREATE POLICY gis_dataset_evidence_read ON gis_dataset_version_evidence FOR SELECT TO ayn_staging_iam_agenda
USING (EXISTS (
  SELECT 1 FROM ayn_office.staging_actor(true) a
  WHERE a.workspace_id=gis_dataset_version_evidence.workspace_id
    AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL
));
CREATE POLICY gis_dataset_decision_read ON gis_dataset_decisions FOR SELECT TO ayn_staging_iam_agenda
USING (EXISTS (
  SELECT 1 FROM ayn_office.staging_actor(true) a
  WHERE a.workspace_id=gis_dataset_decisions.workspace_id
    AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL
));
CREATE POLICY gis_scope_event_read ON gis_mandate_dataset_scope_events FOR SELECT TO ayn_staging_iam_agenda
USING (EXISTS (
  SELECT 1 FROM ayn_office.staging_actor(true) a
  WHERE a.workspace_id=gis_mandate_dataset_scope_events.workspace_id
    AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL
));

COMMIT;

-- IMPORTANT REVIEW GAPS (intentional; do not execute):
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
),
  captured_at timestamptz NOT NULL,
  captured_by_mandate_id text NOT NULL REFERENCES mandates(id),
  notes text CHECK (notes IS NULL OR length(notes) <= 1000),
  PRIMARY KEY (workspace_id,dataset_id,version_id,evidence_id),
  FOREIGN KEY (workspace_id,dataset_id,version_id)
    REFERENCES gis_dataset_versions(workspace_id,dataset_id,version_id)
);

-- Decisions are append-only. Approval evidence is mandatory for UAT approval.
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
  evidence_refs jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(evidence_refs)='array'),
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
    (evidence_refs ?& ARRAY['license','attribution','checksum','crs','topology','feature_codes']))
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

-- No geometry storage is introduced by this proposal.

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
  ELSIF TG_TABLE_NAME='gis_dataset_decisions' THEN
    PERFORM ayn_office.gis_assert_mandate_workspace(NEW.workspace_id,NEW.actor_mandate_id,NEW.actor_subject);
    SELECT EXISTS (SELECT 1 FROM ayn_office.staging_actor(true) a
      WHERE a.workspace_id=NEW.workspace_id AND a.id=NEW.actor_mandate_id
        AND a.subject=NEW.actor_subject
        AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL)
      INTO actor_found;
  ELSIF TG_TABLE_NAME='gis_mandate_dataset_scope_events' THEN
    PERFORM ayn_office.gis_assert_mandate_workspace(NEW.workspace_id,NEW.actor_mandate_id,NEW.actor_subject);
    PERFORM ayn_office.gis_assert_mandate_workspace(NEW.workspace_id,NEW.target_mandate_id);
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
ALTER TABLE gis_mandate_dataset_scope_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON gis_datasets, gis_dataset_versions, gis_dataset_decisions,
  gis_mandate_dataset_scope_events FROM PUBLIC;
-- Trigger execution runs as the trigger function owner. Keep the assertion
-- helpers private: direct application EXECUTE would expose an arbitrary
-- mandate/workspace existence check and row-lock primitive.
REVOKE ALL ON FUNCTION gis_assert_mandate_workspace(text,text,text),
  gis_registry_insert_guard(),gis_reject_history_mutation()
  FROM PUBLIC, ayn_staging_iam_agenda;

GRANT SELECT ON gis_datasets, gis_dataset_versions, gis_dataset_decisions,
  gis_mandate_dataset_scope_events TO ayn_staging_iam_agenda;

CREATE POLICY gis_dataset_read ON gis_datasets FOR SELECT TO ayn_staging_iam_agenda
USING (EXISTS (
  SELECT 1 FROM ayn_office.staging_actor(true) a
  WHERE a.workspace_id=gis_datasets.workspace_id
    AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL
));
CREATE POLICY gis_dataset_version_read ON gis_dataset_versions FOR SELECT TO ayn_staging_iam_agenda
USING (EXISTS (
  SELECT 1 FROM ayn_office.staging_actor(true) a
  WHERE a.workspace_id=gis_dataset_versions.workspace_id
    AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL
));
CREATE POLICY gis_dataset_decision_read ON gis_dataset_decisions FOR SELECT TO ayn_staging_iam_agenda
USING (EXISTS (
  SELECT 1 FROM ayn_office.staging_actor(true) a
  WHERE a.workspace_id=gis_dataset_decisions.workspace_id
    AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL
));
CREATE POLICY gis_scope_event_read ON gis_mandate_dataset_scope_events FOR SELECT TO ayn_staging_iam_agenda
USING (EXISTS (
  SELECT 1 FROM ayn_office.staging_actor(true) a
  WHERE a.workspace_id=gis_mandate_dataset_scope_events.workspace_id
    AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL
));

COMMIT;

-- IMPORTANT REVIEW GAPS (intentional; do not execute):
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
),
  captured_at timestamptz NOT NULL,
  captured_by_mandate_id text NOT NULL REFERENCES mandates(id),
  notes text CHECK (notes IS NULL OR length(notes) <= 1000),
  PRIMARY KEY (workspace_id,dataset_id,version_id,evidence_id),
  FOREIGN KEY (workspace_id,dataset_id,version_id)
    REFERENCES gis_dataset_versions(workspace_id,dataset_id,version_id)
);

-- Decisions are append-only. Approval evidence is mandatory for UAT approval.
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
    (evidence_refs ?& ARRAY['license','attribution','checksum','crs','topology','feature_codes']))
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

-- No geometry storage is introduced by this proposal.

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
    SELECT EXISTS (SELECT 1 FROM ayn_office.staging_actor(true) a
      WHERE a.workspace_id=NEW.workspace_id AND a.id=NEW.captured_by_mandate_id
        AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL)
      INTO actor_found;
  ELSIF TG_TABLE_NAME='gis_dataset_decisions' THEN
    PERFORM ayn_office.gis_assert_mandate_workspace(NEW.workspace_id,NEW.actor_mandate_id,NEW.actor_subject);
    SELECT EXISTS (SELECT 1 FROM ayn_office.staging_actor(true) a
      WHERE a.workspace_id=NEW.workspace_id AND a.id=NEW.actor_mandate_id
        AND a.subject=NEW.actor_subject
        AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL)
      INTO actor_found;
  ELSIF TG_TABLE_NAME='gis_mandate_dataset_scope_events' THEN
    PERFORM ayn_office.gis_assert_mandate_workspace(NEW.workspace_id,NEW.actor_mandate_id,NEW.actor_subject);
    PERFORM ayn_office.gis_assert_mandate_workspace(NEW.workspace_id,NEW.target_mandate_id);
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

CREATE POLICY gis_dataset_read ON gis_datasets FOR SELECT TO ayn_staging_iam_agenda
USING (EXISTS (
  SELECT 1 FROM ayn_office.staging_actor(true) a
  WHERE a.workspace_id=gis_datasets.workspace_id
    AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL
));
CREATE POLICY gis_dataset_version_read ON gis_dataset_versions FOR SELECT TO ayn_staging_iam_agenda
USING (EXISTS (
  SELECT 1 FROM ayn_office.staging_actor(true) a
  WHERE a.workspace_id=gis_dataset_versions.workspace_id
    AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL
));
CREATE POLICY gis_dataset_evidence_read ON gis_dataset_version_evidence FOR SELECT TO ayn_staging_iam_agenda
USING (EXISTS (
  SELECT 1 FROM ayn_office.staging_actor(true) a
  WHERE a.workspace_id=gis_dataset_version_evidence.workspace_id
    AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL
));
CREATE POLICY gis_dataset_decision_read ON gis_dataset_decisions FOR SELECT TO ayn_staging_iam_agenda
USING (EXISTS (
  SELECT 1 FROM ayn_office.staging_actor(true) a
  WHERE a.workspace_id=gis_dataset_decisions.workspace_id
    AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL
));
CREATE POLICY gis_scope_event_read ON gis_mandate_dataset_scope_events FOR SELECT TO ayn_staging_iam_agenda
USING (EXISTS (
  SELECT 1 FROM ayn_office.staging_actor(true) a
  WHERE a.workspace_id=gis_mandate_dataset_scope_events.workspace_id
    AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL
));

COMMIT;

-- IMPORTANT REVIEW GAPS (intentional; do not execute):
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
),
  captured_at timestamptz NOT NULL,
  captured_by_mandate_id text NOT NULL REFERENCES mandates(id),
  notes text CHECK (notes IS NULL OR length(notes) <= 1000),
  PRIMARY KEY (workspace_id,dataset_id,version_id,evidence_id),
  FOREIGN KEY (workspace_id,dataset_id,version_id)
    REFERENCES gis_dataset_versions(workspace_id,dataset_id,version_id)
);

-- Decisions are append-only. Approval evidence is mandatory for UAT approval.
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
  evidence_refs jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(evidence_refs)='array'),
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
    (evidence_refs ?& ARRAY['license','attribution','checksum','crs','topology','feature_codes']))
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

-- No geometry storage is introduced by this proposal.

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
  ELSIF TG_TABLE_NAME='gis_dataset_decisions' THEN
    PERFORM ayn_office.gis_assert_mandate_workspace(NEW.workspace_id,NEW.actor_mandate_id,NEW.actor_subject);
    SELECT EXISTS (SELECT 1 FROM ayn_office.staging_actor(true) a
      WHERE a.workspace_id=NEW.workspace_id AND a.id=NEW.actor_mandate_id
        AND a.subject=NEW.actor_subject
        AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL)
      INTO actor_found;
  ELSIF TG_TABLE_NAME='gis_mandate_dataset_scope_events' THEN
    PERFORM ayn_office.gis_assert_mandate_workspace(NEW.workspace_id,NEW.actor_mandate_id,NEW.actor_subject);
    PERFORM ayn_office.gis_assert_mandate_workspace(NEW.workspace_id,NEW.target_mandate_id);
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
ALTER TABLE gis_mandate_dataset_scope_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON gis_datasets, gis_dataset_versions, gis_dataset_decisions,
  gis_mandate_dataset_scope_events FROM PUBLIC;
-- Trigger execution runs as the trigger function owner. Keep the assertion
-- helpers private: direct application EXECUTE would expose an arbitrary
-- mandate/workspace existence check and row-lock primitive.
REVOKE ALL ON FUNCTION gis_assert_mandate_workspace(text,text,text),
  gis_registry_insert_guard(),gis_reject_history_mutation()
  FROM PUBLIC, ayn_staging_iam_agenda;

GRANT SELECT ON gis_datasets, gis_dataset_versions, gis_dataset_decisions,
  gis_mandate_dataset_scope_events TO ayn_staging_iam_agenda;

CREATE POLICY gis_dataset_read ON gis_datasets FOR SELECT TO ayn_staging_iam_agenda
USING (EXISTS (
  SELECT 1 FROM ayn_office.staging_actor(true) a
  WHERE a.workspace_id=gis_datasets.workspace_id
    AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL
));
CREATE POLICY gis_dataset_version_read ON gis_dataset_versions FOR SELECT TO ayn_staging_iam_agenda
USING (EXISTS (
  SELECT 1 FROM ayn_office.staging_actor(true) a
  WHERE a.workspace_id=gis_dataset_versions.workspace_id
    AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL
));
CREATE POLICY gis_dataset_decision_read ON gis_dataset_decisions FOR SELECT TO ayn_staging_iam_agenda
USING (EXISTS (
  SELECT 1 FROM ayn_office.staging_actor(true) a
  WHERE a.workspace_id=gis_dataset_decisions.workspace_id
    AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL
));
CREATE POLICY gis_scope_event_read ON gis_mandate_dataset_scope_events FOR SELECT TO ayn_staging_iam_agenda
USING (EXISTS (
  SELECT 1 FROM ayn_office.staging_actor(true) a
  WHERE a.workspace_id=gis_mandate_dataset_scope_events.workspace_id
    AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL
));

COMMIT;

-- IMPORTANT REVIEW GAPS (intentional; do not execute):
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
),
  captured_at timestamptz NOT NULL,
  captured_by_mandate_id text NOT NULL REFERENCES mandates(id),
  notes text CHECK (notes IS NULL OR length(notes) <= 1000),
  PRIMARY KEY (workspace_id,dataset_id,version_id,evidence_id),
  FOREIGN KEY (workspace_id,dataset_id,version_id)
    REFERENCES gis_dataset_versions(workspace_id,dataset_id,version_id)
);

-- Decisions are append-only. Approval evidence is mandatory for UAT approval.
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
    (evidence_refs ?& ARRAY['license','attribution','checksum','crs','topology','feature_codes']))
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

-- No geometry storage is introduced by this proposal.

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
    SELECT EXISTS (SELECT 1 FROM ayn_office.staging_actor(true) a
      WHERE a.workspace_id=NEW.workspace_id AND a.id=NEW.captured_by_mandate_id
        AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL)
      INTO actor_found;
  ELSIF TG_TABLE_NAME='gis_dataset_decisions' THEN
    PERFORM ayn_office.gis_assert_mandate_workspace(NEW.workspace_id,NEW.actor_mandate_id,NEW.actor_subject);
    SELECT EXISTS (SELECT 1 FROM ayn_office.staging_actor(true) a
      WHERE a.workspace_id=NEW.workspace_id AND a.id=NEW.actor_mandate_id
        AND a.subject=NEW.actor_subject
        AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL)
      INTO actor_found;
  ELSIF TG_TABLE_NAME='gis_mandate_dataset_scope_events' THEN
    PERFORM ayn_office.gis_assert_mandate_workspace(NEW.workspace_id,NEW.actor_mandate_id,NEW.actor_subject);
    PERFORM ayn_office.gis_assert_mandate_workspace(NEW.workspace_id,NEW.target_mandate_id);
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

CREATE POLICY gis_dataset_read ON gis_datasets FOR SELECT TO ayn_staging_iam_agenda
USING (EXISTS (
  SELECT 1 FROM ayn_office.staging_actor(true) a
  WHERE a.workspace_id=gis_datasets.workspace_id
    AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL
));
CREATE POLICY gis_dataset_version_read ON gis_dataset_versions FOR SELECT TO ayn_staging_iam_agenda
USING (EXISTS (
  SELECT 1 FROM ayn_office.staging_actor(true) a
  WHERE a.workspace_id=gis_dataset_versions.workspace_id
    AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL
));
CREATE POLICY gis_dataset_evidence_read ON gis_dataset_version_evidence FOR SELECT TO ayn_staging_iam_agenda
USING (EXISTS (
  SELECT 1 FROM ayn_office.staging_actor(true) a
  WHERE a.workspace_id=gis_dataset_version_evidence.workspace_id
    AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL
));
CREATE POLICY gis_dataset_decision_read ON gis_dataset_decisions FOR SELECT TO ayn_staging_iam_agenda
USING (EXISTS (
  SELECT 1 FROM ayn_office.staging_actor(true) a
  WHERE a.workspace_id=gis_dataset_decisions.workspace_id
    AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL
));
CREATE POLICY gis_scope_event_read ON gis_mandate_dataset_scope_events FOR SELECT TO ayn_staging_iam_agenda
USING (EXISTS (
  SELECT 1 FROM ayn_office.staging_actor(true) a
  WHERE a.workspace_id=gis_mandate_dataset_scope_events.workspace_id
    AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL
));

COMMIT;

-- IMPORTANT REVIEW GAPS (intentional; do not execute):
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
),
  captured_at timestamptz NOT NULL,
  captured_by_mandate_id text NOT NULL REFERENCES mandates(id),
  notes text CHECK (notes IS NULL OR length(notes) <= 1000),
  PRIMARY KEY (workspace_id,dataset_id,version_id,evidence_id),
  FOREIGN KEY (workspace_id,dataset_id,version_id)
    REFERENCES gis_dataset_versions(workspace_id,dataset_id,version_id)
);

-- Decisions are append-only. Approval evidence is mandatory for UAT approval.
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
  evidence_refs jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(evidence_refs)='array'),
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
    (evidence_refs ?& ARRAY['license','attribution','checksum','crs','topology','feature_codes']))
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

-- No geometry storage is introduced by this proposal.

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
  ELSIF TG_TABLE_NAME='gis_dataset_decisions' THEN
    PERFORM ayn_office.gis_assert_mandate_workspace(NEW.workspace_id,NEW.actor_mandate_id,NEW.actor_subject);
    SELECT EXISTS (SELECT 1 FROM ayn_office.staging_actor(true) a
      WHERE a.workspace_id=NEW.workspace_id AND a.id=NEW.actor_mandate_id
        AND a.subject=NEW.actor_subject
        AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL)
      INTO actor_found;
  ELSIF TG_TABLE_NAME='gis_mandate_dataset_scope_events' THEN
    PERFORM ayn_office.gis_assert_mandate_workspace(NEW.workspace_id,NEW.actor_mandate_id,NEW.actor_subject);
    PERFORM ayn_office.gis_assert_mandate_workspace(NEW.workspace_id,NEW.target_mandate_id);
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
ALTER TABLE gis_mandate_dataset_scope_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON gis_datasets, gis_dataset_versions, gis_dataset_decisions,
  gis_mandate_dataset_scope_events FROM PUBLIC;
-- Trigger execution runs as the trigger function owner. Keep the assertion
-- helpers private: direct application EXECUTE would expose an arbitrary
-- mandate/workspace existence check and row-lock primitive.
REVOKE ALL ON FUNCTION gis_assert_mandate_workspace(text,text,text),
  gis_registry_insert_guard(),gis_reject_history_mutation()
  FROM PUBLIC, ayn_staging_iam_agenda;

GRANT SELECT ON gis_datasets, gis_dataset_versions, gis_dataset_decisions,
  gis_mandate_dataset_scope_events TO ayn_staging_iam_agenda;

CREATE POLICY gis_dataset_read ON gis_datasets FOR SELECT TO ayn_staging_iam_agenda
USING (EXISTS (
  SELECT 1 FROM ayn_office.staging_actor(true) a
  WHERE a.workspace_id=gis_datasets.workspace_id
    AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL
));
CREATE POLICY gis_dataset_version_read ON gis_dataset_versions FOR SELECT TO ayn_staging_iam_agenda
USING (EXISTS (
  SELECT 1 FROM ayn_office.staging_actor(true) a
  WHERE a.workspace_id=gis_dataset_versions.workspace_id
    AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL
));
CREATE POLICY gis_dataset_decision_read ON gis_dataset_decisions FOR SELECT TO ayn_staging_iam_agenda
USING (EXISTS (
  SELECT 1 FROM ayn_office.staging_actor(true) a
  WHERE a.workspace_id=gis_dataset_decisions.workspace_id
    AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL
));
CREATE POLICY gis_scope_event_read ON gis_mandate_dataset_scope_events FOR SELECT TO ayn_staging_iam_agenda
USING (EXISTS (
  SELECT 1 FROM ayn_office.staging_actor(true) a
  WHERE a.workspace_id=gis_mandate_dataset_scope_events.workspace_id
    AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL
));

COMMIT;

-- IMPORTANT REVIEW GAPS (intentional; do not execute):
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
),
  captured_at timestamptz NOT NULL,
  captured_by_mandate_id text NOT NULL REFERENCES mandates(id),
  notes text CHECK (notes IS NULL OR length(notes) <= 1000),
  PRIMARY KEY (workspace_id,dataset_id,version_id,evidence_id),
  FOREIGN KEY (workspace_id,dataset_id,version_id)
    REFERENCES gis_dataset_versions(workspace_id,dataset_id,version_id)
);

-- Decisions are append-only. Approval evidence is mandatory for UAT approval.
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
    (evidence_refs ?& ARRAY['license','attribution','checksum','crs','topology','feature_codes']))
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

-- No geometry storage is introduced by this proposal.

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
    SELECT EXISTS (SELECT 1 FROM ayn_office.staging_actor(true) a
      WHERE a.workspace_id=NEW.workspace_id AND a.id=NEW.captured_by_mandate_id
        AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL)
      INTO actor_found;
  ELSIF TG_TABLE_NAME='gis_dataset_decisions' THEN
    PERFORM ayn_office.gis_assert_mandate_workspace(NEW.workspace_id,NEW.actor_mandate_id,NEW.actor_subject);
    SELECT EXISTS (SELECT 1 FROM ayn_office.staging_actor(true) a
      WHERE a.workspace_id=NEW.workspace_id AND a.id=NEW.actor_mandate_id
        AND a.subject=NEW.actor_subject
        AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL)
      INTO actor_found;
  ELSIF TG_TABLE_NAME='gis_mandate_dataset_scope_events' THEN
    PERFORM ayn_office.gis_assert_mandate_workspace(NEW.workspace_id,NEW.actor_mandate_id,NEW.actor_subject);
    PERFORM ayn_office.gis_assert_mandate_workspace(NEW.workspace_id,NEW.target_mandate_id);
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

CREATE POLICY gis_dataset_read ON gis_datasets FOR SELECT TO ayn_staging_iam_agenda
USING (EXISTS (
  SELECT 1 FROM ayn_office.staging_actor(true) a
  WHERE a.workspace_id=gis_datasets.workspace_id
    AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL
));
CREATE POLICY gis_dataset_version_read ON gis_dataset_versions FOR SELECT TO ayn_staging_iam_agenda
USING (EXISTS (
  SELECT 1 FROM ayn_office.staging_actor(true) a
  WHERE a.workspace_id=gis_dataset_versions.workspace_id
    AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL
));
CREATE POLICY gis_dataset_evidence_read ON gis_dataset_version_evidence FOR SELECT TO ayn_staging_iam_agenda
USING (EXISTS (
  SELECT 1 FROM ayn_office.staging_actor(true) a
  WHERE a.workspace_id=gis_dataset_version_evidence.workspace_id
    AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL
));
CREATE POLICY gis_dataset_decision_read ON gis_dataset_decisions FOR SELECT TO ayn_staging_iam_agenda
USING (EXISTS (
  SELECT 1 FROM ayn_office.staging_actor(true) a
  WHERE a.workspace_id=gis_dataset_decisions.workspace_id
    AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL
));
CREATE POLICY gis_scope_event_read ON gis_mandate_dataset_scope_events FOR SELECT TO ayn_staging_iam_agenda
USING (EXISTS (
  SELECT 1 FROM ayn_office.staging_actor(true) a
  WHERE a.workspace_id=gis_mandate_dataset_scope_events.workspace_id
    AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL
));

COMMIT;

-- IMPORTANT REVIEW GAPS (intentional; do not execute):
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
),
  captured_at timestamptz NOT NULL,
  captured_by_mandate_id text NOT NULL REFERENCES mandates(id),
  notes text CHECK (notes IS NULL OR length(notes) <= 1000),
  PRIMARY KEY (workspace_id,dataset_id,version_id,evidence_id),
  FOREIGN KEY (workspace_id,dataset_id,version_id)
    REFERENCES gis_dataset_versions(workspace_id,dataset_id,version_id)
);

-- Decisions are append-only. Approval evidence is mandatory for UAT approval.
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
  evidence_refs jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(evidence_refs)='array'),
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
    (evidence_refs ?& ARRAY['license','attribution','checksum','crs','topology','feature_codes']))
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

-- No geometry storage is introduced by this proposal.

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
  ELSIF TG_TABLE_NAME='gis_dataset_decisions' THEN
    PERFORM ayn_office.gis_assert_mandate_workspace(NEW.workspace_id,NEW.actor_mandate_id,NEW.actor_subject);
    SELECT EXISTS (SELECT 1 FROM ayn_office.staging_actor(true) a
      WHERE a.workspace_id=NEW.workspace_id AND a.id=NEW.actor_mandate_id
        AND a.subject=NEW.actor_subject
        AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL)
      INTO actor_found;
  ELSIF TG_TABLE_NAME='gis_mandate_dataset_scope_events' THEN
    PERFORM ayn_office.gis_assert_mandate_workspace(NEW.workspace_id,NEW.actor_mandate_id,NEW.actor_subject);
    PERFORM ayn_office.gis_assert_mandate_workspace(NEW.workspace_id,NEW.target_mandate_id);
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
ALTER TABLE gis_mandate_dataset_scope_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON gis_datasets, gis_dataset_versions, gis_dataset_decisions,
  gis_mandate_dataset_scope_events FROM PUBLIC;
-- Trigger execution runs as the trigger function owner. Keep the assertion
-- helpers private: direct application EXECUTE would expose an arbitrary
-- mandate/workspace existence check and row-lock primitive.
REVOKE ALL ON FUNCTION gis_assert_mandate_workspace(text,text,text),
  gis_registry_insert_guard(),gis_reject_history_mutation()
  FROM PUBLIC, ayn_staging_iam_agenda;

GRANT SELECT ON gis_datasets, gis_dataset_versions, gis_dataset_decisions,
  gis_mandate_dataset_scope_events TO ayn_staging_iam_agenda;

CREATE POLICY gis_dataset_read ON gis_datasets FOR SELECT TO ayn_staging_iam_agenda
USING (EXISTS (
  SELECT 1 FROM ayn_office.staging_actor(true) a
  WHERE a.workspace_id=gis_datasets.workspace_id
    AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL
));
CREATE POLICY gis_dataset_version_read ON gis_dataset_versions FOR SELECT TO ayn_staging_iam_agenda
USING (EXISTS (
  SELECT 1 FROM ayn_office.staging_actor(true) a
  WHERE a.workspace_id=gis_dataset_versions.workspace_id
    AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL
));
CREATE POLICY gis_dataset_decision_read ON gis_dataset_decisions FOR SELECT TO ayn_staging_iam_agenda
USING (EXISTS (
  SELECT 1 FROM ayn_office.staging_actor(true) a
  WHERE a.workspace_id=gis_dataset_decisions.workspace_id
    AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL
));
CREATE POLICY gis_scope_event_read ON gis_mandate_dataset_scope_events FOR SELECT TO ayn_staging_iam_agenda
USING (EXISTS (
  SELECT 1 FROM ayn_office.staging_actor(true) a
  WHERE a.workspace_id=gis_mandate_dataset_scope_events.workspace_id
    AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL
));

COMMIT;

-- IMPORTANT REVIEW GAPS (intentional; do not execute):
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
