-- Durable synthetic fixture shared by two independent PostgreSQL sessions.
-- Disposable CI database only; cleanup is performed by the concurrency runner.
BEGIN;
INSERT INTO ayn_office.workspaces(id,name)
VALUES ('gis-concurrency-workspace','GIS concurrency fixture');
INSERT INTO ayn_office.identities(subject,email,created_at)
VALUES ('gis-concurrency-owner','gis-concurrency-owner@example.invalid',ayn_office.epoch_seconds());
INSERT INTO ayn_office.identities(subject,email,created_at)
VALUES ('gis-concurrency-target','gis-concurrency-target@example.invalid',ayn_office.epoch_seconds());
INSERT INTO ayn_office.mandates(
  id,subject,workspace_id,event_id,division_id,role,parent_id,starts_at,expires_at
) VALUES (
  'gis-concurrency-owner-mandate','gis-concurrency-owner','gis-concurrency-workspace',
  NULL,NULL,'owner',NULL,ayn_office.epoch_seconds()-60,ayn_office.epoch_seconds()+3600
);
INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at)
VALUES (
  encode(sha256(convert_to(repeat('c',64),'UTF8')),'hex'),
  'gis-concurrency-target',ayn_office.epoch_seconds(),ayn_office.epoch_seconds()+1800
),
(
  encode(sha256(convert_to(repeat('a',64),'UTF8')),'hex'),
  'gis-concurrency-owner',ayn_office.epoch_seconds(),ayn_office.epoch_seconds()+1800
);
SELECT set_config('ayn.subject','gis-concurrency-owner',true);
SELECT set_config('ayn.session_token',repeat('a',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-owner-mandate',true);
-- Synthetic target mandate for target-revocation race coverage.
INSERT INTO ayn_office.mandates(
  id,subject,workspace_id,event_id,division_id,role,parent_id,starts_at,expires_at
) VALUES (
  'gis-concurrency-target-mandate','gis-concurrency-target','gis-concurrency-workspace',
  NULL,NULL,'assistant','gis-concurrency-owner-mandate',
  ayn_office.epoch_seconds()-60,ayn_office.epoch_seconds()+1800
);

INSERT INTO ayn_office.mandates(
  id,subject,workspace_id,event_id,division_id,role,parent_id,starts_at,expires_at
) VALUES (
  'gis-concurrency-target2-mandate','gis-concurrency-target','gis-concurrency-workspace',
  NULL,NULL,'assistant','gis-concurrency-owner-mandate',
  ayn_office.epoch_seconds()-60,ayn_office.epoch_seconds()+1800
);

INSERT INTO ayn_office.mandates(
  id,subject,workspace_id,event_id,division_id,role,parent_id,starts_at,expires_at
) VALUES (
  'gis-concurrency-target3-mandate','gis-concurrency-target','gis-concurrency-workspace',
  NULL,NULL,'assistant','gis-concurrency-owner-mandate',
  ayn_office.epoch_seconds()-60,ayn_office.epoch_seconds()+1800
);

INSERT INTO ayn_office.mandates(
  id,subject,workspace_id,event_id,division_id,role,parent_id,starts_at,expires_at
) VALUES
  ('gis-concurrency-target4-mandate','gis-concurrency-target','gis-concurrency-workspace',NULL,NULL,'assistant','gis-concurrency-owner-mandate',ayn_office.epoch_seconds()-60,ayn_office.epoch_seconds()+1800),
  ('gis-concurrency-target5-mandate','gis-concurrency-target','gis-concurrency-workspace',NULL,NULL,'assistant','gis-concurrency-owner-mandate',ayn_office.epoch_seconds()-60,ayn_office.epoch_seconds()+1800);


INSERT INTO ayn_office.mandates(id,subject,workspace_id,event_id,division_id,role,parent_id,starts_at,expires_at) VALUES
 ('gis-concurrency-target6-mandate','gis-concurrency-target','gis-concurrency-workspace',NULL,NULL,'assistant','gis-concurrency-owner-mandate',ayn_office.epoch_seconds()-60,ayn_office.epoch_seconds()+1800),
 ('gis-concurrency-target7-mandate','gis-concurrency-target','gis-concurrency-workspace',NULL,NULL,'assistant','gis-concurrency-owner-mandate',ayn_office.epoch_seconds()-60,ayn_office.epoch_seconds()+1800);

INSERT INTO ayn_office.mandates(id,subject,workspace_id,event_id,division_id,role,parent_id,starts_at,expires_at) VALUES
 ('gis-concurrency-target8-mandate','gis-concurrency-target','gis-concurrency-workspace',NULL,NULL,'assistant','gis-concurrency-owner-mandate',ayn_office.epoch_seconds()-60,ayn_office.epoch_seconds()+1800),
 ('gis-concurrency-target9-mandate','gis-concurrency-target','gis-concurrency-workspace',NULL,NULL,'assistant','gis-concurrency-owner-mandate',ayn_office.epoch_seconds()-60,ayn_office.epoch_seconds()+1800),
 ('gis-concurrency-target10-mandate','gis-concurrency-target','gis-concurrency-workspace',NULL,NULL,'assistant','gis-concurrency-owner-mandate',ayn_office.epoch_seconds()-60,ayn_office.epoch_seconds()+1800);

-- Dataset is intentionally not created here; the concurrent create race creates it.

-- Approved synthetic dataset/version fixture for scope grant/revoke races.
-- Kept separate from the create/submit race dataset.
SET LOCAL ROLE ayn_staging_iam_agenda;
DO $scope_fixture$
DECLARE
  ds constant uuid:='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1';
  ver constant uuid:='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2';
  refs jsonb:='{}'::jsonb;
  kind text;
  result_text text;
BEGIN
  SELECT result INTO result_text FROM ayn_office.gis_create_dataset(
    'gis-concurrency-workspace',ds,'administrative_boundary',
    'Synthetic producer','Synthetic steward','Synthetic portal',
    'scope-race-source','Scope race dataset','https://example.invalid/scope-race'
  );
  IF result_text<>'created' THEN RAISE EXCEPTION 'scope fixture create failed: %',result_text; END IF;

  SELECT result INTO result_text FROM ayn_office.gis_submit_dataset_version(
    'gis-concurrency-workspace',ds,ver,
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee3',
    'scope-race-release-1',DATE '2026-01-01',
    'https://example.invalid/scope-race.geojson',
    'https://example.invalid/scope-race-metadata.json',
    'scope-race-source','Synthetic producer','Synthetic steward','Synthetic portal',
    statement_timestamp(),statement_timestamp(),
    'Synthetic permission record','https://example.invalid/license',
    'permission_granted',ARRAY['view_service']::text[],
    ARRAY['view_service']::text[],'Synthetic attribution',
    DATE '2026-01-01',NULL,'EPSG:4326','GeoJSON',1,
    repeat('a',64),NULL,NULL,NULL,'scope_race_submission'
  );
  IF result_text<>'submitted' THEN RAISE EXCEPTION 'scope fixture submit failed: %',result_text; END IF;

  FOREACH kind IN ARRAY ARRAY[
    'license','permission','attribution','checksum',
    'crs','topology','feature_codes','source_metadata'
  ] LOOP
    PERFORM * FROM ayn_office.gis_record_dataset_version_evidence(
      'gis-concurrency-workspace',ds,ver,'scope-'||kind,
      (CASE kind
        WHEN 'license' THEN 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee11'
        WHEN 'permission' THEN 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee12'
        WHEN 'attribution' THEN 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee13'
        WHEN 'checksum' THEN 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee14'
        WHEN 'crs' THEN 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee15'
        WHEN 'topology' THEN 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee16'
        WHEN 'feature_codes' THEN 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee17'
        ELSE 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee18'
      END)::uuid,
      kind,
      CASE kind WHEN 'license' THEN 'https://example.invalid/license'
        WHEN 'source_metadata' THEN 'https://example.invalid/scope-race-metadata.json'
        ELSE 'urn:synthetic:'||kind END,
      CASE kind WHEN 'checksum' THEN repeat('a',64)
        WHEN 'permission' THEN repeat('b',64) ELSE NULL END,
      'Synthetic scope race evidence'
    );
    refs:=refs||jsonb_build_object(kind,'scope-'||kind);
  END LOOP;

  -- Ingest synthetic GeoJSON while the version is submitted and awaiting decision.
  PERFORM ayn_office.gis_store_geometry_payload(
    'gis-concurrency-workspace',ds,ver,
    '{"type":"FeatureCollection","features":[{"type":"Feature","id":"a","properties":{},"geometry":{"type":"Polygon","coordinates":[[[0,0],[1,0],[1,1],[0,1],[0,0]]]}}]}'::jsonb,
    '{"features":[{"geometry":{"coordinates":[[[0,0],[1,0],[1,1],[0,1],[0,0]]],"type":"Polygon"},"id":"a","properties":{},"type":"Feature"}],"type":"FeatureCollection"}',
    1,5,
    encode(sha256(convert_to('{"features":[{"geometry":{"coordinates":[[[0,0],[1,0],[1,1],[0,1],[0,0]]],"type":"Polygon"},"id":"a","properties":{},"type":"Feature"}],"type":"FeatureCollection"}','UTF8')),'hex'),
    octet_length('{"features":[{"geometry":{"coordinates":[[[0,0],[1,0],[1,1],[0,1],[0,0]]],"type":"Polygon"},"id":"a","properties":{},"type":"Feature"}],"type":"FeatureCollection"}'),
    'ayn-geojson-polygon-v1'
  );

  SELECT result INTO result_text FROM ayn_office.gis_decide_dataset_version(
    'gis-concurrency-workspace',ds,ver,
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee4',
    'approved_for_uat','synthetic_scope_fixture_approved',refs
  );
  IF result_text<>'approved_for_uat' THEN RAISE EXCEPTION 'scope fixture approval failed: %',result_text; END IF;

  SELECT result INTO result_text FROM ayn_office.gis_grant_dataset_scope(
    'gis-concurrency-workspace','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee5',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee6',
    'gis-concurrency-owner-mandate',ds,ver,'scope_race_initial_grant'
  );
  IF result_text<>'granted' THEN RAISE EXCEPTION 'scope fixture grant failed: %',result_text; END IF;

  SELECT result INTO result_text FROM ayn_office.gis_grant_dataset_scope(
    'gis-concurrency-workspace','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee9',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee10',
    'gis-concurrency-target2-mandate',ds,ver,'scope_race_target2_grant'
  );
  IF result_text<>'granted' THEN RAISE EXCEPTION 'target2 scope fixture grant failed: %',result_text; END IF;

  SELECT result INTO result_text FROM ayn_office.gis_grant_dataset_scope(
    'gis-concurrency-workspace','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeea5',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeea6',
    'gis-concurrency-target3-mandate',ds,ver,'scope_race_target3_grant'
  );
  IF result_text<>'granted' THEN RAISE EXCEPTION 'target3 scope fixture grant failed: %',result_text; END IF;

  SELECT result INTO result_text FROM ayn_office.gis_grant_dataset_scope(
    'gis-concurrency-workspace','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeea9',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeaa','gis-concurrency-target4-mandate',ds,ver,'scope_race_target4_grant'
  );
  IF result_text<>'granted' THEN RAISE EXCEPTION 'target4 scope fixture grant failed: %',result_text; END IF;
  SELECT result INTO result_text FROM ayn_office.gis_grant_dataset_scope(
    'gis-concurrency-workspace','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeab',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeac','gis-concurrency-target5-mandate',ds,ver,'scope_race_target5_grant'
  );
  IF result_text<>'granted' THEN RAISE EXCEPTION 'target5 scope fixture grant failed: %',result_text; END IF;

  SELECT result INTO result_text FROM ayn_office.gis_grant_dataset_scope(
    'gis-concurrency-workspace','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeead',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeae','gis-concurrency-target6-mandate',ds,ver,'scope_race_target6_grant'
  );
  IF result_text<>'granted' THEN RAISE EXCEPTION 'target6 scope fixture grant failed: %',result_text; END IF;
  SELECT result INTO result_text FROM ayn_office.gis_grant_dataset_scope(
    'gis-concurrency-workspace','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeaf',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeea0','gis-concurrency-target7-mandate',ds,ver,'scope_race_target7_grant'
  );
  IF result_text<>'granted' THEN RAISE EXCEPTION 'target7 scope fixture grant failed: %',result_text; END IF;

  -- Prove each independently granted test mandate can read before races start.
  PERFORM set_config('ayn.subject','gis-concurrency-target',true);
  PERFORM set_config('ayn.session_token',repeat('c',64),true);
  PERFORM set_config('ayn.mandate','gis-concurrency-target4-mandate',true);
  IF NOT ayn_office.gis_can_read_dataset_version(
    'gis-concurrency-workspace','gis-concurrency-target4-mandate',ds,ver
  ) THEN RAISE EXCEPTION 'target4 geometry authorization fixture invalid'; END IF;
  PERFORM set_config('ayn.mandate','gis-concurrency-target5-mandate',true);
  IF NOT ayn_office.gis_can_read_dataset_version(
    'gis-concurrency-workspace','gis-concurrency-target5-mandate',ds,ver
  ) THEN RAISE EXCEPTION 'target5 geometry authorization fixture invalid'; END IF;
  PERFORM set_config('ayn.mandate','gis-concurrency-target6-mandate',true);
  IF NOT ayn_office.gis_can_read_dataset_version(
    'gis-concurrency-workspace','gis-concurrency-target6-mandate',ds,ver
  ) THEN RAISE EXCEPTION 'target6 geometry authorization fixture invalid'; END IF;
  PERFORM set_config('ayn.mandate','gis-concurrency-target7-mandate',true);
  IF NOT ayn_office.gis_can_read_dataset_version(
    'gis-concurrency-workspace','gis-concurrency-target7-mandate',ds,ver
  ) THEN RAISE EXCEPTION 'target7 geometry authorization fixture invalid'; END IF;
  PERFORM set_config('ayn.subject','gis-concurrency-owner',true);
  PERFORM set_config('ayn.session_token',repeat('a',64),true);
  PERFORM set_config('ayn.mandate','gis-concurrency-owner-mandate',true);
END;
$scope_fixture$;

-- Separate submitted-but-unapproved version for approval-versus-ingestion races.
DO $approval_race_fixture$
DECLARE
  ds constant uuid:='eeeeeeee-eeee-4eee-8eee-eeeeeeeeee51';
  ver constant uuid:='eeeeeeee-eeee-4eee-8eee-eeeeeeeeee52';
  refs jsonb:='{}'::jsonb;
  kind text;
  result_text text;
BEGIN
  SELECT result INTO result_text FROM ayn_office.gis_create_dataset(
    'gis-concurrency-workspace',ds,'administrative_boundary',
    'Synthetic producer','Synthetic steward','Synthetic portal',
    'approval-race-source','Approval race dataset','https://example.invalid/approval-race'
  );
  IF result_text<>'created' THEN RAISE EXCEPTION 'approval race create failed: %',result_text; END IF;
  SELECT result INTO result_text FROM ayn_office.gis_submit_dataset_version(
    'gis-concurrency-workspace',ds,ver,'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee53',
    'approval-race-release',DATE '2026-01-01',
    'https://example.invalid/approval-race.geojson',
    'https://example.invalid/approval-race-metadata.json',
    'approval-race-source','Synthetic producer','Synthetic steward','Synthetic portal',
    statement_timestamp(),statement_timestamp(),'Synthetic permission record','https://example.invalid/license',
    'permission_granted',ARRAY['view_service']::text[],ARRAY['view_service']::text[],
    'Synthetic attribution',DATE '2026-01-01',NULL,'EPSG:4326','GeoJSON',1,
    repeat('a',64),NULL,NULL,NULL,'approval_race_submission'
  );
  IF result_text<>'submitted' THEN RAISE EXCEPTION 'approval race submit failed: %',result_text; END IF;
  FOREACH kind IN ARRAY ARRAY['license','permission','attribution','checksum','crs','topology','feature_codes','source_metadata'] LOOP
    PERFORM * FROM ayn_office.gis_record_dataset_version_evidence(
      'gis-concurrency-workspace',ds,ver,'approval-'||kind,
      (CASE kind
        WHEN 'license' THEN 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee61'
        WHEN 'permission' THEN 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee62'
        WHEN 'attribution' THEN 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee63'
        WHEN 'checksum' THEN 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee64'
        WHEN 'crs' THEN 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee65'
        WHEN 'topology' THEN 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee66'
        WHEN 'feature_codes' THEN 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee67'
        ELSE 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee68'
      END)::uuid,
      kind,
      CASE kind WHEN 'license' THEN 'https://example.invalid/license'
        WHEN 'source_metadata' THEN 'https://example.invalid/approval-race-metadata.json'
        ELSE 'urn:synthetic:'||kind END,
      CASE kind WHEN 'checksum' THEN repeat('a',64)
        WHEN 'permission' THEN repeat('b',64) ELSE NULL END,
      'Synthetic approval race evidence'
    );
    refs:=refs||jsonb_build_object(kind,'approval-'||kind);
  END LOOP;
  -- Evidence IDs are persisted in this fixture; independent sessions pass them explicitly.
END;
$approval_race_fixture$;

-- Second independent submitted-but-unapproved version (own dataset: one pending version per dataset)
-- so the ingestion-first and approval-first Race A scenarios never share state.
DO $approval_race2_fixture2$
DECLARE
  ds constant uuid:='eeeeeeee-eeee-4eee-8eee-eeeeeeeeed10';
  ver constant uuid:='eeeeeeee-eeee-4eee-8eee-eeeeeeeeed11';
  refs jsonb:='{}'::jsonb;
  kind text;
  result_text text;
BEGIN
  SELECT result INTO result_text FROM ayn_office.gis_create_dataset(
    'gis-concurrency-workspace',ds,'administrative_boundary',
    'Synthetic producer','Synthetic steward','Synthetic portal',
    'approval2-race-source','Approval race dataset 2','https://example.invalid/approval2-race'
  );
  IF result_text<>'created' THEN RAISE EXCEPTION 'approval race 2 create failed: %',result_text; END IF;
  SELECT result INTO result_text FROM ayn_office.gis_submit_dataset_version(
    'gis-concurrency-workspace',ds,ver,'eeeeeeee-eeee-4eee-8eee-eeeeeeeeed12',
    'approval2-race-release',DATE '2026-01-01',
    'https://example.invalid/approval2-race.geojson',
    'https://example.invalid/approval2-race-metadata.json',
    'approval2-race-source','Synthetic producer','Synthetic steward','Synthetic portal',
    statement_timestamp(),statement_timestamp(),'Synthetic permission record','https://example.invalid/license',
    'permission_granted',ARRAY['view_service']::text[],ARRAY['view_service']::text[],
    'Synthetic attribution',DATE '2026-01-01',NULL,'EPSG:4326','GeoJSON',1,
    repeat('a',64),NULL,NULL,NULL,'approval_race2_submission'
  );
  IF result_text<>'submitted' THEN RAISE EXCEPTION 'approval race 2 submit failed: %',result_text; END IF;
  FOREACH kind IN ARRAY ARRAY['license','permission','attribution','checksum','crs','topology','feature_codes','source_metadata'] LOOP
    PERFORM * FROM ayn_office.gis_record_dataset_version_evidence(
      'gis-concurrency-workspace',ds,ver,'approval2-'||kind,
      (CASE kind
        WHEN 'license' THEN 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeed21'
        WHEN 'permission' THEN 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeed22'
        WHEN 'attribution' THEN 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeed23'
        WHEN 'checksum' THEN 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeed24'
        WHEN 'crs' THEN 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeed25'
        WHEN 'topology' THEN 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeed26'
        WHEN 'feature_codes' THEN 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeed27'
        ELSE 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeed28'
      END)::uuid,
      kind,
      CASE kind WHEN 'license' THEN 'https://example.invalid/license'
        WHEN 'source_metadata' THEN 'https://example.invalid/approval2-race-metadata.json'
        ELSE 'urn:synthetic:'||kind END,
      CASE kind WHEN 'checksum' THEN repeat('a',64)
        WHEN 'permission' THEN repeat('b',64) ELSE NULL END,
      'Synthetic approval race 2 evidence'
    );
    refs:=refs||jsonb_build_object(kind,'approval2-'||kind);
  END LOOP;
  -- Evidence IDs are persisted in this fixture; independent sessions pass them explicitly.
END;
$approval_race2_fixture2$;

-- Dedicated Worker HTTP fixtures. All records and geometry remain synthetic.
DO $worker_geometry_fixture$
DECLARE
  ds constant uuid:='eeeeeeee-eeee-4eee-8eee-eeeeeeeeee91';
  ver constant uuid:='eeeeeeee-eeee-4eee-8eee-eeeeeeeeee92';
  empty_ver constant uuid:='eeeeeeee-eeee-4eee-8eee-eeeeeeeeee94';
  refs jsonb:='{}'::jsonb;
  kind text;
  result_text text;
  payload constant text:='{"features":[{"geometry":{"coordinates":[[[0,0],[1,0],[1,1],[0,1],[0,0]]],"type":"Polygon"},"id":"worker-fixture","properties":{},"type":"Feature"}],"type":"FeatureCollection"}';
BEGIN
  SELECT result INTO result_text FROM ayn_office.gis_create_dataset(
    'gis-concurrency-workspace',ds,'administrative_boundary',
    'Synthetic worker producer','Synthetic worker steward','Synthetic worker portal',
    'worker-http-source','Worker HTTP dataset','https://example.invalid/worker-http'
  );
  IF result_text<>'created' THEN RAISE EXCEPTION 'worker fixture create failed: %',result_text; END IF;

  SELECT result INTO result_text FROM ayn_office.gis_submit_dataset_version(
    'gis-concurrency-workspace',ds,ver,'ffffffff-ffff-4fff-8fff-fffffffffff6',
    'worker-release-1',DATE '2026-01-01',
    'https://example.invalid/worker.geojson','https://example.invalid/worker-metadata.json',
    'worker-http-source','Synthetic worker producer','Synthetic worker steward','Synthetic worker portal',
    statement_timestamp(),statement_timestamp(),'Synthetic permission record','https://example.invalid/license',
    'permission_granted',ARRAY['view_service']::text[],ARRAY['view_service']::text[],
    'Synthetic worker attribution',DATE '2026-01-01',NULL,'EPSG:4326','GeoJSON',1,
    repeat('a',64),NULL,NULL,NULL,'worker_http_submission'
  );
  IF result_text<>'submitted' THEN RAISE EXCEPTION 'worker version submit failed: %',result_text; END IF;

  FOREACH kind IN ARRAY ARRAY['license','permission','attribution','checksum','crs','topology','feature_codes','source_metadata'] LOOP
    PERFORM * FROM ayn_office.gis_record_dataset_version_evidence(
      'gis-concurrency-workspace',ds,ver,'worker-v1-'||kind,
      (CASE kind
        WHEN 'license' THEN 'ffffffff-ffff-4fff-8fff-fffffffffff7'
        WHEN 'permission' THEN 'ffffffff-ffff-4fff-8fff-fffffffffff8'
        WHEN 'attribution' THEN 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeea4'
        WHEN 'checksum' THEN 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeea5'
        WHEN 'crs' THEN 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeea6'
        WHEN 'topology' THEN 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeea7'
        WHEN 'feature_codes' THEN 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeea8'
        ELSE 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeea9'
      END)::uuid,
      kind,
      CASE kind WHEN 'license' THEN 'https://example.invalid/license'
        WHEN 'source_metadata' THEN 'https://example.invalid/worker-metadata.json'
        ELSE 'urn:synthetic:worker:'||kind END,
      CASE kind WHEN 'checksum' THEN repeat('a',64)
        WHEN 'permission' THEN repeat('b',64) ELSE NULL END,
      'Synthetic Worker HTTP evidence'
    );
    refs:=refs||jsonb_build_object(kind,'worker-v1-'||kind);
  END LOOP;

  PERFORM ayn_office.gis_store_geometry_payload(
    'gis-concurrency-workspace',ds,ver,
    '{"type":"FeatureCollection","features":[{"type":"Feature","id":"worker-fixture","properties":{},"geometry":{"type":"Polygon","coordinates":[[[0,0],[1,0],[1,1],[0,1],[0,0]]]}}]}'::jsonb,
    payload,1,5,encode(sha256(convert_to(payload,'UTF8')),'hex'),
    octet_length(payload),'ayn-geojson-polygon-v1'
  );
  SELECT result INTO result_text FROM ayn_office.gis_decide_dataset_version(
    'gis-concurrency-workspace',ds,ver,'eeeeeeee-eeee-4eee-8eee-eeeeeeeeed01',
    'approved_for_uat','worker_fixture_approved',refs
  );
  IF result_text<>'approved_for_uat' THEN RAISE EXCEPTION 'worker v1 approval failed: %',result_text; END IF;

  -- A separately approved version intentionally has no stored geometry payload.
  refs:='{}'::jsonb;
  SELECT result INTO result_text FROM ayn_office.gis_submit_dataset_version(
    'gis-concurrency-workspace',ds,empty_ver,'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeab',
    'worker-release-empty',DATE '2026-01-01',
    'https://example.invalid/worker-empty.geojson','https://example.invalid/worker-empty-metadata.json',
    'worker-http-source','Synthetic worker producer','Synthetic worker steward','Synthetic worker portal',
    statement_timestamp(),statement_timestamp(),'Synthetic permission record','https://example.invalid/license',
    'permission_granted',ARRAY['view_service']::text[],ARRAY['view_service']::text[],
    'Synthetic worker attribution',DATE '2026-01-01',NULL,'EPSG:4326','GeoJSON',1,
    repeat('c',64),NULL,NULL,NULL,'worker_empty_submission'
  );
  IF result_text<>'submitted' THEN RAISE EXCEPTION 'worker empty version submit failed: %',result_text; END IF;
  FOREACH kind IN ARRAY ARRAY['license','permission','attribution','checksum','crs','topology','feature_codes','source_metadata'] LOOP
    PERFORM * FROM ayn_office.gis_record_dataset_version_evidence(
      'gis-concurrency-workspace',ds,empty_ver,'worker-empty-'||kind,
      (CASE kind
        WHEN 'license' THEN 'ffffffff-ffff-4fff-8fff-fffffffffe01'
        WHEN 'permission' THEN 'ffffffff-ffff-4fff-8fff-fffffffffe02'
        WHEN 'attribution' THEN 'ffffffff-ffff-4fff-8fff-fffffffffe03'
        WHEN 'checksum' THEN 'ffffffff-ffff-4fff-8fff-fffffffffe04'
        WHEN 'crs' THEN 'ffffffff-ffff-4fff-8fff-fffffffffe05'
        WHEN 'topology' THEN 'ffffffff-ffff-4fff-8fff-fffffffffe06'
        WHEN 'feature_codes' THEN 'ffffffff-ffff-4fff-8fff-fffffffffe07'
        ELSE 'ffffffff-ffff-4fff-8fff-fffffffffe08'
      END)::uuid,
      kind,
      CASE kind WHEN 'license' THEN 'https://example.invalid/license'
        WHEN 'source_metadata' THEN 'https://example.invalid/worker-empty-metadata.json'
        ELSE 'urn:synthetic:worker-empty:'||kind END,
      CASE kind WHEN 'checksum' THEN repeat('c',64)
        WHEN 'permission' THEN repeat('d',64) ELSE NULL END,
      'Synthetic Worker empty-payload evidence'
    );
    refs:=refs||jsonb_build_object(kind,'worker-empty-'||kind);
  END LOOP;
  SELECT result INTO result_text FROM ayn_office.gis_decide_dataset_version(
    'gis-concurrency-workspace',ds,empty_ver,'eeeeeeee-eeee-4eee-8eee-eeeeeeeeed02',
    'approved_for_uat','worker_empty_fixture_approved',refs
  );
  IF result_text<>'approved_for_uat' THEN RAISE EXCEPTION 'worker empty version approval failed: %',result_text; END IF;

  SELECT result INTO result_text FROM ayn_office.gis_grant_dataset_scope(
    'gis-concurrency-workspace','eeeeeeee-eeee-4eee-8eee-eeeeeeeeed03',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeed04',
    'gis-concurrency-target8-mandate',ds,ver,'worker_target8_grant'
  );
  IF result_text<>'granted' THEN RAISE EXCEPTION 'worker target8 grant failed: %',result_text; END IF;
  SELECT result INTO result_text FROM ayn_office.gis_grant_dataset_scope(
    'gis-concurrency-workspace','eeeeeeee-eeee-4eee-8eee-eeeeeeeeed05',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeed06',
    'gis-concurrency-target9-mandate',ds,ver,'worker_target9_grant'
  );
  IF result_text<>'granted' THEN RAISE EXCEPTION 'worker target9 grant failed: %',result_text; END IF;
  SELECT result INTO result_text FROM ayn_office.gis_grant_dataset_scope(
    'gis-concurrency-workspace','eeeeeeee-eeee-4eee-8eee-eeeeeeeeed07',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeed08',
    'gis-concurrency-target10-mandate',ds,ver,'worker_target10_grant'
  );
  IF result_text<>'granted' THEN RAISE EXCEPTION 'worker target10 grant failed: %',result_text; END IF;
  SELECT result INTO result_text FROM ayn_office.gis_grant_dataset_scope(
    'gis-concurrency-workspace','eeeeeeee-eeee-4eee-8eee-eeeeeeeeed09',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeed0a',
    'gis-concurrency-target10-mandate',ds,empty_ver,'worker_target10_empty_version_grant'
  );
  IF result_text<>'granted' THEN RAISE EXCEPTION 'worker target10 empty-version grant failed: %',result_text; END IF;
END;
$worker_geometry_fixture$;

RESET ROLE;

COMMIT;
