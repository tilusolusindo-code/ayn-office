ALTER TABLE pora_events ADD COLUMN synthetic_location_id TEXT
  CHECK (synthetic_location_id IN ('balai-utara','arena-utara','taman-selatan'));
