-- Optional staging fixture. Run in the same transaction as seed-v1-uat.sql.
-- No Access account, invitation, session, provider configuration, or real identity.
SET LOCAL search_path = pg_catalog, ayn_office;
DO $fixture$
DECLARE
  ws CONSTANT text := 'ayn-v09-uat';
  pa_subject CONSTANT text := 'ayn-v1-uat-pa';
  pa_email CONSTANT text := 'ayn-v1-uat-pa@example.invalid';
  pa_mandate CONSTANT text := 'ayn-v1-uat-pa-visual';
  stamp bigint := epoch_seconds();
  owner_id text;
  owner_expiry bigint;
BEGIN
  IF current_setting('ayn.uat_seed',true) IS DISTINCT FROM 'ayn-v09-uat:synthetic' THEN
    RAISE EXCEPTION 'Synthetic UAT fixture not enabled for this transaction';
  END IF;
  PERFORM 1 FROM workspaces WHERE id=ws AND name='AYN Office UAT Synthetic' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Exact synthetic UAT workspace required'; END IF;

  SELECT id,expires_at INTO STRICT owner_id,owner_expiry FROM active_mandates
    WHERE workspace_id=ws AND role='owner' AND parent_id IS NULL AND event_id IS NULL AND division_id IS NULL;
  IF owner_expiry<stamp+14400 THEN RAISE EXCEPTION 'Synthetic owner mandate expires before the fixture task'; END IF;
  IF EXISTS(SELECT 1 FROM identities i WHERE (i.subject=pa_subject OR i.email=pa_email)
      AND (i.subject<>pa_subject OR i.email<>pa_email))
    OR EXISTS(SELECT 1 FROM mandates m WHERE (m.id=pa_mandate OR m.subject=pa_subject)
      AND (m.id<>pa_mandate OR m.subject<>pa_subject OR m.workspace_id<>ws OR m.role<>'assistant'
        OR m.parent_id IS DISTINCT FROM owner_id))
    OR EXISTS(SELECT 1 FROM sessions s WHERE s.subject=pa_subject)
    OR EXISTS(SELECT 1 FROM invitations i WHERE i.email=pa_email)
  THEN RAISE EXCEPTION 'Synthetic identity or mandate conflicts with an existing access record'; END IF;

  INSERT INTO identities(subject,email,created_at) VALUES (pa_subject,pa_email,stamp) ON CONFLICT DO NOTHING;
  INSERT INTO mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at)
  VALUES (pa_mandate,pa_subject,ws,'assistant',owner_id,stamp,least(owner_expiry,stamp+172800))
  ON CONFLICT DO NOTHING;
END;
$fixture$;
