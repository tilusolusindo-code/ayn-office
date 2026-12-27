-- PROPOSAL ONLY — immutable registered GIS geometry payload storage.
-- Depends on gis_registry_v3_schema.sql. Not a numbered migration.
-- No PostGIS extension, external data import, staging/production mutation, or API release.
BEGIN;
SET LOCAL search_path = ayn_office, pg_catalog;

CREATE TABLE gis_dataset_geometry_payloads (
  workspace_id text NOT NULL,
  dataset_id uuid NOT NULL,
  version_id uuid NOT NULL,
  payload_id uuid NOT NULL,
  payload_format text NOT NULL CHECK (payload_format='GeoJSON'),
  payload jsonb NOT NULL CHECK (
    jsonb_typeof(payload)='object'
    AND payload->>'type'='FeatureCollection'
    AND jsonb_typeof(payload->'features')='array'
  ),
  feature_count integer NOT NULL CHECK (feature_count BETWEEN 0 AND 500),
  vertex_count integer NOT NULL CHECK (vertex_count BETWEEN 0 AND 20000),
  canonical_sha256 text NOT NULL CHECK (canonical_sha256 ~ '^[0-9a-f]{64}$'),
  canonical_bytes integer NOT NULL CHECK (canonical_bytes BETWEEN 1 AND 5242880),
  validator_version text NOT NULL CHECK (length(btrim(validator_version)) BETWEEN 1 AND 80),
  stored_by_mandate_id text NOT NULL REFERENCES mandates(id),
  stored_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  PRIMARY KEY (workspace_id,dataset_id,version_id,payload_id),
  UNIQUE (workspace_id,dataset_id,version_id),
  FOREIGN KEY (workspace_id,dataset_id,version_id)
    REFERENCES gis_dataset_versions(workspace_id,dataset_id,version_id)
);

-- Payloads are immutable and version-bound. A replacement is a new dataset version,
-- never an UPDATE to an existing payload.
CREATE FUNCTION gis_reject_geometry_payload_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path=pg_catalog,ayn_office
AS $$
BEGIN
  RAISE EXCEPTION 'GIS geometry payload is immutable' USING ERRCODE='55000';
END;
$$;
CREATE TRIGGER gis_geometry_payload_immutable
BEFORE UPDATE OR DELETE ON gis_dataset_geometry_payloads
FOR EACH ROW EXECUTE FUNCTION gis_reject_geometry_payload_mutation();

ALTER TABLE gis_dataset_geometry_payloads ENABLE ROW LEVEL SECURITY;
ALTER TABLE gis_dataset_geometry_payloads FORCE ROW LEVEL SECURITY;

-- Application roles receive no direct payload table privileges. Controlled
-- ingestion and read policies are installed below for their NOLOGIN definers.

REVOKE ALL ON gis_dataset_geometry_payloads FROM PUBLIC, ayn_staging_iam_agenda;
REVOKE ALL ON FUNCTION gis_reject_geometry_payload_mutation() FROM PUBLIC, ayn_staging_iam_agenda;




-- Minimal append-only audit of successful geometry payload access. No feature
-- payload, source URL query, or bearer/session token is copied into this ledger.
CREATE TABLE gis_geometry_access_audit (
  audit_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id text NOT NULL,
  selected_mandate_id text NOT NULL,
  actor_subject text NOT NULL,
  dataset_id uuid NOT NULL,
  version_id uuid NOT NULL,
  outcome text NOT NULL CHECK (outcome IN ('served')),
  occurred_at timestamptz NOT NULL DEFAULT statement_timestamp()
);
ALTER TABLE gis_geometry_access_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE gis_geometry_access_audit FORCE ROW LEVEL SECURITY;
REVOKE ALL ON gis_geometry_access_audit FROM PUBLIC, ayn_staging_iam_agenda;
REVOKE ALL ON SEQUENCE gis_geometry_access_audit_audit_id_seq FROM PUBLIC, ayn_staging_iam_agenda;
CREATE FUNCTION gis_reject_geometry_audit_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path=pg_catalog,ayn_office
AS $$
BEGIN
  RAISE EXCEPTION 'GIS geometry access audit is append-only' USING ERRCODE='55000';
