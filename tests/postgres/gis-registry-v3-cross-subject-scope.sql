-- DISPOSABLE PostgreSQL 17.12 CI ONLY.
-- End-to-end database command acceptance for cross-subject scope grant/revoke.
-- Uses a real active delegated target mandate from concurrency setup; rolls back.
BEGIN;

SELECT set_config('ayn.subject','gis-concurrency-owner',true);
SELECT set_config('ayn.session_token',repeat('a',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-owner-mandate',true);
SET LOCAL ROLE ayn_staging_iam_agenda;

DO $grant_revoke$
DECLARE grant_result text; revoke_result text; grant_count bigint; revoke_count bigint;
BEGIN
  SELECT result INTO grant_result
  FROM ayn_office.gis_grant_dataset_scope(
    'gis-concurrency-workspace',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee41',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee42',
    'gis-concurrency-target-mandate',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2',
    'cross_subject_scope_grant'
  );
  IF grant_result<>'granted' THEN
    RAISE EXCEPTION 'Cross-subject grant expected granted, got %',grant_result;
  END IF;

  SELECT count(*) INTO grant_count
  FROM ayn_office.gis_mandate_dataset_scope_events
  WHERE workspace_id='gis-concurrency-workspace'
    AND event_id='eeeeeeee-eeee-4eee-8eee-eeeeeeeeee41'
    AND action='granted'
    AND target_mandate_id='gis-concurrency-target-mandate';
  IF grant_count<>1 THEN RAISE EXCEPTION 'Cross-subject grant event missing'; END IF;

  SELECT result INTO revoke_result
  FROM ayn_office.gis_revoke_dataset_scope(
    'gis-concurrency-workspace',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee43',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee44',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee41',
    'cross_subject_scope_revoke'
  );
  IF revoke_result<>'revoked' THEN
    RAISE EXCEPTION 'Cross-subject revoke expected revoked, got %',revoke_result;
  END IF;

  SELECT count(*) INTO revoke_count
  FROM ayn_office.gis_mandate_dataset_scope_events
  WHERE workspace_id='gis-concurrency-workspace'
    AND action='revoked'
    AND grant_event_id='eeeeeeee-eeee-4eee-8eee-eeeeeeeeee41';
  IF revoke_count<>1 THEN RAISE EXCEPTION 'Cross-subject revoke event missing'; END IF;
END;
$grant_revoke$;

-- A completed revoke replay must not depend on the target remaining active.
RESET ROLE;
UPDATE ayn_office.mandates
SET revoked_at=ayn_office.epoch_seconds()
WHERE id='gis-concurrency-target-mandate' AND revoked_at IS NULL;
SET LOCAL ROLE ayn_staging_iam_agenda;

DO $revoke_replay$
DECLARE replay_result text;
BEGIN
  SELECT result INTO replay_result
  FROM ayn_office.gis_revoke_dataset_scope(
    'gis-concurrency-workspace',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee43',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee44',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee41',
    'cross_subject_scope_revoke'
  );
  IF replay_result<>'replayed' THEN
    RAISE EXCEPTION 'Revoke replay after target revocation expected replayed, got %',replay_result;
  END IF;
END;
$revoke_replay$;

RESET ROLE;
ROLLBACK;
