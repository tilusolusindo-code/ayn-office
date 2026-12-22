-- Local design only. Not part of the migration chain; do not apply to a live database.
BEGIN;
CREATE SCHEMA ayn_attachment_gate;
REVOKE ALL ON SCHEMA ayn_attachment_gate FROM PUBLIC;

CREATE TABLE ayn_attachment_gate.guard (only_row boolean PRIMARY KEY CHECK (only_row), turn bigint NOT NULL);
INSERT INTO ayn_attachment_gate.guard VALUES (true, 0);

CREATE TABLE ayn_attachment_gate.reservations (
 id uuid PRIMARY KEY,
 actor text NOT NULL CHECK (length(actor) BETWEEN 1 AND 255),
 workspace text NOT NULL CHECK (length(workspace) BETWEEN 1 AND 255),
 reserved_at timestamptz NOT NULL,
 byte_count integer NOT NULL CHECK (byte_count BETWEEN 1 AND 5242880)
);
CREATE INDEX ON ayn_attachment_gate.reservations (reserved_at);

CREATE TABLE ayn_attachment_gate.clean_provenance (
 object_key text PRIMARY KEY CHECK (object_key ~ '^(?:(?:finance|archive)/)?[0-9a-f-]{36}$'),
 reservation_id uuid NOT NULL UNIQUE REFERENCES ayn_attachment_gate.reservations(id),
 sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
 verified_at timestamptz NOT NULL,
 policy_id text NOT NULL CHECK (length(policy_id) BETWEEN 1 AND 80)
);

ALTER TABLE ayn_attachment_gate.guard ENABLE ROW LEVEL SECURITY;
ALTER TABLE ayn_attachment_gate.reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE ayn_attachment_gate.clean_provenance ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA ayn_attachment_gate FROM PUBLIC;

-- Volatile and intentionally not SECURITY DEFINER: no runtime role is granted access.
-- The guard update serializes all reservations; an aborted transaction releases both
-- the lock and reservation. At stricter isolation a concurrent write may fail closed.
CREATE FUNCTION ayn_attachment_gate.reserve(
 p_id uuid,p_actor text,p_workspace text,p_bytes integer
) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE
 t timestamptz;
 global_count bigint; global_bytes bigint;
 workspace_count bigint; workspace_bytes bigint;
 actor_count bigint; actor_bytes bigint;
BEGIN
 IF p_id IS NULL OR p_actor IS NULL OR length(p_actor) NOT BETWEEN 1 AND 255 OR
    p_workspace IS NULL OR length(p_workspace) NOT BETWEEN 1 AND 255 OR
    p_bytes IS NULL OR p_bytes NOT BETWEEN 1 AND 5242880 THEN
   RETURN false;
 END IF;

 UPDATE ayn_attachment_gate.guard SET turn=turn+1 WHERE only_row;
 IF NOT FOUND THEN RETURN false; END IF;
 t := clock_timestamp();
 SELECT count(*),coalesce(sum(byte_count),0),
        count(*) FILTER (WHERE workspace=p_workspace),coalesce(sum(byte_count) FILTER (WHERE workspace=p_workspace),0),
        count(*) FILTER (WHERE actor=p_actor),coalesce(sum(byte_count) FILTER (WHERE actor=p_actor),0)
 INTO global_count,global_bytes,workspace_count,workspace_bytes,actor_count,actor_bytes
 FROM ayn_attachment_gate.reservations WHERE reserved_at > t - interval '1 minute';

 -- Conservative synthetic thresholds; policy/service activation requires separate review.
 IF global_count>=12 OR global_bytes+p_bytes>31457280 OR
    workspace_count>=6 OR workspace_bytes+p_bytes>15728640 OR
    actor_count>=3 OR actor_bytes+p_bytes>10485760 THEN RETURN false; END IF;
 INSERT INTO ayn_attachment_gate.reservations VALUES (p_id,p_actor,p_workspace,t,p_bytes)
   ON CONFLICT(id) DO NOTHING;
 RETURN FOUND;
END;
$$;

CREATE FUNCTION ayn_attachment_gate.register_clean(
 p_id uuid,p_actor text,p_workspace text,p_key text,p_digest text,p_size integer,p_policy text
) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
 IF p_key IS NULL OR p_key !~ '^(?:(?:finance|archive)/)?[0-9a-f-]{36}$' OR
    p_digest IS NULL OR p_digest !~ '^[0-9a-f]{64}$' OR
    p_policy IS NULL OR length(p_policy) NOT BETWEEN 1 AND 80 THEN RETURN false; END IF;
 INSERT INTO ayn_attachment_gate.clean_provenance
 SELECT p_key,r.id,p_digest,clock_timestamp(),p_policy
 FROM ayn_attachment_gate.reservations r
 WHERE r.id=p_id AND r.actor=p_actor AND r.workspace=p_workspace AND r.byte_count=p_size
   AND r.reserved_at > clock_timestamp()-interval '30 seconds'
 ON CONFLICT DO NOTHING;
 RETURN FOUND;
END;
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA ayn_attachment_gate FROM PUBLIC;
COMMIT;