END;
$$;
CREATE TRIGGER gis_geometry_audit_immutable
BEFORE UPDATE OR DELETE ON gis_geometry_access_audit
FOR EACH ROW EXECUTE FUNCTION gis_reject_geometry_audit_mutation();
REVOKE ALL ON FUNCTION gis_reject_geometry_audit_mutation() FROM PUBLIC, ayn_staging_iam_agenda;

-- Dedicated ingestion boundary. This role is separate from registry governance
-- and read delivery; it can insert immutable payload rows but cannot approve,
-- grant, revoke, or enumerate registry metadata outside the exact workspace.
CREATE ROLE ayn_gis_ingest_definer
  NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
GRANT USAGE ON SCHEMA ayn_office TO ayn_gis_ingest_definer;
GRANT EXECUTE ON FUNCTION ayn_office.gis_require_registry_actor(text)
  TO ayn_gis_ingest_definer;
-- gis_can_read_dataset_version is already owned by ayn_gis_read_definer (read-authorization proposal); an owner always holds
-- EXECUTE, and a non-superuser migration role can no longer GRANT on it after the ownership transfer, so no grant is issued here.
GRANT SELECT ON ayn_office.gis_datasets, ayn_office.gis_dataset_versions,
  ayn_office.gis_dataset_decisions TO ayn_gis_ingest_definer;
GRANT SELECT, INSERT ON ayn_office.gis_dataset_geometry_payloads TO ayn_gis_ingest_definer;

CREATE POLICY gis_ingest_dataset_read ON ayn_office.gis_datasets
  FOR SELECT TO ayn_gis_ingest_definer
  USING (workspace_id=nullif(current_setting('ayn.gis_ingest_workspace',true),''));
CREATE POLICY gis_ingest_version_read ON ayn_office.gis_dataset_versions
  FOR SELECT TO ayn_gis_ingest_definer
  USING (
    workspace_id=nullif(current_setting('ayn.gis_ingest_workspace',true),'')
    AND dataset_id::text=nullif(current_setting('ayn.gis_ingest_dataset',true),'')
    AND version_id::text=nullif(current_setting('ayn.gis_ingest_version',true),'')
  );
CREATE POLICY gis_ingest_decision_read ON ayn_office.gis_dataset_decisions
  FOR SELECT TO ayn_gis_ingest_definer
  USING (
    workspace_id=nullif(current_setting('ayn.gis_ingest_workspace',true),'')
    AND dataset_id::text=nullif(current_setting('ayn.gis_ingest_dataset',true),'')
    AND version_id::text=nullif(current_setting('ayn.gis_ingest_version',true),'')
  );
CREATE POLICY gis_ingest_payload_read ON ayn_office.gis_dataset_geometry_payloads
  FOR SELECT TO ayn_gis_ingest_definer
  USING (
    workspace_id=nullif(current_setting('ayn.gis_ingest_workspace',true),'')
    AND dataset_id::text=nullif(current_setting('ayn.gis_ingest_dataset',true),'')
    AND version_id::text=nullif(current_setting('ayn.gis_ingest_version',true),'')
  );
CREATE POLICY gis_ingest_payload_insert ON ayn_office.gis_dataset_geometry_payloads
  FOR INSERT TO ayn_gis_ingest_definer
  WITH CHECK (
    workspace_id=nullif(current_setting('ayn.gis_ingest_workspace',true),'')
    AND dataset_id::text=nullif(current_setting('ayn.gis_ingest_dataset',true),'')
    AND version_id::text=nullif(current_setting('ayn.gis_ingest_version',true),'')
  );

