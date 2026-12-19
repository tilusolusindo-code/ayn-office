BEGIN;
SET LOCAL search_path=ayn_office,pg_catalog;

-- The role sees session digests. A digest alone cannot establish scope.
-- This is a database boundary for scoped repository calls, not a substitute for Worker Access verification.
CREATE FUNCTION verified_staging_subject() RETURNS text
LANGUAGE sql STABLE SET search_path=pg_catalog,ayn_office AS $$
  SELECT s.subject
  FROM sessions s
  WHERE s.subject=nullif(current_setting('ayn.subject',true),'')
    AND current_setting('ayn.session_token',true) ~ '^[0-9a-f]{64}$'
    AND s.id_hash=encode(sha256(convert_to(current_setting('ayn.session_token',true),'UTF8')),'hex')
    AND s.revoked_at IS NULL AND s.expires_at>epoch_seconds()
$$;

CREATE FUNCTION staging_actor(require_selected boolean DEFAULT true)
RETURNS TABLE(id text,subject text,workspace_id text,event_id text,division_id text,role text)
LANGUAGE sql STABLE SET search_path=pg_catalog,ayn_office AS $$
  SELECT m.id,m.subject,m.workspace_id,m.event_id,m.division_id,m.role
  FROM active_mandates m
  WHERE m.subject=verified_staging_subject()
    AND (m.id=nullif(current_setting('ayn.mandate',true),'') OR
         (NOT require_selected AND nullif(current_setting('ayn.mandate',true),'') IS NULL))
$$;

REVOKE ALL ON FUNCTION verified_staging_subject(),staging_actor(boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION verified_staging_subject(),staging_actor(boolean) TO ayn_staging_iam_agenda;
COMMIT;
