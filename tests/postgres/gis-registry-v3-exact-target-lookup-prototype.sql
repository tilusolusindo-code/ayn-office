-- DISPOSABLE PostgreSQL 17.12 CI ONLY.
-- Integration acceptance for the production proposal helper and dedicated
-- target-lookup owner configured by gis-registry-v3-definer-role.sql.
BEGIN;

-- Synthetic two-edge chain used to prove that ancestry is validated, not
-- merely that a target row can be fetched.
INSERT INTO ayn_office.identities(subject,email,created_at) VALUES
 ('gis-concurrency-chain-owner','gis-concurrency-chain-owner@example.invalid',ayn_office.epoch_seconds()),
 ('gis-concurrency-chain-assistant','gis-concurrency-chain-assistant@example.invalid',ayn_office.epoch_seconds())
ON CONFLICT (subject) DO NOTHING;
INSERT INTO ayn_office.access_events(workspace_id,id,name)
VALUES ('gis-concurrency-workspace','gis-concurrency-chain-event','Synthetic chain event')
ON CONFLICT (workspace_id,id) DO NOTHING;
INSERT INTO ayn_office.mandates(
 id,subject,workspace_id,event_id,division_id,role,parent_id,starts_at,expires_at
) VALUES
 ('gis-concurrency-chain-owner-mandate','gis-concurrency-chain-owner','gis-concurrency-workspace',
  NULL,NULL,'owner',NULL,ayn_office.epoch_seconds()-60,ayn_office.epoch_seconds()+3600),
 ('gis-concurrency-chain-assistant-mandate','gis-concurrency-chain-assistant','gis-concurrency-workspace',
  NULL,NULL,'assistant','gis-concurrency-chain-owner-mandate',ayn_office.epoch_seconds()-60,ayn_office.epoch_seconds()+3000),
 ('gis-concurrency-chain-event-lead-mandate','gis-concurrency-target','gis-concurrency-workspace',
  'gis-concurrency-chain-event',NULL,'event_lead','gis-concurrency-chain-assistant-mandate',
  ayn_office.epoch_seconds()-60,ayn_office.epoch_seconds()+2400),
 ('gis-concurrency-expired-target-mandate','gis-concurrency-target','gis-concurrency-workspace',
  NULL,NULL,'assistant','gis-concurrency-owner-mandate',
  ayn_office.epoch_seconds()-3600,ayn_office.epoch_seconds()-60)
ON CONFLICT (id) DO NOTHING;

-- Authenticate the actual GIS command definer and acquire the same workspace
-- lock required by grant/revoke before calling the private chain primitive.
SET LOCAL ROLE ayn_gis_registry_definer;
SELECT set_config('ayn.subject','gis-concurrency-owner',true);
SELECT set_config('ayn.session_token',repeat('a',64),true);
SELECT set_config('ayn.mandate','gis-concurrency-owner-mandate',true);
SELECT id FROM ayn_office.workspaces
WHERE id='gis-concurrency-workspace' FOR UPDATE;

DO $positive$
DECLARE got record;
BEGIN
  SELECT * INTO got FROM ayn_office.gis_lookup_exact_target_chain(
    'gis-concurrency-workspace','gis-concurrency-target-mandate'
  );
  IF got.target_mandate_id<>'gis-concurrency-target-mandate'
     OR got.target_subject<>'gis-concurrency-target'
     OR got.target_role<>'assistant'
     OR got.parent_mandate_id<>'gis-concurrency-owner-mandate'
     OR got.delegation_depth<>1 THEN
    RAISE EXCEPTION 'Direct assistant target ancestry failed: %',row_to_json(got);
  END IF;

  SELECT * INTO got FROM ayn_office.gis_lookup_exact_target_chain(
    'gis-concurrency-workspace','gis-concurrency-chain-event-lead-mandate'
  );
  IF got.target_mandate_id<>'gis-concurrency-chain-event-lead-mandate'
     OR got.target_role<>'event_lead'
     OR got.parent_mandate_id<>'gis-concurrency-chain-assistant-mandate'
     OR got.delegation_depth<>2 THEN
    RAISE EXCEPTION 'Two-edge target ancestry failed: %',row_to_json(got);
  END IF;

  SELECT * INTO got FROM ayn_office.gis_require_registry_actor_pair(
    'gis-concurrency-workspace','gis-concurrency-target-mandate'
  );
  IF got.mandate_id<>'gis-concurrency-owner-mandate'
     OR got.actor_subject<>'gis-concurrency-owner' THEN
    RAISE EXCEPTION 'Integrated actor-pair helper returned wrong actor';
  END IF;
