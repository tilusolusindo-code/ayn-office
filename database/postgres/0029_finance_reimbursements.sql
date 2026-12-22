BEGIN;
SET LOCAL search_path=ayn_office,pg_catalog;

CREATE FUNCTION staging_claim_actor()
RETURNS TABLE(id text,subject text,workspace_id text,role text)
LANGUAGE sql STABLE SET search_path=pg_catalog,ayn_office AS $$
  SELECT a.id,a.subject,a.workspace_id,a.role FROM staging_actor() a
  WHERE a.role IN ('owner','treasurer','assistant') AND a.event_id IS NULL AND a.division_id IS NULL
$$;
REVOKE ALL ON FUNCTION staging_claim_actor() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION staging_claim_actor() TO ayn_staging_iam_agenda;

CREATE VIEW finance_claim_event_options WITH (security_barrier=true) AS
SELECT e.workspace_id,e.id,e.name,e.status FROM pora_events e
JOIN staging_claim_actor() a ON a.workspace_id=e.workspace_id;
REVOKE ALL ON finance_claim_event_options FROM PUBLIC;
GRANT SELECT ON finance_claim_event_options TO ayn_staging_iam_agenda;

CREATE POLICY staging_reimbursement_read ON finance_entries FOR SELECT TO ayn_staging_iam_agenda
  USING (kind='reimbursement' AND EXISTS(
    SELECT 1 FROM staging_claim_actor() a JOIN mandates m ON m.id=submitted_by
    WHERE a.workspace_id=finance_entries.workspace_id AND a.subject=m.subject));
CREATE POLICY staging_reimbursement_submit ON finance_entries FOR INSERT TO ayn_staging_iam_agenda
  WITH CHECK (kind='reimbursement' AND book_kind='organization' AND division_id IS NULL AND status='pending'
    AND version=1 AND note='' AND EXISTS(
      SELECT 1 FROM staging_claim_actor() a WHERE a.workspace_id=finance_entries.workspace_id
        AND a.id=submitted_by AND a.id=updated_by AND (event_id IS NULL OR EXISTS(
          SELECT 1 FROM finance_claim_event_options e WHERE e.workspace_id=a.workspace_id
            AND e.id=finance_entries.event_id AND e.status<>'cancelled'))));

COMMIT;
