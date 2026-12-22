-- Rollback-only rehearsal for the two synthetic fixtures of the closed Storage probe.
-- Scope: two workspaces, their identities, mandates and sessions, one task and its attachment
-- metadata and audit. Cascades can only reach rows linked to that task or those sessions.
-- The private bucket is checked read-only. This script commits no row or schema changes.

BEGIN;

DO $check$
BEGIN
  IF EXISTS (
    SELECT 1 FROM storage.objects
    WHERE bucket_id = 'ayn-office-private'
  ) THEN
    RAISE EXCEPTION 'Storage cleanup needs reconciliation';
  END IF;
  IF (SELECT count(*) FROM ayn_office.workspaces
    WHERE (id, name) IN (('edge-storage-owner','Synthetic edge owner'),
      ('edge-storage-outsider','Synthetic edge outsider'))) <> 2 THEN
    RAISE EXCEPTION 'Synthetic workspaces do not match the probe';
  END IF;
END $check$;

DELETE FROM ayn_office.team_task_attachment_audit
WHERE task_id = 'b77daf20-11ab-4f76-8190-6cba3156a7bb';

DELETE FROM ayn_office.team_task_attachments
WHERE task_id = 'b77daf20-11ab-4f76-8190-6cba3156a7bb';

DELETE FROM ayn_office.team_tasks
WHERE id = 'b77daf20-11ab-4f76-8190-6cba3156a7bb'
  AND assignee_mandate_id = 'edge-storage-owner';

DELETE FROM ayn_office.sessions
WHERE subject IN ('edge-storage-owner','edge-storage-outsider');

DELETE FROM ayn_office.mandates
WHERE id IN ('edge-storage-owner','edge-storage-outsider')
  AND subject = id AND workspace_id = id;

DELETE FROM ayn_office.identities
WHERE subject IN ('edge-storage-owner','edge-storage-outsider')
  AND email = subject || '@example.invalid';

DELETE FROM ayn_office.workspaces
WHERE id IN ('edge-storage-owner','edge-storage-outsider');

ROLLBACK;
