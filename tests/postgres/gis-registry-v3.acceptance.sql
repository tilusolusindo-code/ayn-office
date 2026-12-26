-- Isolated PostgreSQL 17.12 runtime acceptance for GIS Registry V3.
-- Runs only in the disposable CI database after proposal SQL has been installed.
-- Uses synthetic identities, workspace, source metadata and evidence.
BEGIN;

INSERT INTO ayn_office.workspaces(id,name)
VALUES ('gis-v3-test','GIS V3 synthetic workspace');

INSERT INTO ayn_office.identities(subject,email,created_at)
VALUES ('gis-v3-owner','gis-v3-owner@example.invalid',ayn_office.epoch_seconds()),
       ('gis-v3-target','gis-v3-target@example.invalid',ayn_office.epoch_seconds());

INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at)
VALUES
 ('gis-v3-owner-mandate','gis-v3-owner','gis-v3-test','owner',NULL,ayn_office.epoch_seconds()-60,ayn_office.epoch_seconds()+3600),
 ('gis-v3-target-mandate','gis-v3-target','gis-v3-test','assistant','gis-v3-owner-mandate',ayn_office.epoch_seconds()-60,ayn_office.epoch_seconds()+1800);

INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at)
VALUES (
  encode(sha256(convert_to(repeat('a',64),'UTF8')),'hex'),
  'gis-v3-owner',ayn_office.epoch_seconds(),ayn_office.epoch_seconds()+1800
);

SELECT set_config('ayn.subject','gis-v3-owner',false);
SELECT set_config('ayn.session_token',repeat('a',64),false);
SELECT set_config('ayn.mandate','gis-v3-owner-mandate',false);
SET ROLE ayn_staging_iam_agenda;

DO $gis_v3$
DECLARE
  v_result text;
  v_id uuid := '11111111-1111-4111-8111-111111111111';
  v_version uuid := '22222222-2222-4222-8222-222222222222';
  v_decision uuid;
  v_scope_event uuid := '33333333-3333-4333-8333-333333333333';
  v_revoke_event uuid := '44444444-4444-4444-8444-444444444444';
  v_artifact_sha text := repeat('a',64);
  v_permission_sha text := repeat('c',64);
  v_refs jsonb := '{
    "license":"e-license",
    "permission":"e-permission",
    "attribution":"e-attribution",
    "checksum":"e-checksum",
    "crs":"e-crs",
    "topology":"e-topology",
    "feature_codes":"e-feature-codes",
    "source_metadata":"e-source-metadata"
  }'::jsonb;
  k text;
  eid text;
  uri text;
  sha text;
