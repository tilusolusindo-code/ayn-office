BEGIN;
SET LOCAL search_path = ayn_office, pg_catalog;

CREATE TABLE password_credentials (
  subject TEXT PRIMARY KEY NOT NULL REFERENCES identities(subject),
  password_hash TEXT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE TABLE password_setup_tokens (
  token_hash TEXT PRIMARY KEY NOT NULL,
  subject TEXT NOT NULL REFERENCES identities(subject),
  issued_by TEXT REFERENCES identities(subject),
  issued_at BIGINT NOT NULL,
  expires_at BIGINT NOT NULL,
  used_at BIGINT,
  CHECK (length(token_hash) = 64 AND issued_at < expires_at)
);
CREATE INDEX password_setup_tokens_by_subject ON password_setup_tokens(subject);

CREATE TABLE login_throttle (
  email TEXT PRIMARY KEY NOT NULL,
  window_started_at BIGINT NOT NULL,
  attempts INTEGER NOT NULL
);

-- Closed to every role until a later migration grants the application runtime.
ALTER TABLE password_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE password_setup_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE login_throttle ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON password_credentials, password_setup_tokens, login_throttle FROM PUBLIC;
COMMIT;