-- The read definer may retrieve only the exact payload selected by its
-- transaction-local context after gis_can_read_dataset_version has locked and
-- authorized the workspace/mandate/dataset/version tuple.
GRANT SELECT ON ayn_office.gis_dataset_geometry_payloads TO ayn_gis_read_definer;
GRANT INSERT ON ayn_office.gis_geometry_access_audit TO ayn_gis_read_definer;
GRANT USAGE, SELECT ON SEQUENCE ayn_office.gis_geometry_access_audit_audit_id_seq TO ayn_gis_read_definer;
CREATE POLICY gis_read_audit_insert ON ayn_office.gis_geometry_access_audit
  FOR INSERT TO ayn_gis_read_definer
  WITH CHECK (
    workspace_id=nullif(current_setting('ayn.gis_read_workspace',true),'')
    AND selected_mandate_id=nullif(current_setting('ayn.gis_read_mandate',true),'')
    AND actor_subject=nullif(current_setting('ayn.subject',true),'')
  );
CREATE POLICY gis_read_geometry_payload_exact ON ayn_office.gis_dataset_geometry_payloads
  FOR SELECT TO ayn_gis_read_definer
  USING (
    workspace_id=nullif(current_setting('ayn.gis_read_workspace',true),'')
    AND dataset_id::text=nullif(current_setting('ayn.gis_read_dataset',true),'')
    AND version_id::text=nullif(current_setting('ayn.gis_read_version',true),'')
  );

CREATE FUNCTION gis_store_geometry_payload(
  p_workspace_id text,
  p_dataset_id uuid,
  p_version_id uuid,
  p_payload jsonb,
  p_canonical_payload text,
  p_feature_count integer,
  p_vertex_count integer,
  p_sha256 text,
  p_canonical_bytes integer,
  p_validator_version text
) RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=pg_catalog,ayn_office,pg_temp
SET row_security=on
AS $$
DECLARE
  actor record;
  existing ayn_office.gis_dataset_geometry_payloads%ROWTYPE;
  old_workspace text:=current_setting('ayn.gis_ingest_workspace',true);
  old_dataset text:=current_setting('ayn.gis_ingest_dataset',true);
  old_version text:=current_setting('ayn.gis_ingest_version',true);
