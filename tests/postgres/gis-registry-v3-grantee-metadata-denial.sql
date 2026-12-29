-- Delegated assistant with an explicit dataset/version grant must not
-- enumerate registry metadata directly. Disposable PostgreSQL 17.12 only.
-- Run by the concurrency runner after the shared synthetic fixture is seeded.
BEGIN;

SELECT set_config('ayn.subject','gis-concurrency-owner',true);
SELECT set_config('ayn.session_token',repeat('a',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-owner-mandate',true);
SET LOCAL ROLE ayn_staging_iam_agenda;
DO $grant$
DECLARE result_text text;
BEGIN
  SELECT result INTO result_text FROM ayn_office.gis_grant_dataset_scope(
    'gis-concurrency-workspace',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee71',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee72',
    'gis-concurrency-target-mandate',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2',
    'grantee_metadata_denial'
  );
  IF result_text<>'granted' THEN RAISE EXCEPTION 'Expected synthetic grant, got %',result_text; END IF;
END;
$grant$;
RESET ROLE;

-- Add the target's verified synthetic session in this disposable fixture.
INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at)
VALUES (
  encode(sha256(convert_to(repeat('b',64),'UTF8')),'hex'),
  'gis-concurrency-target',ayn_office.epoch_seconds(),ayn_office.epoch_seconds()+1800
);
SELECT set_config('ayn.subject','gis-concurrency-target',true);
SELECT set_config('ayn.session_token',repeat('b',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-target-mandate',true);
SET LOCAL ROLE ayn_staging_iam_agenda;
DO $deny$
DECLARE n bigint;
BEGIN
  SELECT count(*) INTO n FROM ayn_office.gis_datasets;
  IF n<>0 THEN RAISE EXCEPTION 'Grantee can enumerate GIS datasets: %',n; END IF;
  SELECT count(*) INTO n FROM ayn_office.gis_dataset_versions;
  IF n<>0 THEN RAISE EXCEPTION 'Grantee can enumerate GIS versions: %',n; END IF;
  SELECT count(*) INTO n FROM ayn_office.gis_dataset_version_evidence;
  IF n<>0 THEN RAISE EXCEPTION 'Grantee can enumerate GIS evidence: %',n; END IF;
  SELECT count(*) INTO n FROM ayn_office.gis_dataset_decisions;
  IF n<>0 THEN RAISE EXCEPTION 'Grantee can enumerate GIS decisions: %',n; END IF;
  SELECT count(*) INTO n FROM ayn_office.gis_mandate_dataset_scope_events;
  IF n<>0 THEN RAISE EXCEPTION 'Grantee can enumerate GIS scope events: %',n; END IF;
END;
$deny$;
RESET ROLE;

SELECT set_config('ayn.subject','gis-concurrency-owner',true);
SELECT set_config('ayn.session_token',repeat('a',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-owner-mandate',true);
SET LOCAL ROLE ayn_staging_iam_agenda;
DO $owner$
DECLARE n bigint;
BEGIN
  SELECT count(*) INTO n FROM ayn_office.gis_mandate_dataset_scope_events
  WHERE target_mandate_id='gis-concurrency-target-mandate'
    AND action='granted';
  IF n<>1 THEN RAISE EXCEPTION 'Governance owner should see the grant event; got %',n; END IF;
END;
$owner$;
RESET ROLE;
ROLLBACK;
