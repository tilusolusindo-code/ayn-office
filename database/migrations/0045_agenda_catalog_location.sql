-- Local D1 parity for the rollback adapter. Do not apply without a release cutover.
ALTER TABLE agenda_entries ADD COLUMN synthetic_location_id TEXT
  CHECK (synthetic_location_id IN ('balai-utara','arena-utara','taman-selatan'));
