-- Full synthetic GIS Registry V3 version/evidence/decision/archive lifecycle.
-- Disposable PostgreSQL 17.12 only. The fixture is rolled back in full.
BEGIN;

INSERT INTO ayn_office.workspaces(id,name)
VALUES ('gis-lifecycle-workspace','GIS lifecycle fixture');

INSERT INTO ayn_office.identities(subject,email,created_at)
VALUES ('gis-lifecycle-owner','gis-lifecycle-owner@example.invalid',ayn_office.epoch_seconds());

INSERT INTO ayn_office.mandates(
  id,subject,workspace_id,event_id,division_id,role,parent_id,starts_at,expires_at
) VALUES (
  'gis-lifecycle-owner-mandate','gis-lifecycle-owner','gis-lifecycle-workspace',
  NULL,NULL,'owner',NULL,ayn_office.epoch_seconds()-60,ayn_office.epoch_seconds()+3600
);

INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at)
VALUES (
  encode(sha256(convert_to(repeat('f',64),'UTF8')),'hex'),
  'gis-lifecycle-owner',ayn_office.epoch_seconds(),ayn_office.epoch_seconds()+1800
);

SELECT set_config('ayn.subject','gis-lifecycle-owner',true);
SELECT set_config('ayn.session_token',repeat('f',64),true);
SELECT set_config('ayn.mandate','gis-lifecycle-owner-mandate',true);
SET LOCAL ROLE ayn_staging_iam_agenda;

DO $gis_lifecycle$
DECLARE
  v_dataset constant uuid:='44444444-4444-4444-8444-444444444444';
  v_version constant uuid:='55555555-5555-4555-8555-555555555555';
  v_create text;
  v_submit text;
  v_result text;
  v_id text;
  v_refs jsonb:='{}'::jsonb;
  v_kind text;
  v_hash text:=repeat('a',64);
  v_permission_hash text:=repeat('b',64);
  v_archive text;
