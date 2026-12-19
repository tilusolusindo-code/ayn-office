-- Local release-gate proposal. Apply after production_attachment_admission.sql
-- in a disposable database only. No runtime grants, auth changes or bucket access.
BEGIN;
CREATE FUNCTION ayn_attachment_gate.verify_clean_reference(
 p_domain text,p_workspace text,p_key text,p_digest text,p_size integer,
 p_policy text,p_verified_after timestamptz
) RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
 SELECT COALESCE(
   p_workspace IS NOT NULL AND length(p_workspace) BETWEEN 1 AND 255
   AND p_size BETWEEN 1 AND 5242880 AND p_digest ~ '^[0-9a-f]{64}$'
   AND p_policy IS NOT NULL AND length(p_policy) BETWEEN 1 AND 80
   AND p_verified_after > '-infinity'::timestamptz AND p_verified_after <= statement_timestamp()
   AND p_key ~ '^(?:(?:finance|archive)/)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
   AND EXISTS (
     SELECT 1 FROM ayn_attachment_gate.clean_provenance pr
     JOIN ayn_attachment_gate.reservations r ON r.id=pr.reservation_id
     WHERE pr.object_key=p_key AND pr.sha256=p_digest AND r.byte_count=p_size AND r.workspace=p_workspace
       AND pr.policy_id=p_policy AND pr.verified_at BETWEEN p_verified_after AND statement_timestamp()
   )
   AND CASE p_domain
   WHEN 'task' THEN p_key NOT LIKE '%/%' AND EXISTS (
     SELECT 1 FROM ayn_office.team_task_attachments f
     JOIN ayn_office.team_tasks t ON t.id=f.task_id
     JOIN ayn_office.mandates creator ON creator.id=t.created_by_mandate_id
     JOIN ayn_office.mandates author ON author.id=f.author_mandate_id
     WHERE f.object_key=p_key AND f.digest=p_digest AND f.size=p_size
       AND creator.workspace_id=p_workspace AND author.workspace_id=p_workspace
   )
   WHEN 'finance' THEN p_key LIKE 'finance/%' AND EXISTS (
     SELECT 1 FROM ayn_office.finance_proofs f
     WHERE f.workspace_id=p_workspace AND f.storage_key=p_key
       AND f.digest=p_digest AND f.byte_count=p_size
   )
   WHEN 'archive' THEN p_key LIKE 'archive/%' AND EXISTS (
     SELECT 1 FROM ayn_office.archive_attachments f
     WHERE f.workspace_id=p_workspace AND f.storage_key=p_key
       AND f.digest=p_digest AND f.byte_count=p_size
   )
   ELSE false END,false
 );
$$;
REVOKE ALL ON FUNCTION ayn_attachment_gate.verify_clean_reference(
 text,text,text,text,integer,text,timestamptz
) FROM PUBLIC;
COMMIT;