BEGIN
  IF p_workspace_id IS NULL OR p_dataset_id IS NULL OR p_version_id IS NULL
     OR p_payload IS NULL OR p_canonical_payload IS NULL
     OR p_sha256 !~ '^[0-9a-f]{64}$'
     OR p_canonical_bytes NOT BETWEEN 1 AND 5242880
     OR octet_length(p_canonical_payload)<>p_canonical_bytes
     OR encode(sha256(convert_to(p_canonical_payload,'UTF8')),'hex')<>p_sha256
     OR p_payload IS DISTINCT FROM p_canonical_payload::jsonb
     OR jsonb_typeof(p_payload)<>'object'
     OR p_payload->>'type'<>'FeatureCollection'
     OR jsonb_typeof(p_payload->'features')<>'array'
     OR jsonb_array_length(p_payload->'features')<>p_feature_count
     OR p_feature_count NOT BETWEEN 1 AND 500
     OR p_vertex_count NOT BETWEEN 1 AND 20000
     OR p_validator_version IS NULL OR length(btrim(p_validator_version)) NOT BETWEEN 1 AND 80 THEN
    RAISE EXCEPTION 'GIS geometry payload validation failed' USING ERRCODE='22023';
  END IF;

  SELECT * INTO actor FROM ayn_office.gis_require_registry_actor(p_workspace_id);
  PERFORM set_config('ayn.gis_ingest_workspace',p_workspace_id,true);
  PERFORM set_config('ayn.gis_ingest_dataset',p_dataset_id::text,true);
  PERFORM set_config('ayn.gis_ingest_version',p_version_id::text,true);

  IF NOT EXISTS (
    SELECT 1 FROM ayn_office.gis_datasets d
    JOIN ayn_office.gis_dataset_versions v
      ON v.workspace_id=d.workspace_id AND v.dataset_id=d.dataset_id
    WHERE d.workspace_id=p_workspace_id AND d.dataset_id=p_dataset_id
      AND v.version_id=p_version_id
      AND v.geometry_format='GeoJSON' AND v.crs='EPSG:4326'
      AND EXISTS (
        SELECT 1 FROM ayn_office.gis_dataset_decisions submitted
        WHERE submitted.workspace_id=p_workspace_id AND submitted.dataset_id=p_dataset_id
          AND submitted.version_id=p_version_id AND submitted.action='submitted'
          AND submitted.decision_no=1
      )
      AND NOT EXISTS (
        SELECT 1 FROM ayn_office.gis_dataset_decisions decided
        WHERE decided.workspace_id=p_workspace_id AND decided.dataset_id=p_dataset_id
          AND decided.version_id=p_version_id AND decided.decision_no=2
      )
  ) THEN
    RAISE EXCEPTION 'GIS geometry version is not eligible for ingestion' USING ERRCODE='42501';
  END IF;

  SELECT * INTO existing FROM ayn_office.gis_dataset_geometry_payloads
  WHERE workspace_id=p_workspace_id AND dataset_id=p_dataset_id AND version_id=p_version_id;
  IF FOUND THEN
    IF existing.canonical_sha256=p_sha256 AND existing.canonical_bytes=p_canonical_bytes THEN
      PERFORM set_config('ayn.gis_ingest_workspace',coalesce(old_workspace,''),true);
      PERFORM set_config('ayn.gis_ingest_dataset',coalesce(old_dataset,''),true);
      PERFORM set_config('ayn.gis_ingest_version',coalesce(old_version,''),true);
      RETURN 'replayed';
    END IF;
    RAISE EXCEPTION 'GIS geometry version already has a different immutable payload' USING ERRCODE='23505';
  END IF;

  INSERT INTO ayn_office.gis_dataset_geometry_payloads(
    workspace_id,dataset_id,version_id,payload_id,payload_format,payload,
    feature_count,vertex_count,canonical_sha256,canonical_bytes,validator_version,stored_by_mandate_id
  ) VALUES (
    p_workspace_id,p_dataset_id,p_version_id,gen_random_uuid(),'GeoJSON',p_payload,
    p_feature_count,p_vertex_count,p_sha256,p_canonical_bytes,p_validator_version,actor.mandate_id
  );

  PERFORM set_config('ayn.gis_ingest_workspace',coalesce(old_workspace,''),true);
  PERFORM set_config('ayn.gis_ingest_dataset',coalesce(old_dataset,''),true);
  PERFORM set_config('ayn.gis_ingest_version',coalesce(old_version,''),true);
  RETURN 'stored';
END;
$$;

