BEGIN;
SET LOCAL search_path=ayn_office,pg_catalog;

ALTER FUNCTION record_approval_request() SECURITY DEFINER;

GRANT SELECT ON approval_requests,approval_notifications,active_approval_routes,visible_approval_notifications TO ayn_staging_iam_agenda;
GRANT INSERT ON approval_requests TO ayn_staging_iam_agenda;
GRANT UPDATE (status,decision_note,version,updated_by_mandate_id,updated_at) ON approval_requests TO ayn_staging_iam_agenda;
GRANT UPDATE (read_at) ON approval_notifications TO ayn_staging_iam_agenda;

CREATE POLICY staging_scoped_approval_read ON approval_requests FOR SELECT TO ayn_staging_iam_agenda
  USING (EXISTS(SELECT 1 FROM staging_actor(false) a WHERE a.id=requester_mandate_id
    OR (a.id=reviewer_mandate_id AND EXISTS(SELECT 1 FROM active_approval_routes r
      WHERE r.requester_id=approval_requests.requester_mandate_id AND r.reviewer_id=a.id))));
CREATE POLICY staging_scoped_approval_create ON approval_requests FOR INSERT TO ayn_staging_iam_agenda
  WITH CHECK (status='pending' AND version=1 AND decision_note='' AND EXISTS(
    SELECT 1 FROM staging_actor() a JOIN active_approval_routes r ON r.requester_id=a.id
    WHERE a.id=requester_mandate_id AND a.id=updated_by_mandate_id AND r.reviewer_id=reviewer_mandate_id));
CREATE POLICY staging_scoped_approval_decide ON approval_requests FOR UPDATE TO ayn_staging_iam_agenda
  USING (status='pending' AND EXISTS(SELECT 1 FROM staging_actor() a WHERE a.id=requester_mandate_id
    OR (a.id=reviewer_mandate_id AND EXISTS(SELECT 1 FROM active_approval_routes r
      WHERE r.requester_id=approval_requests.requester_mandate_id AND r.reviewer_id=a.id))))
  WITH CHECK (EXISTS(SELECT 1 FROM staging_actor() a WHERE a.id=updated_by_mandate_id
    AND ((a.id=requester_mandate_id AND status='withdrawn')
      OR (a.id=reviewer_mandate_id AND status IN ('approved','rejected') AND EXISTS(
        SELECT 1 FROM active_approval_routes r WHERE r.requester_id=approval_requests.requester_mandate_id AND r.reviewer_id=a.id)))));
CREATE POLICY staging_scoped_approval_notice_read ON approval_notifications FOR SELECT TO ayn_staging_iam_agenda
  USING (recipient_subject=verified_staging_subject() AND recipient_mandate_id IN (SELECT id FROM staging_actor(false))
    AND EXISTS(SELECT 1 FROM approval_requests r JOIN active_approval_routes route
      ON route.requester_id=r.requester_mandate_id AND route.reviewer_id=r.reviewer_mandate_id
      WHERE r.id=approval_notifications.request_id));
CREATE POLICY staging_scoped_approval_notice_update ON approval_notifications FOR UPDATE TO ayn_staging_iam_agenda
  USING (recipient_subject=verified_staging_subject() AND recipient_mandate_id IN (SELECT id FROM staging_actor(false))
    AND EXISTS(SELECT 1 FROM approval_requests r JOIN active_approval_routes route
      ON route.requester_id=r.requester_mandate_id AND route.reviewer_id=r.reviewer_mandate_id
      WHERE r.id=approval_notifications.request_id))
  WITH CHECK (recipient_subject=verified_staging_subject() AND recipient_mandate_id IN (SELECT id FROM staging_actor(false))
    AND EXISTS(SELECT 1 FROM approval_requests r JOIN active_approval_routes route
      ON route.requester_id=r.requester_mandate_id AND route.reviewer_id=r.reviewer_mandate_id
      WHERE r.id=approval_notifications.request_id));
COMMIT;
