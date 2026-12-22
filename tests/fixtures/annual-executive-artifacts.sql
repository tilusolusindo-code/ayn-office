-- Local disposable fixture only. No staging/production migration.
CREATE TABLE ayn_analytics_rehearsal.annual_drafts (
  workspace_id text NOT NULL CHECK (workspace_id ~ '^fixture-[a-z0-9-]{1,60}$'),
  artifact_id text NOT NULL CHECK (artifact_id ~ '^fixture-[a-z0-9-]{1,60}$'),
  year int NOT NULL CHECK (year BETWEEN 2000 AND 2098),
  metric_version text NOT NULL CHECK (metric_version ~ '^v[1-9][0-9]{0,5}$'),
  creator text NOT NULL REFERENCES ayn_office.identities(subject),
  created_at_ms bigint NOT NULL,
  payload jsonb NOT NULL,
  PRIMARY KEY (workspace_id,artifact_id),
  UNIQUE (workspace_id,artifact_id,year,metric_version),
  CHECK ((payload->>'synthetic')::bool IS TRUE AND (payload->>'year')::int IS NOT DISTINCT FROM year
    AND (payload->>'metricVersion') IS NOT DISTINCT FROM metric_version)
);

CREATE TABLE ayn_analytics_rehearsal.annual_reviews (
  workspace_id text NOT NULL,
  artifact_id text NOT NULL,
  reviewer text NOT NULL REFERENCES ayn_office.identities(subject),
  decision text NOT NULL CHECK (decision IN ('approve','return')),
  reviewed_at_ms bigint NOT NULL,
  PRIMARY KEY (workspace_id,artifact_id),
  UNIQUE (workspace_id,artifact_id,reviewer),
  FOREIGN KEY(workspace_id,artifact_id) REFERENCES ayn_analytics_rehearsal.annual_drafts(workspace_id,artifact_id)
);

CREATE TABLE ayn_analytics_rehearsal.annual_finals (
  workspace_id text NOT NULL,
  artifact_id text NOT NULL,
  year int NOT NULL,
  metric_version text NOT NULL,
  reviewer text NOT NULL,
  finalized_at_ms bigint NOT NULL,
  PRIMARY KEY (workspace_id,artifact_id),
  UNIQUE (workspace_id,year,metric_version),
  FOREIGN KEY (workspace_id,artifact_id,year,metric_version)
    REFERENCES ayn_analytics_rehearsal.annual_drafts(workspace_id,artifact_id,year,metric_version),
  FOREIGN KEY (workspace_id,artifact_id,reviewer)
    REFERENCES ayn_analytics_rehearsal.annual_reviews(workspace_id,artifact_id,reviewer)
);
REVOKE ALL ON ayn_analytics_rehearsal.annual_drafts,ayn_analytics_rehearsal.annual_reviews,ayn_analytics_rehearsal.annual_finals FROM PUBLIC;
GRANT USAGE ON SCHEMA ayn_analytics_rehearsal TO ayn_staging_iam_agenda;
GRANT SELECT,INSERT ON ayn_analytics_rehearsal.annual_drafts,ayn_analytics_rehearsal.annual_reviews,
  ayn_analytics_rehearsal.annual_finals TO ayn_staging_iam_agenda;