BEGIN
  SELECT result INTO v_result
  FROM ayn_office.gis_create_dataset(
    'gis-v3-test',v_id,'administrative_boundary',
    'Synthetic producer','Synthetic steward','Synthetic portal',
    'synthetic-item-85','Synthetic Jakarta administrative boundaries',
    'https://example.invalid/dataset'
  );
  IF v_result <> 'created' THEN RAISE EXCEPTION 'dataset create expected created, got %',v_result; END IF;

  SELECT result INTO v_result
  FROM ayn_office.gis_create_dataset(
    'gis-v3-test',v_id,'administrative_boundary',
    'Synthetic producer','Synthetic steward','Synthetic portal',
    'synthetic-item-85','Synthetic Jakarta administrative boundaries',
    'https://example.invalid/dataset'
  );
  IF v_result <> 'replayed' THEN RAISE EXCEPTION 'dataset replay expected replayed, got %',v_result; END IF;

  BEGIN
    PERFORM * FROM ayn_office.gis_create_dataset(
      'gis-v3-test',v_id,'administrative_boundary',
      'Synthetic producer','Synthetic steward','Synthetic portal',
      'synthetic-item-85','Changed title','https://example.invalid/dataset'
    );
    RAISE EXCEPTION 'changed dataset replay payload was accepted';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;

  BEGIN
    INSERT INTO ayn_office.gis_datasets(
      workspace_id,dataset_id,dataset_kind,producer_name,steward_name,
      source_portal,source_item_id,jurisdiction_code,title,source_url,created_by_mandate_id
    ) VALUES (
      'gis-v3-test','55555555-5555-4555-8555-555555555555','administrative_boundary',
      'x','x','x','x','ID-JK','x','https://example.invalid/x','gis-v3-owner-mandate'
    );
    RAISE EXCEPTION 'direct application INSERT unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  SELECT result,decision_id INTO v_result,v_decision
  FROM ayn_office.gis_submit_dataset_version(
    p_workspace_id=>'gis-v3-test',p_dataset_id=>v_id,p_version_id=>v_version,
    p_request_id=>'66666666-6666-4666-8666-666666666666',
    p_source_release=>'synthetic-2025-s1',p_source_published_at=>'2025-06-30',
    p_source_artifact_url=>'https://example.invalid/boundaries.geojson',
    p_source_metadata_url=>'https://example.invalid/metadata',
    p_source_item_id_snapshot=>'synthetic-item-85',
    p_producer_name_snapshot=>'Synthetic producer',
    p_steward_name_snapshot=>'Synthetic steward',
    p_source_portal_snapshot=>'Synthetic portal',
    p_retrieved_at=>statement_timestamp(),p_metadata_checked_at=>statement_timestamp(),
    p_license_identifier=>'synthetic-permission-record',
    p_license_url=>'https://example.invalid/license',
    p_reuse_status=>'permission_granted',
    p_permitted_operations=>ARRAY['download']::text[],
    p_intended_operations=>ARRAY['download']::text[],
    p_attribution_text=>'Synthetic attribution for isolated tests',
    p_valid_from=>'2025-01-01',p_valid_until=>NULL::date,
    p_crs=>'EPSG:4326',p_geometry_format=>'GeoJSON',p_feature_count=>85,
    p_artifact_sha256=>v_artifact_sha,p_normalized_sha256=>repeat('b',64),
    p_election_year=>NULL::integer,p_electoral_level=>NULL::text,
    p_reason_code=>'synthetic-submit'
  );
  IF v_result <> 'submitted' OR v_decision IS NULL THEN
    RAISE EXCEPTION 'version submission failed: %',v_result;
  END IF;

  FOR k,eid,uri,sha IN
    SELECT * FROM (VALUES
      ('license','e-license','https://example.invalid/license',NULL::text),
      ('permission','e-permission','urn:synthetic:permission',v_permission_sha),
      ('attribution','e-attribution','urn:synthetic:attribution',NULL::text),
      ('checksum','e-checksum','urn:synthetic:checksum',v_artifact_sha),
      ('crs','e-crs','urn:synthetic:crs',NULL::text),
      ('topology','e-topology','urn:synthetic:topology',NULL::text),
      ('feature_codes','e-feature-codes','urn:synthetic:feature-codes',NULL::text),
      ('source_metadata','e-source-metadata','https://example.invalid/metadata',NULL::text)
    ) AS e(kind,evidence_id,evidence_uri,evidence_sha256)
  LOOP
    SELECT result INTO v_result
    FROM ayn_office.gis_record_dataset_version_evidence(
      'gis-v3-test',v_id,v_version,eid,gen_random_uuid(),k,uri,sha,NULL
    );
    IF v_result <> 'recorded' THEN RAISE EXCEPTION 'evidence % failed: %',k,v_result; END IF;
  END LOOP;

  SELECT result,decision_id INTO v_result,v_decision
  FROM ayn_office.gis_decide_dataset_version(
    'gis-v3-test',v_id,v_version,'77777777-7777-4777-8777-777777777777',
    'approved_for_uat','synthetic-approval',v_refs
  );
  IF v_result <> 'approved_for_uat' OR v_decision IS NULL THEN
    RAISE EXCEPTION 'version approval failed: %',v_result;
  END IF;

  SELECT result INTO v_result
  FROM ayn_office.gis_grant_dataset_scope(
    'gis-v3-test',v_scope_event,'88888888-8888-4888-8888-888888888888',
    'gis-v3-target-mandate',v_id,v_version,'synthetic-grant'
  );
  IF v_result <> 'granted' THEN RAISE EXCEPTION 'scope grant failed: %',v_result; END IF;

  IF (SELECT count(*) FROM ayn_office.gis_datasets WHERE workspace_id='gis-v3-test') <> 1 THEN
    RAISE EXCEPTION 'workspace RLS read did not return the created dataset';
  END IF;

  SELECT result INTO v_result
  FROM ayn_office.gis_revoke_dataset_scope(
    'gis-v3-test',v_revoke_event,'99999999-9999-4999-8999-999999999999',
    v_scope_event,'synthetic-revoke'
  );
  IF v_result <> 'revoked' THEN RAISE EXCEPTION 'scope revoke failed: %',v_result; END IF;

  SELECT result INTO v_result
  FROM ayn_office.gis_revoke_dataset_scope(
    'gis-v3-test',v_revoke_event,'99999999-9999-4999-8999-999999999999',
    v_scope_event,'synthetic-revoke'
  );
  IF v_result <> 'replayed' THEN RAISE EXCEPTION 'scope revoke replay failed: %',v_result; END IF;

  BEGIN
    PERFORM * FROM ayn_office.gis_revoke_dataset_scope(
      'gis-v3-test','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',v_scope_event,'second-revoke'
    );
    RAISE EXCEPTION 'second distinct revoke unexpectedly succeeded';
  EXCEPTION WHEN object_not_in_prerequisite_state THEN NULL;
  END;
END;
$gis_v3$;

RESET ROLE;
COMMIT;