END;
$positive$;

DO $trigger_target_guard$
DECLARE denied boolean:=false;
BEGIN
  BEGIN
    INSERT INTO ayn_office.gis_mandate_dataset_scope_events(
      workspace_id,event_id,request_id,action,target_mandate_id,dataset_id,version_id,
      grant_event_id,scope_kind,feature_codes,actor_mandate_id,actor_subject,reason_code
    ) VALUES (
      'gis-concurrency-workspace',
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee91',
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee92',
      'granted','does-not-exist',
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2',
      NULL,'all_features','{}',
      'gis-concurrency-owner-mandate','gis-concurrency-owner',
      'trigger_unknown_target'
    );
  EXCEPTION WHEN insufficient_privilege THEN
    denied:=true;
  END;
  IF NOT denied THEN
    RAISE EXCEPTION 'Scope-event insert trigger accepted an unknown target mandate';
  END IF;
END;
$trigger_target_guard$;

DO $negative$
DECLARE denied boolean;
BEGIN
  denied:=false;
  BEGIN
    PERFORM * FROM ayn_office.gis_lookup_exact_target_chain(
      'gis-concurrency-workspace','does-not-exist'
    );
  EXCEPTION WHEN insufficient_privilege THEN denied:=true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'Unknown target unexpectedly authorized'; END IF;

  denied:=false;
  BEGIN
    PERFORM * FROM ayn_office.gis_lookup_exact_target_chain(
      'another-workspace','gis-concurrency-target-mandate'
    );
  EXCEPTION WHEN insufficient_privilege THEN denied:=true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'Wrong-workspace target unexpectedly authorized'; END IF;

  denied:=false;
  BEGIN
    PERFORM * FROM ayn_office.gis_lookup_exact_target_chain(
      'gis-concurrency-workspace','gis-concurrency-expired-target-mandate'
    );
  EXCEPTION WHEN insufficient_privilege THEN denied:=true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'Expired target unexpectedly authorized'; END IF;
END;
$negative$;

-- The synthetic ancestor revocation is applied as the disposable database
-- owner, then the actual GIS definer must reject its descendant.
RESET ROLE;
UPDATE ayn_office.mandates SET revoked_at=ayn_office.epoch_seconds()
WHERE id='gis-concurrency-chain-assistant-mandate' AND revoked_at IS NULL;
SET LOCAL ROLE ayn_gis_registry_definer;
DO $revoked_ancestor$
DECLARE denied boolean:=false;
BEGIN
  BEGIN
    PERFORM * FROM ayn_office.gis_lookup_exact_target_chain(
      'gis-concurrency-workspace','gis-concurrency-chain-event-lead-mandate'
    );
  EXCEPTION WHEN insufficient_privilege THEN denied:=true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'Target with revoked ancestor unexpectedly authorized'; END IF;
END;
$revoked_ancestor$;

DO $cleanup$
BEGIN
  IF coalesce(current_setting('ayn.gis_target_lookup',true),'')<>''
     OR coalesce(current_setting('ayn.gis_target_mandate_id',true),'')<>''
     OR coalesce(current_setting('ayn.gis_target_workspace_id',true),'')<>'' THEN
    RAISE EXCEPTION 'Exact-target context leaked from helper';
  END IF;
END;
$cleanup$;

RESET ROLE;
ROLLBACK;
