-- Positive authenticated-session RLS and Worker-role command acceptance.
-- Disposable PostgreSQL 17.12 only. Synthetic records; entire fixture rolls back.
BEGIN;

INSERT INTO ayn_office.workspaces(id,name)
VALUES ('gis-positive-workspace','GIS positive-session fixture'),
       ('gis-positive-other-workspace','GIS isolation fixture');

INSERT INTO ayn_office.identities(subject,email,created_at)
VALUES ('gis-positive-owner','gis-positive-owner@example.invalid',ayn_office.epoch_seconds()),
       ('gis-positive-other-owner','gis-positive-other-owner@example.invalid',ayn_office.epoch_seconds());

INSERT INTO ayn_office.mandates(
  id,subject,workspace_id,event_id,division_id,role,parent_id,starts_at,expires_at
) VALUES (
  'gis-positive-owner-mandate','gis-positive-owner','gis-positive-workspace',
  NULL,NULL,'owner',NULL,ayn_office.epoch_seconds()-60,ayn_office.epoch_seconds()+3600
),(
  'gis-positive-other-owner-mandate','gis-positive-other-owner','gis-positive-other-workspace',
  NULL,NULL,'owner',NULL,ayn_office.epoch_seconds()-60,ayn_office.epoch_seconds()+3600
);

INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at)
VALUES (
  encode(sha256(convert_to(repeat('d',64),'UTF8')),'hex'),
  'gis-positive-owner',ayn_office.epoch_seconds(),ayn_office.epoch_seconds()+1800
),(
  encode(sha256(convert_to(repeat('e',64),'UTF8')),'hex'),
  'gis-positive-other-owner',ayn_office.epoch_seconds(),ayn_office.epoch_seconds()+1800
);

-- Establish verified synthetic session context before insert guards validate seed rows.
SELECT set_config('ayn.subject','gis-positive-owner',true);
SELECT set_config('ayn.session_token',repeat('d',64),true);
SELECT set_config('ayn.mandate','gis-positive-owner-mandate',true);

-- Seed each workspace under its own verified synthetic session context.
INSERT INTO ayn_office.gis_datasets(
  workspace_id,dataset_id,dataset_kind,producer_name,steward_name,source_portal,
  source_item_id,jurisdiction_code,title,source_url,created_by_mandate_id
) VALUES (
  'gis-positive-workspace','11111111-1111-4111-8111-111111111111',
  'administrative_boundary','Synthetic producer','Synthetic steward','Synthetic portal',
  'positive-visible','ID-JK','Visible synthetic dataset','https://example.invalid/visible',
  'gis-positive-owner-mandate'
);

SELECT set_config('ayn.subject','gis-positive-other-owner',true);
SELECT set_config('ayn.session_token',repeat('e',64),true);
SELECT set_config('ayn.mandate','gis-positive-other-owner-mandate',true);

INSERT INTO ayn_office.gis_datasets(
  workspace_id,dataset_id,dataset_kind,producer_name,steward_name,source_portal,
  source_item_id,jurisdiction_code,title,source_url,created_by_mandate_id
) VALUES (
  'gis-positive-other-workspace','22222222-2222-4222-8222-222222222222',
  'administrative_boundary','Synthetic producer','Synthetic steward','Synthetic portal',
  'positive-hidden','ID-JK','Other workspace dataset','https://example.invalid/hidden',
  'gis-positive-other-owner-mandate'
);

-- Restore the first workspace session for the RLS and Worker command assertions.
SELECT set_config('ayn.subject','gis-positive-owner',true);
SELECT set_config('ayn.session_token',repeat('d',64),true);
SELECT set_config('ayn.mandate','gis-positive-owner-mandate',true);

SET LOCAL ROLE ayn_staging_iam_agenda;

DO $gis_positive$
DECLARE visible_count bigint; hidden_count bigint; command_result text; replay_result text;
BEGIN
  SELECT count(*) INTO visible_count
  FROM ayn_office.gis_datasets
  WHERE workspace_id='gis-positive-workspace';
  IF visible_count <> 1 THEN
    RAISE EXCEPTION 'Authenticated owner should see exactly one own-workspace dataset; got %',visible_count;
  END IF;

  SELECT count(*) INTO hidden_count
  FROM ayn_office.gis_datasets
  WHERE workspace_id='gis-positive-other-workspace';
  IF hidden_count <> 0 THEN
    RAISE EXCEPTION 'Authenticated owner can see another workspace dataset: %',hidden_count;
  END IF;

  SELECT result INTO command_result
  FROM ayn_office.gis_create_dataset(
    'gis-positive-workspace','33333333-3333-4333-8333-333333333333',
    'administrative_boundary','Synthetic producer','Synthetic steward',
    'Synthetic portal','positive-created','Created through Worker role',
    'https://example.invalid/created'
  );
  IF command_result <> 'created' THEN
    RAISE EXCEPTION 'Worker role command expected created, got %',command_result;
  END IF;

  SELECT result INTO replay_result
  FROM ayn_office.gis_create_dataset(
    'gis-positive-workspace','33333333-3333-4333-8333-333333333333',
    'administrative_boundary','Synthetic producer','Synthetic steward',
    'Synthetic portal','positive-created','Created through Worker role',
    'https://example.invalid/created'
  );
  IF replay_result <> 'replayed' THEN
    RAISE EXCEPTION 'Worker role idempotent replay expected replayed, got %',replay_result;
  END IF;

  BEGIN
    PERFORM * FROM ayn_office.gis_create_dataset(
      'gis-positive-workspace','33333333-3333-4333-8333-333333333333',
      'administrative_boundary','Synthetic producer','Synthetic steward',
      'Synthetic portal','positive-created','Changed replay payload',
      'https://example.invalid/created'
    );
    RAISE EXCEPTION 'Changed-payload dataset replay unexpectedly succeeded';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
END;
$gis_positive$;

RESET ROLE;
ROLLBACK;
