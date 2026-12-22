CREATE TABLE password_credentials (
  subject TEXT PRIMARY KEY NOT NULL REFERENCES identities(subject),
  password_hash TEXT NOT NULL,
  updated_at INTEGER NOT NULL
) STRICT;

CREATE TABLE password_setup_tokens (
  token_hash TEXT PRIMARY KEY NOT NULL,
  subject TEXT NOT NULL REFERENCES identities(subject),
  issued_by TEXT REFERENCES identities(subject),
  issued_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER,
  CHECK (length(token_hash) = 64 AND issued_at < expires_at)
) STRICT;

CREATE INDEX password_setup_tokens_by_subject ON password_setup_tokens(subject);

CREATE TABLE login_attempts (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL,
  attempted_at INTEGER NOT NULL
) STRICT;

CREATE INDEX login_attempts_by_email ON login_attempts(email, attempted_at);
