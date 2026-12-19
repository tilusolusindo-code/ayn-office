-- Read-only operator check for the exact owner UAT file, not a migration.
-- Run only on the verified isolated AYN Office staging project.
BEGIN READ ONLY;
WITH fixture AS (
  SELECT id, workspace_id, kind, target_id, digest, byte_count, storage_key
    FROM ayn_office.archive_attachments
   WHERE workspace_id = 'ayn-v09-uat'
     AND kind = 'document'
     AND target_id = '1d7c0000-3cfe-4ba7-a9cd-000000000031'
     AND name = 'AYN-Office-UAT-Storage.txt'
)
SELECT
  (SELECT count(*)::integer FROM fixture) AS application_attachment_count,
  (SELECT count(*)::integer FROM fixture WHERE byte_count = 55 AND
    digest = 'c99212ff4816212d65d8815f608b6d73d51bb1cbecf2055ef4ba4d7ce294127f') AS matched_application_metadata,
  (SELECT count(*)::integer FROM fixture f JOIN storage.objects o
    ON o.bucket_id = 'ayn-office-private' AND o.name = f.storage_key) AS matched_private_objects,
  (SELECT count(*)::integer FROM fixture f JOIN ayn_office.archive_attachment_reads r
    ON (r.workspace_id,r.kind,r.target_id,r.attachment_id) = (f.workspace_id,f.kind,f.target_id,f.id)) AS audited_downloads;
COMMIT;
