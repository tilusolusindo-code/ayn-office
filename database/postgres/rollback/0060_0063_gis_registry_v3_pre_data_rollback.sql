-- GIS Registry V3 rollback of migrations 0060-0063 for the PRE-DATA window (not applied by any migration runner).
-- Restores the exact pre-V3 catalog (tables, functions, policies, ACLs, roles) as proven by
-- tests/postgres/gis-registry-v3-catalog-snapshot.sql. It REFUSES to run once any V3 table holds a row:
-- V3 history tables are append-only by design, so after data exists the only safe recovery is forward
-- recovery or restore from a verified backup. Run as the same non-superuser migration role that applied V3.
BEGIN;
SET LOCAL lock_timeout='5s';

DO $guard$
DECLARE t text; n bigint;
BEGIN
  FOREACH t IN ARRAY ARRAY['gis_geometry_access_audit','gis_dataset_geometry_payloads','gis_mandate_dataset_scope_events',
    'gis_dataset_decisions','gis_dataset_version_evidence','gis_dataset_versions','gis_datasets']
  LOOP
    EXECUTE format('SELECT count(*) FROM ayn_office.%I',t) INTO n;
    IF n<>0 THEN RAISE EXCEPTION 'GIS V3 rollback refused: ayn_office.% holds % row(s); use forward recovery or backup restore',t,n; END IF;
  END LOOP;
END
$guard$;

-- Temporary, transaction-scoped membership so the migration role may drop objects the definers own.
GRANT ayn_gis_registry_definer TO CURRENT_USER WITH INHERIT TRUE, SET TRUE;
GRANT ayn_gis_target_lookup_definer TO CURRENT_USER WITH INHERIT TRUE, SET TRUE;
GRANT ayn_gis_read_definer TO CURRENT_USER WITH INHERIT TRUE, SET TRUE;
GRANT ayn_gis_ingest_definer TO CURRENT_USER WITH INHERIT TRUE, SET TRUE;

DROP POLICY gis_definer_mandate_lock ON ayn_office.mandates;
DROP POLICY gis_definer_mandate_read ON ayn_office.mandates;
DROP POLICY gis_read_mandate_chain ON ayn_office.mandates;
DROP POLICY gis_target_lookup_mandate_lock ON ayn_office.mandates;
DROP POLICY gis_target_lookup_mandate_read ON ayn_office.mandates;
DROP POLICY gis_definer_session_read ON ayn_office.sessions;
DROP POLICY gis_read_session ON ayn_office.sessions;
DROP POLICY gis_target_lookup_session_read ON ayn_office.sessions;
DROP POLICY gis_definer_workspace_lock ON ayn_office.workspaces;
DROP POLICY gis_definer_workspace_read ON ayn_office.workspaces;
DROP POLICY gis_read_workspace_lock ON ayn_office.workspaces;
DROP POLICY gis_read_workspace_select ON ayn_office.workspaces;

DROP TABLE ayn_office.gis_geometry_access_audit, ayn_office.gis_dataset_geometry_payloads,
  ayn_office.gis_mandate_dataset_scope_events, ayn_office.gis_dataset_decisions,
  ayn_office.gis_dataset_version_evidence, ayn_office.gis_dataset_versions, ayn_office.gis_datasets;

DROP FUNCTION ayn_office.gis_archive_dataset(p_workspace_id text, p_dataset_id uuid, p_request_id uuid, p_reason_code text);
DROP FUNCTION ayn_office.gis_assert_mandate_workspace(target_workspace text, target_mandate text, expected_subject text);
DROP FUNCTION ayn_office.gis_can_read_dataset_version(p_workspace_id text, p_selected_mandate_id text, p_dataset_id uuid, p_version_id uuid);
DROP FUNCTION ayn_office.gis_create_dataset(p_workspace_id text, p_dataset_id uuid, p_dataset_kind text, p_producer_name text, p_steward_name text, p_source_portal text, p_source_item_id text, p_title text, p_source_url text);
DROP FUNCTION ayn_office.gis_decide_dataset_version(p_workspace_id text, p_dataset_id uuid, p_version_id uuid, p_request_id uuid, p_action text, p_reason_code text, p_evidence_refs jsonb);
DROP FUNCTION ayn_office.gis_grant_dataset_scope(p_workspace_id text, p_event_id uuid, p_request_id uuid, p_target_mandate_id text, p_dataset_id uuid, p_version_id uuid, p_reason_code text);
DROP FUNCTION ayn_office.gis_lock_command_request(p_workspace_id text, p_request_id uuid);
DROP FUNCTION ayn_office.gis_lookup_exact_target_chain(p_workspace_id text, p_target_mandate_id text);
DROP FUNCTION ayn_office.gis_read_geometry_payload(p_workspace_id text, p_selected_mandate_id text, p_dataset_id uuid, p_version_id uuid);
DROP FUNCTION ayn_office.gis_record_dataset_version_evidence(p_workspace_id text, p_dataset_id uuid, p_version_id uuid, p_evidence_id text, p_request_id uuid, p_evidence_kind text, p_evidence_uri text, p_evidence_sha256 text, p_notes text);
DROP FUNCTION ayn_office.gis_registry_insert_guard();
DROP FUNCTION ayn_office.gis_reject_geometry_audit_mutation();
DROP FUNCTION ayn_office.gis_reject_geometry_payload_mutation();
DROP FUNCTION ayn_office.gis_reject_history_mutation();
DROP FUNCTION ayn_office.gis_require_registry_actor(p_workspace_id text);
DROP FUNCTION ayn_office.gis_require_registry_actor_pair(p_workspace_id text, p_target_mandate_id text);
DROP FUNCTION ayn_office.gis_revoke_dataset_scope(p_workspace_id text, p_event_id uuid, p_request_id uuid, p_grant_event_id uuid, p_reason_code text);
DROP FUNCTION ayn_office.gis_store_geometry_payload(p_workspace_id text, p_dataset_id uuid, p_version_id uuid, p_payload jsonb, p_canonical_payload text, p_feature_count integer, p_vertex_count integer, p_sha256 text, p_canonical_bytes integer, p_validator_version text);
DROP FUNCTION ayn_office.gis_submit_dataset_version(p_workspace_id text, p_dataset_id uuid, p_version_id uuid, p_request_id uuid, p_source_release text, p_source_published_at date, p_source_artifact_url text, p_source_metadata_url text, p_source_item_id_snapshot text, p_producer_name_snapshot text, p_steward_name_snapshot text, p_source_portal_snapshot text, p_retrieved_at timestamp with time zone, p_metadata_checked_at timestamp with time zone, p_license_identifier text, p_license_url text, p_reuse_status text, p_permitted_operations text[], p_intended_operations text[], p_attribution_text text, p_valid_from date, p_valid_until date, p_crs text, p_geometry_format text, p_feature_count integer, p_artifact_sha256 text, p_normalized_sha256 text, p_election_year integer, p_electoral_level text, p_reason_code text);

-- Revokes every privilege granted to the definers (including those on pre-existing tables/functions) and removes policy references.
DROP OWNED BY ayn_gis_registry_definer;
DROP OWNED BY ayn_gis_target_lookup_definer;
DROP OWNED BY ayn_gis_read_definer;
DROP OWNED BY ayn_gis_ingest_definer;
DROP ROLE ayn_gis_registry_definer;
DROP ROLE ayn_gis_target_lookup_definer;
DROP ROLE ayn_gis_read_definer;
DROP ROLE ayn_gis_ingest_definer;

COMMIT;
