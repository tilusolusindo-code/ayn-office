-- Local design only. Not part of the migration chain; never deletes anything.
-- Apply after production_attachment_admission.sql in a disposable database.
BEGIN;
CREATE FUNCTION ayn_attachment_gate.orphan_review_candidates(
 p_workspace text,p_policy text,p_before timestamptz,p_limit integer
) RETURNS TABLE(object_key text,registered_at timestamptz,object_last_modified_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
 IF p_workspace IS NULL OR length(p_workspace) NOT BETWEEN 1 AND 255
   OR p_policy IS NULL OR length(p_policy) NOT BETWEEN 1 AND 80
   OR p_before IS NULL OR NOT isfinite(p_before) OR p_before > statement_timestamp()-interval '24 hours'
   OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50 THEN
   RAISE EXCEPTION 'Invalid orphan review scope or age' USING ERRCODE='22023';
 END IF;

 -- Absence from a result filtered by RLS is not proof that an object is
 -- unreferenced. Refuse partial visibility; do not bypass or weaken RLS.
 IF row_security_active('ayn_attachment_gate.clean_provenance'::regclass)
   OR row_security_active('ayn_attachment_gate.reservations'::regclass)
   OR row_security_active('ayn_office.team_task_attachments'::regclass)
   OR row_security_active('ayn_office.finance_proofs'::regclass)
   OR row_security_active('ayn_office.archive_attachments'::regclass)
   OR row_security_active('storage.objects'::regclass) THEN
   RAISE EXCEPTION 'Orphan review requires complete reference visibility' USING ERRCODE='42501';
 END IF;

 RETURN QUERY
 SELECT pr.object_key,pr.verified_at,o.updated_at
 FROM ayn_attachment_gate.clean_provenance pr
 JOIN ayn_attachment_gate.reservations r ON r.id=pr.reservation_id
 JOIN storage.objects o ON o.bucket_id='ayn-office-private' AND o.name=pr.object_key
 WHERE r.workspace=p_workspace AND pr.policy_id=p_policy
   AND pr.verified_at<p_before AND r.reserved_at<=pr.verified_at
   AND o.created_at IS NOT NULL AND o.updated_at IS NOT NULL
   AND o.created_at<=o.updated_at AND o.created_at<p_before AND o.updated_at<p_before
   AND pr.object_key ~ '^(?:(?:finance|archive)/)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
   -- A reference anywhere blocks review, even if metadata or scope disagrees.
   AND NOT EXISTS(SELECT 1 FROM ayn_office.team_task_attachments f WHERE f.object_key=pr.object_key)
   AND NOT EXISTS(SELECT 1 FROM ayn_office.finance_proofs f WHERE f.storage_key=pr.object_key)
   AND NOT EXISTS(SELECT 1 FROM ayn_office.archive_attachments f WHERE f.storage_key=pr.object_key)
 ORDER BY o.updated_at,pr.object_key
 LIMIT p_limit;
END;
$$;
REVOKE ALL ON FUNCTION ayn_attachment_gate.orphan_review_candidates(text,text,timestamptz,integer) FROM PUBLIC;
COMMIT;
