-- Disposable PGlite rehearsal only, never migrated or granted in a Worker.
CREATE SCHEMA ayn_campaign_fixture;
REVOKE ALL ON SCHEMA ayn_campaign_fixture FROM PUBLIC;
CREATE TABLE ayn_campaign_fixture.campaigns (
  workspace_id text NOT NULL CHECK (workspace_id ~ '^fixture-[a-z0-9-]{1,60}$'),
  campaign_id text NOT NULL CHECK (campaign_id ~ '^fixture-[a-z0-9-]{1,60}$'),
  event_id text NOT NULL CHECK (event_id ~ '^fixture-[a-z0-9-]{1,60}$'),
  PRIMARY KEY (workspace_id,campaign_id),
  FOREIGN KEY (workspace_id,event_id) REFERENCES ayn_office.access_events(workspace_id,id)
);
CREATE TABLE ayn_campaign_fixture.entries (
  workspace_id text NOT NULL,
  campaign_id text NOT NULL,
  id text COLLATE "C" NOT NULL CHECK (id ~ '^fixture-[a-z0-9-]{1,60}$'),
  title text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 160),
  kind text NOT NULL CHECK (kind IN ('activity','visit')),
  status text NOT NULL CHECK (status IN ('planned','completed','cancelled')),
  starts_ms bigint NOT NULL,
  ends_ms bigint NOT NULL CHECK (ends_ms>starts_ms),
  occurred_ms bigint,
  evidence_ref text CHECK (evidence_ref ~ '^fixture-[a-z0-9-]{1,60}$'),
  version int NOT NULL CHECK (version>0),
  PRIMARY KEY (workspace_id,campaign_id,id),
  FOREIGN KEY (workspace_id,campaign_id) REFERENCES ayn_campaign_fixture.campaigns(workspace_id,campaign_id),
  CHECK ((status='completed') = (occurred_ms IS NOT NULL)),
  CHECK (evidence_ref IS NULL OR status='completed')
);
CREATE INDEX fixture_campaign_register_page ON ayn_campaign_fixture.entries(workspace_id,campaign_id,starts_ms,id);
GRANT USAGE ON SCHEMA ayn_campaign_fixture TO ayn_staging_iam_agenda;
GRANT SELECT ON ALL TABLES IN SCHEMA ayn_campaign_fixture TO ayn_staging_iam_agenda;
