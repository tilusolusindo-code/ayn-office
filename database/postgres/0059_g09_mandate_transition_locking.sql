BEGIN;
SET LOCAL search_path = ayn_office, pg_catalog;

-- Serialize role changes at the database boundary, including direct function callers.
-- The initial actor lookup only discovers the workspace; all authorization checks are
-- repeated after the workspace and mandate rows have been locked.
CREATE OR REPLACE FUNCTION change_mandate_role(actor_id TEXT, target_id TEXT, expected_role TEXT, next_role TEXT, next_id TEXT)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, ayn_office AS $$
DECLARE
  actor mandates%ROWTYPE;
  target mandates%ROWTYPE;
  locked_workspace TEXT;
  revoked_count INTEGER;
  at_s BIGINT;
  until_s BIGINT;
  verified_subject TEXT := verified_staging_subject();
BEGIN
  -- Discover the workspace from a currently valid owner mandate.
  SELECT m.workspace_id INTO locked_workspace
  FROM active_mandates m
  WHERE m.id=actor_id AND m.role='owner' AND m.subject=verified_subject
    AND m.id=nullif(current_setting('ayn.mandate',true),'');
  IF NOT FOUND THEN RETURN 'not_found'; END IF;

  -- Lock order is workspace, then mandate IDs in stable order. This matches the API
  -- mutation path and prevents direct callers from bypassing workspace serialization.
  PERFORM 1 FROM workspaces w WHERE w.id=locked_workspace FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;

  PERFORM 1 FROM mandates m
  WHERE m.id IN (actor_id,target_id) AND m.workspace_id=locked_workspace
  ORDER BY m.id
  FOR UPDATE;
  
  -- Re-read the actor and target from the active view after locks are held.
  SELECT m.* INTO actor FROM active_mandates m
  WHERE m.id=actor_id AND m.role='owner' AND m.subject=verified_subject
    AND m.id=nullif(current_setting('ayn.mandate',true),'')
    AND m.workspace_id=locked_workspace;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;

  SELECT m.* INTO target FROM active_mandates m
  WHERE m.id=target_id AND m.workspace_id=actor.workspace_id AND m.subject<>actor.subject
    AND EXISTS (
      WITH RECURSIVE tree(id) AS (
        SELECT c.id FROM active_mandates c WHERE c.parent_id=actor.id
        UNION ALL
        SELECT c.id FROM active_mandates c JOIN tree t ON c.parent_id=t.id
      ) SELECT 1 FROM tree WHERE tree.id=m.id);
  IF NOT FOUND THEN RETURN 'not_found'; END IF;

  IF target.role<>expected_role OR target.role=next_role THEN RETURN 'conflict'; END IF;
  IF NOT EXISTS (SELECT 1 FROM access_delegation_rules r
    WHERE r.parent_role='owner' AND r.child_role=next_role AND r.scope_kind='workspace') THEN
    RETURN 'invalid_role';
  END IF;
  IF EXISTS (SELECT 1 FROM active_mandates c WHERE c.parent_id=target.id) THEN RETURN 'has_children'; END IF;
  IF EXISTS (SELECT 1 FROM active_mandates c
    WHERE c.subject=target.subject AND c.workspace_id=target.workspace_id AND c.role=next_role) THEN
    RETURN 'conflict';
  END IF;

  until_s := LEAST(target.expires_at, actor.expires_at);
  -- Capture the transition timestamp only after all locks and active-state checks.
  at_s := epoch_seconds();

  -- The marker is consumed by the lifecycle trigger only if this exact active mandate
  -- is actually revoked. Any failure raises and rolls the entire transaction back.
  INSERT INTO mandate_role_change_context(transaction_id,mandate_id)
    VALUES (txid_current(),target.id);
  UPDATE mandates SET revoked_at=at_s
  WHERE id=target.id AND revoked_at IS NULL
  RETURNING 1 INTO revoked_count;
  IF COALESCE(revoked_count,0)<>1 THEN
    RAISE EXCEPTION 'mandate changed while role transition was being applied'
      USING ERRCODE='40001';
  END IF;

  INSERT INTO mandates(id,subject,workspace_id,event_id,division_id,role,parent_id,starts_at,expires_at)
    VALUES (next_id,target.subject,target.workspace_id,NULL,NULL,next_role,actor.id,at_s,until_s);
  INSERT INTO access_audit(action,actor_subject,target_id,occurred_at,previous_expires_at,new_expires_at,previous_mandate_id)
    VALUES ('mandate.role_changed',actor.subject,next_id,at_s,target.expires_at,until_s,target.id);
  RETURN 'changed';
END;
$$;

COMMIT;
