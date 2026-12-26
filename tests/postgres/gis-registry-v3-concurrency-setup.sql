-- Durable synthetic fixture shared by two independent PostgreSQL sessions.
-- Disposable CI database only; cleanup is performed by the concurrency runner.
BEGIN;
INSERT INTO ayn_office.workspaces(id,name)
VALUES ('gis-concurrency-workspace','GIS concurrency fixture');
INSERT INTO ayn_office.identities(subject,email,created_at)
VALUES ('gis-concurrency-owner','gis-concurrency-owner@example.invalid',ayn_office.epoch_seconds());
INSERT INTO ayn_office.mandates(
  id,subject,workspace_id,event_id,division_id,role,parent_id,starts_at,expires_at
) VALUES (
  'gis-concurrency-owner-mandate','gis-concurrency-owner','gis-concurrency-workspace',
  NULL,NULL,'owner',NULL,ayn_office.epoch_seconds()-60,ayn_office.epoch_seconds()+3600
);
INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at)
VALUES (
  encode(sha256(convert_to(repeat('g',64),'UTF8')),'hex'),
  'gis-concurrency-owner',ayn_office.epoch_seconds(),ayn_office.epoch_seconds()+1800
);
SELECT set_config('ayn.subject','gis-concurrency-owner',true);
SELECT set_config('ayn.session_token',repeat('g',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-owner-mandate',true);
SET LOCAL ROLE ayn_staging_iam_agenda;
SELECT * FROM ayn_office.gis_create_dataset(
  'gis-concurrency-workspace','77777777-7777-4777-8777-777777777777',
  'administrative_boundary','Synthetic producer','Synthetic steward','Synthetic portal',
  'concurrency-source','Concurrency dataset','https://example.invalid/concurrency'
);
RESET ROLE;
COMMIT;