BEGIN
  SELECT result INTO v_create
  FROM ayn_office.gis_create_dataset(
    'gis-lifecycle-workspace',v_dataset,'administrative_boundary',
    'Synthetic producer','Synthetic steward','Synthetic portal',
    'lifecycle-source','Lifecycle dataset','https://example.invalid/dataset'
  );
  IF v_create<>'created' THEN RAISE EXCEPTION 'create expected created, got %',v_create; END IF;

  SELECT result INTO v_submit
  FROM ayn_office.gis_submit_dataset_version(
    'gis-lifecycle-workspace',v_dataset,v_version,
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
    'synthetic-release-1',DATE '2026-01-01',
    'https://example.invalid/artifact.geojson',
    'https://example.invalid/metadata.json',
    'lifecycle-source','Synthetic producer','Synthetic steward','Synthetic portal',
    statement_timestamp(),statement_timestamp(),
    'Synthetic permission record','https://example.invalid/license',
    'permission_granted',ARRAY['view_service','query_service']::text[],
    ARRAY['view_service']::text[],'Synthetic attribution',
    DATE '2026-01-01',NULL,'EPSG:4326','GeoJSON',1,
    v_hash,NULL,NULL,NULL,'initial_submission'
  );
  IF v_submit<>'submitted' THEN RAISE EXCEPTION 'submit expected submitted, got %',v_submit; END IF;

  -- An unresolved submission cannot be archived.
  BEGIN
    PERFORM * FROM ayn_office.gis_archive_dataset(
      'gis-lifecycle-workspace',v_dataset,
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2','archive_pending'
    );
    RAISE EXCEPTION 'archive unexpectedly accepted while version pending';
  EXCEPTION WHEN SQLSTATE '55000' THEN NULL;
  END;

  FOREACH v_kind IN ARRAY ARRAY[
    'license','permission','attribution','checksum',
    'crs','topology','feature_codes','source_metadata'
  ] LOOP
    v_id:='lifecycle-'||v_kind;
    PERFORM * FROM ayn_office.gis_record_dataset_version_evidence(
      'gis-lifecycle-workspace',v_dataset,v_version,v_id,
      (CASE v_kind
        WHEN 'license' THEN 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1'
        WHEN 'permission' THEN 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2'
        WHEN 'attribution' THEN 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3'
        WHEN 'checksum' THEN 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb4'
        WHEN 'crs' THEN 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb5'
        WHEN 'topology' THEN 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb6'
        WHEN 'feature_codes' THEN 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb7'
        ELSE 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb8'
      END)::uuid,
      v_kind,
      CASE v_kind
        WHEN 'license' THEN 'https://example.invalid/license'
        WHEN 'source_metadata' THEN 'https://example.invalid/metadata.json'
        ELSE 'urn:synthetic:'||v_kind
      END,
      CASE v_kind WHEN 'checksum' THEN v_hash WHEN 'permission' THEN v_permission_hash ELSE NULL END,
      'Synthetic test evidence only'
    );
    v_refs:=v_refs||jsonb_build_object(v_kind,v_id);
  END LOOP;


  -- Approval must reject an incomplete evidence set.
  BEGIN
    PERFORM * FROM ayn_office.gis_decide_dataset_version(
      'gis-lifecycle-workspace',v_dataset,v_version,
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa31',
      'approved_for_uat','missing_evidence',v_refs-'topology'
    );
    RAISE EXCEPTION 'approval unexpectedly accepted incomplete evidence';
  EXCEPTION WHEN SQLSTATE '22023' THEN NULL;
  END;

  -- Evidence references must resolve to the exact evidence ID and kind.
  BEGIN
    PERFORM * FROM ayn_office.gis_decide_dataset_version(
      'gis-lifecycle-workspace',v_dataset,v_version,
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa32',
      'approved_for_uat','wrong_evidence_binding',
      v_refs||jsonb_build_object('topology','does-not-exist')
    );
    RAISE EXCEPTION 'approval unexpectedly accepted an unbound evidence reference';
  EXCEPTION WHEN SQLSTATE '22023' THEN NULL;
  END;

  SELECT result INTO v_result
  FROM ayn_office.gis_decide_dataset_version(
    'gis-lifecycle-workspace',v_dataset,v_version,
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3',
    'approved_for_uat','synthetic_evidence_complete',v_refs
  );
  IF v_result<>'approved_for_uat' THEN
    RAISE EXCEPTION 'approval expected approved_for_uat, got %',v_result;
  END IF;

  -- Evidence ledger closes once a terminal decision exists.
  BEGIN
    PERFORM * FROM ayn_office.gis_record_dataset_version_evidence(
      'gis-lifecycle-workspace',v_dataset,v_version,'late-evidence',
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4','topology',
      'urn:synthetic:late',NULL,'Must be rejected'
    );
    RAISE EXCEPTION 'late evidence unexpectedly accepted';
  EXCEPTION WHEN SQLSTATE '55000' THEN NULL;
  END;

  SELECT result INTO v_archive
  FROM ayn_office.gis_archive_dataset(
    'gis-lifecycle-workspace',v_dataset,
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5','synthetic_archive'
  );
  IF v_archive<>'archived' THEN RAISE EXCEPTION 'archive expected archived, got %',v_archive; END IF;

  SELECT result INTO v_archive
  FROM ayn_office.gis_archive_dataset(
    'gis-lifecycle-workspace',v_dataset,
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5','synthetic_archive'
  );
  IF v_archive<>'replayed' THEN RAISE EXCEPTION 'archive replay expected replayed, got %',v_archive; END IF;

  BEGIN
    PERFORM * FROM ayn_office.gis_submit_dataset_version(
      'gis-lifecycle-workspace',v_dataset,
      '66666666-6666-4666-8666-666666666666',
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa6',
      'synthetic-release-2',DATE '2026-02-01',
      'https://example.invalid/artifact2.geojson',
      'https://example.invalid/metadata2.json',
      'lifecycle-source','Synthetic producer','Synthetic steward','Synthetic portal',
      statement_timestamp(),statement_timestamp(),
      'Synthetic permission record','https://example.invalid/license',
      'permission_granted',ARRAY['view_service']::text[],
      ARRAY['view_service']::text[],'Synthetic attribution',
      DATE '2026-02-01',NULL,'EPSG:4326','GeoJSON',1,
      repeat('c',64),NULL,NULL,NULL,'post_archive_submission'
    );
    RAISE EXCEPTION 'submission unexpectedly accepted after archive';
  EXCEPTION WHEN SQLSTATE '55000' THEN NULL;
  END;

  -- A returned/rejected version stays immutable; corrections use a new version_id.
  PERFORM * FROM ayn_office.gis_create_dataset(
    'gis-lifecycle-workspace','77777777-7777-4777-8777-777777777777',
    'administrative_boundary','Synthetic producer','Synthetic steward','Synthetic portal',
    'resubmit-source','Resubmission dataset','https://example.invalid/resubmit'
  );

  SELECT result INTO v_submit
  FROM ayn_office.gis_submit_dataset_version(
    'gis-lifecycle-workspace','77777777-7777-4777-8777-777777777777',
    '88888888-8888-4888-8888-888888888888',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa41',
    'synthetic-release-1',DATE '2026-01-01',
    'https://example.invalid/resubmit-v1.geojson',
    'https://example.invalid/resubmit-metadata.json',
    'resubmit-source','Synthetic producer','Synthetic steward','Synthetic portal',
    statement_timestamp(),statement_timestamp(),
    'Synthetic permission record','https://example.invalid/license',
    'permission_granted',ARRAY['view_service']::text[],
    ARRAY['view_service']::text[],'Synthetic attribution',
    DATE '2026-01-01',NULL,'EPSG:4326','GeoJSON',1,
    repeat('d',64),NULL,NULL,NULL,'initial_resubmission_test'
  );
  IF v_submit<>'submitted' THEN RAISE EXCEPTION 'first resubmission fixture expected submitted'; END IF;

  SELECT result INTO v_result
  FROM ayn_office.gis_decide_dataset_version(
    'gis-lifecycle-workspace','77777777-7777-4777-8777-777777777777',
    '88888888-8888-4888-8888-888888888888',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa42',
    'returned','needs_correction','{}'::jsonb
  );
  IF v_result<>'returned' THEN RAISE EXCEPTION 'returned decision expected returned'; END IF;

  SELECT result INTO v_submit
  FROM ayn_office.gis_submit_dataset_version(
    'gis-lifecycle-workspace','77777777-7777-4777-8777-777777777777',
    '99999999-9999-4999-8999-999999999999',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa43',
    'synthetic-release-2',DATE '2026-02-01',
    'https://example.invalid/resubmit-v2.geojson',
    'https://example.invalid/resubmit-metadata-v2.json',
    'resubmit-source','Synthetic producer','Synthetic steward','Synthetic portal',
    statement_timestamp(),statement_timestamp(),
    'Synthetic permission record','https://example.invalid/license',
    'permission_granted',ARRAY['view_service']::text[],
    ARRAY['view_service']::text[],'Synthetic attribution',
    DATE '2026-02-01',NULL,'EPSG:4326','GeoJSON',1,
    repeat('e',64),NULL,NULL,NULL,'corrected_resubmission'
  );
  IF v_submit<>'submitted' THEN
    RAISE EXCEPTION 'new version after returned decision expected submitted, got %',v_submit;
  END IF;

END;
$gis_lifecycle$;

RESET ROLE;
ROLLBACK;
