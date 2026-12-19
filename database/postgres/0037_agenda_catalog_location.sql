BEGIN;
SET LOCAL search_path=ayn_office,pg_catalog;

ALTER TABLE agenda_entries ADD COLUMN synthetic_location_id TEXT
  CHECK (synthetic_location_id IN ('balai-utara','arena-utara','taman-selatan'));
GRANT UPDATE (synthetic_location_id) ON agenda_entries TO ayn_staging_iam_agenda;

COMMIT;
