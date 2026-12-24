BEGIN;
SET LOCAL search_path = ayn_office, pg_catalog;

-- 0053 made the lifecycle audit read access_audit (to stand down for a role change). The staging runtime
-- role may only INSERT into access_audit, so every revoke failed with "permission denied for table
-- access_audit". The trigger runs with its owner's rights so the runtime role gains no read access.
ALTER FUNCTION audit_mandate_lifecycle() SECURITY DEFINER;
REVOKE ALL ON FUNCTION audit_mandate_lifecycle() FROM PUBLIC;

COMMIT;
