CREATE TABLE push_browser_subscriptions (
  device_id TEXT PRIMARY KEY NOT NULL REFERENCES push_demo_devices(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE CHECK(length(endpoint)<=1600),
  p256dh TEXT NOT NULL CHECK(length(p256dh)=87),
  auth_key TEXT NOT NULL CHECK(length(auth_key)=22),
  expiration_ms INTEGER,
  opted_in_at INTEGER NOT NULL
) STRICT;

ALTER TABLE push_demo_deliveries ADD COLUMN receiver TEXT
CHECK(receiver IS NULL OR receiver IN ('fixture','push_service'));
