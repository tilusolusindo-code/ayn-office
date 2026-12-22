-- Transactional schema smoke. The inner block always rolls back the synthetic rows.
DO $smoke$
DECLARE
  stamp bigint := ayn_office.epoch_seconds();
BEGIN
  BEGIN
    INSERT INTO ayn_office.workspaces VALUES ('smoke-ayn-pora','Synthetic staging fixture');
    INSERT INTO ayn_office.identities VALUES
      ('smoke-ayn-owner','smoke-ayn-owner@example.invalid',stamp),
      ('smoke-ayn-pa','smoke-ayn-pa@example.invalid',stamp);
    INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at) VALUES
      ('smoke-ayn-owner','smoke-ayn-owner','smoke-ayn-pora','owner',NULL,stamp-1,stamp+1800),
      ('smoke-ayn-pa','smoke-ayn-pa','smoke-ayn-pora','assistant','smoke-ayn-owner',stamp-1,stamp+1200);
    INSERT INTO ayn_office.pora_programs(workspace_id,id,name,description,created_by_mandate_id,updated_by_mandate_id,created_at,updated_at)
      VALUES ('smoke-ayn-pora','smoke-program','Synthetic program','','smoke-ayn-owner','smoke-ayn-owner',stamp,stamp);
    INSERT INTO ayn_office.pora_events(workspace_id,id,program_id,name,description,venue,starts_at_ms,ends_at_ms,
      created_by_mandate_id,updated_by_mandate_id,created_at,updated_at)
      VALUES ('smoke-ayn-pora','smoke-event','smoke-program','Synthetic event','','',1,2,'smoke-ayn-owner','smoke-ayn-owner',stamp,stamp);
    INSERT INTO ayn_office.invitations(id,token_hash,email,workspace_id,event_id,role,parent_id,issued_at,expires_at,membership_expires_at)
      VALUES ('smoke-ayn-notice',repeat('a',64),'smoke-ayn-lead@example.invalid','smoke-ayn-pora','smoke-event','event_lead',
        'smoke-ayn-pa',stamp-1,stamp+300,stamp+600);
    UPDATE ayn_office.invitations SET accepted_at=stamp,accepted_subject='smoke-ayn-lead' WHERE id='smoke-ayn-notice';
    UPDATE ayn_office.pora_events SET status='cancelled',version=2,updated_at=stamp
      WHERE workspace_id='smoke-ayn-pora' AND id='smoke-event';

    SET CONSTRAINTS ALL IMMEDIATE;
    IF EXISTS (SELECT 1 FROM ayn_office.active_mandates WHERE id='smoke-ayn-notice')
      OR NOT EXISTS (
        SELECT 1 FROM ayn_office.access_audit a JOIN ayn_office.access_notifications n ON n.audit_id=a.id
        WHERE a.target_id='smoke-ayn-notice' AND a.actor_subject='smoke-ayn-owner'
          AND a.action='mandate.revoked' AND n.kind='revoked'
      ) THEN
      RAISE EXCEPTION 'PORA smoke assertions failed';
    END IF;
    RAISE SQLSTATE 'P2001' USING MESSAGE='Roll back synthetic fixtures';
  EXCEPTION WHEN SQLSTATE 'P2001' THEN
    RAISE NOTICE 'PORA schema smoke passed';
  END;
END;
$smoke$;