CREATE FUNCTION gis_read_geometry_payload(
  p_workspace_id text,
  p_selected_mandate_id text,
  p_dataset_id uuid,
  p_version_id uuid
) RETURNS TABLE(
  payload jsonb,
  canonical_sha256 text,
  canonical_bytes integer,
  feature_count integer,
  vertex_count integer,
  validator_version text,
  source_release text,
  crs text,
  attribution_text text,
  license_identifier text,
  license_url text,
  reuse_status text,
  producer_name_snapshot text,
  steward_name_snapshot text,
  source_portal_snapshot text,
  source_artifact_url text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=pg_catalog,ayn_office,pg_temp
SET row_security=on
AS $$
DECLARE
  served integer:=0;
  old_workspace text:=current_setting('ayn.gis_read_workspace',true);
  old_dataset text:=current_setting('ayn.gis_read_dataset',true);
  old_version text:=current_setting('ayn.gis_read_version',true);
  old_mandate text:=current_setting('ayn.gis_read_mandate',true);
BEGIN
  -- This call validates the session + exact active selected mandate, obtains
  -- the workspace FOR SHARE lock, and checks the exact approved, unrevoked grant.
  -- The lock remains held until the caller's scopePostgres transaction commits.
  IF NOT ayn_office.gis_can_read_dataset_version(
    p_workspace_id,p_selected_mandate_id,p_dataset_id,p_version_id
  ) THEN
    RETURN;
  END IF;

  PERFORM set_config('ayn.gis_read_workspace',p_workspace_id,true);
  PERFORM set_config('ayn.gis_read_dataset',p_dataset_id::text,true);
  PERFORM set_config('ayn.gis_read_version',p_version_id::text,true);
  PERFORM set_config('ayn.gis_read_mandate',p_selected_mandate_id,true);

  RETURN QUERY
  SELECT p.payload,p.canonical_sha256,p.canonical_bytes,p.feature_count,p.vertex_count,
    p.validator_version,v.source_release,v.crs,v.attribution_text,v.license_identifier,
    v.license_url,v.reuse_status,v.producer_name_snapshot,v.steward_name_snapshot,
    v.source_portal_snapshot,v.source_artifact_url
  FROM ayn_office.gis_dataset_geometry_payloads p
  JOIN ayn_office.gis_dataset_versions v
    ON v.workspace_id=p.workspace_id AND v.dataset_id=p.dataset_id AND v.version_id=p.version_id
  WHERE p.workspace_id=p_workspace_id AND p.dataset_id=p_dataset_id AND p.version_id=p_version_id;
  GET DIAGNOSTICS served=ROW_COUNT;
  IF served=1 THEN
    INSERT INTO ayn_office.gis_geometry_access_audit(
      workspace_id,selected_mandate_id,actor_subject,dataset_id,version_id,outcome
    ) VALUES (p_workspace_id,p_selected_mandate_id,current_setting('ayn.subject',true),p_dataset_id,p_version_id,'served');
  END IF;

  PERFORM set_config('ayn.gis_read_workspace',coalesce(old_workspace,''),true);
  PERFORM set_config('ayn.gis_read_dataset',coalesce(old_dataset,''),true);
  PERFORM set_config('ayn.gis_read_version',coalesce(old_version,''),true);
  PERFORM set_config('ayn.gis_read_mandate',coalesce(old_mandate,''),true);
END;
$$;

-- ACLs are finalised while the bootstrap owner still owns both functions; they carry over unchanged on transfer.
REVOKE ALL ON FUNCTION ayn_office.gis_store_geometry_payload(text,uuid,uuid,jsonb,text,integer,integer,text,integer,text)
  FROM PUBLIC;
REVOKE ALL ON FUNCTION ayn_office.gis_read_geometry_payload(text,text,uuid,uuid)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ayn_office.gis_store_geometry_payload(text,uuid,uuid,jsonb,text,integer,integer,text,integer,text)
  TO ayn_staging_iam_agenda;
GRANT EXECUTE ON FUNCTION ayn_office.gis_read_geometry_payload(text,text,uuid,uuid)
  TO ayn_staging_iam_agenda;

-- Transfer only the new functions to their dedicated NOLOGIN owners.
-- Supabase's `postgres` is not a superuser: ALTER ... OWNER TO needs SET on the new owner, which role creation does not grant
-- (createrole_self_grant is empty). The membership below is temporary, non-inheriting and revoked right after the transfer.
GRANT ayn_gis_ingest_definer TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT ayn_gis_read_definer TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT CREATE ON SCHEMA ayn_office TO ayn_gis_ingest_definer, ayn_gis_read_definer;
ALTER FUNCTION ayn_office.gis_store_geometry_payload(text,uuid,uuid,jsonb,text,integer,integer,text,integer,text)
  OWNER TO ayn_gis_ingest_definer;
ALTER FUNCTION ayn_office.gis_read_geometry_payload(text,text,uuid,uuid)
  OWNER TO ayn_gis_read_definer;
REVOKE CREATE ON SCHEMA ayn_office FROM ayn_gis_ingest_definer, ayn_gis_read_definer;
REVOKE ayn_gis_ingest_definer, ayn_gis_read_definer FROM CURRENT_USER;
COMMIT;
