BEGIN;
SET LOCAL search_path=ayn_office,pg_catalog;

-- Native Agenda report candidates only. Immutable source totals, no fixture data,
-- provider, schedule, or claim that recorded Agenda equals all organizational history.
CREATE TABLE annual_agenda_drafts (
  workspace_id text NOT NULL REFERENCES workspaces(id),
  artifact_id text NOT NULL CHECK (artifact_id ~ '^[a-z0-9_-]{1,64}$'),
  year integer NOT NULL CHECK (year BETWEEN 2000 AND 2098),
  creator_subject text NOT NULL REFERENCES identities(subject),
  creator_mandate_id text NOT NULL REFERENCES mandates(id),
  captured_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  month_counts integer[] NOT NULL CHECK (cardinality(month_counts)=12 AND array_position(month_counts,NULL) IS NULL AND 0<=ALL(month_counts)),
  PRIMARY KEY (workspace_id,artifact_id),
  UNIQUE (workspace_id,artifact_id,year)
);
CREATE TABLE annual_agenda_review_requests (
  workspace_id text NOT NULL,artifact_id text NOT NULL,
  requested_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  PRIMARY KEY (workspace_id,artifact_id),
  FOREIGN KEY (workspace_id,artifact_id) REFERENCES annual_agenda_drafts(workspace_id,artifact_id)
);
CREATE TABLE annual_agenda_reviews (
  workspace_id text NOT NULL,artifact_id text NOT NULL,
  reviewer_subject text NOT NULL REFERENCES identities(subject),
  reviewer_mandate_id text NOT NULL REFERENCES mandates(id),
  decision text NOT NULL CHECK (decision IN ('approve','return')),
  reviewed_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  PRIMARY KEY (workspace_id,artifact_id),
  FOREIGN KEY (workspace_id,artifact_id) REFERENCES annual_agenda_review_requests(workspace_id,artifact_id)
);
CREATE TABLE annual_agenda_finals (
  workspace_id text NOT NULL,artifact_id text NOT NULL,year integer NOT NULL,
  finalized_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  PRIMARY KEY (workspace_id,artifact_id),
  UNIQUE (workspace_id,year),
  FOREIGN KEY (workspace_id,artifact_id,year) REFERENCES annual_agenda_drafts(workspace_id,artifact_id,year),
  FOREIGN KEY (workspace_id,artifact_id) REFERENCES annual_agenda_reviews(workspace_id,artifact_id)
);

CREATE FUNCTION annual_agenda_actor()
RETURNS TABLE(id text,subject text,workspace_id text,role text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,ayn_office AS $$
  SELECT a.id,a.subject,a.workspace_id,a.role FROM staging_actor() a
  WHERE a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL
$$;

-- The application role cannot supply capture time or the aggregate. The trigger
-- freezes an atomic statement view of native office Agenda (no private rows).
CREATE FUNCTION capture_annual_agenda_months()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,ayn_office AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM annual_agenda_actor() a WHERE a.workspace_id=NEW.workspace_id
    AND a.id=NEW.creator_mandate_id AND a.subject=NEW.creator_subject) THEN
    RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Annual Agenda scope not allowed';
  END IF;
  SELECT array_agg(COALESCE(t.amount,0)::int ORDER BY m.month) INTO NEW.month_counts
  FROM generate_series(1,12) m(month)
  LEFT JOIN (
    SELECT EXTRACT(MONTH FROM to_timestamp(e.starts_at/1000.0) AT TIME ZONE 'Asia/Jakarta')::int AS month,
      count(*) AS amount FROM agenda_entries e WHERE e.workspace_id=NEW.workspace_id
      AND e.visibility='office' AND e.status='scheduled'
      AND e.starts_at >= (EXTRACT(EPOCH FROM make_timestamptz(NEW.year,1,1,0,0,0,'Asia/Jakarta'))*1000)::bigint
      AND e.starts_at < (EXTRACT(EPOCH FROM make_timestamptz(NEW.year+1,1,1,0,0,0,'Asia/Jakarta'))*1000)::bigint
    GROUP BY 1
  ) t USING (month);
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION annual_agenda_actor(),capture_annual_agenda_months() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION annual_agenda_actor() TO ayn_staging_iam_agenda;
CREATE TRIGGER capture_annual_agenda_before_insert
BEFORE INSERT ON annual_agenda_drafts FOR EACH ROW EXECUTE FUNCTION capture_annual_agenda_months();

DO $policy$
DECLARE relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY['annual_agenda_drafts','annual_agenda_review_requests','annual_agenda_reviews','annual_agenda_finals']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',relation);
    EXECUTE format('REVOKE ALL ON %I FROM PUBLIC',relation);
    EXECUTE format('GRANT SELECT ON %I TO ayn_staging_iam_agenda',relation);
    EXECUTE format('CREATE POLICY annual_read ON %I FOR SELECT TO ayn_staging_iam_agenda
      USING (workspace_id IN (SELECT a.workspace_id FROM annual_agenda_actor() a))',relation);
  END LOOP;
END
$policy$;

GRANT INSERT(workspace_id,artifact_id,year,creator_subject,creator_mandate_id) ON annual_agenda_drafts TO ayn_staging_iam_agenda;
GRANT INSERT(workspace_id,artifact_id) ON annual_agenda_review_requests TO ayn_staging_iam_agenda;
GRANT INSERT(workspace_id,artifact_id,reviewer_subject,reviewer_mandate_id,decision) ON annual_agenda_reviews TO ayn_staging_iam_agenda;
GRANT INSERT(workspace_id,artifact_id,year) ON annual_agenda_finals TO ayn_staging_iam_agenda;

CREATE POLICY annual_capture ON annual_agenda_drafts FOR INSERT TO ayn_staging_iam_agenda WITH CHECK (
  year<=EXTRACT(YEAR FROM statement_timestamp() AT TIME ZONE 'Asia/Jakarta') AND EXISTS (
    SELECT 1 FROM annual_agenda_actor() a WHERE a.workspace_id=annual_agenda_drafts.workspace_id
      AND a.id=creator_mandate_id AND a.subject=creator_subject)
);
CREATE POLICY annual_request ON annual_agenda_review_requests FOR INSERT TO ayn_staging_iam_agenda WITH CHECK (EXISTS (
  SELECT 1 FROM annual_agenda_drafts d JOIN annual_agenda_actor() a ON a.workspace_id=d.workspace_id
  WHERE d.workspace_id=annual_agenda_review_requests.workspace_id AND d.artifact_id=annual_agenda_review_requests.artifact_id
    AND d.creator_subject=a.subject AND d.creator_mandate_id=a.id
));
CREATE POLICY annual_decision ON annual_agenda_reviews FOR INSERT TO ayn_staging_iam_agenda WITH CHECK (EXISTS (
  SELECT 1 FROM annual_agenda_drafts d JOIN annual_agenda_review_requests q USING(workspace_id,artifact_id)
    JOIN annual_agenda_actor() a ON a.workspace_id=d.workspace_id
  WHERE d.workspace_id=annual_agenda_reviews.workspace_id AND d.artifact_id=annual_agenda_reviews.artifact_id
    AND a.role='owner' AND a.subject=reviewer_subject AND a.id=reviewer_mandate_id AND a.subject<>d.creator_subject
));
CREATE POLICY annual_finalize ON annual_agenda_finals FOR INSERT TO ayn_staging_iam_agenda WITH CHECK (EXISTS (
  SELECT 1 FROM annual_agenda_drafts d JOIN annual_agenda_reviews r USING(workspace_id,artifact_id)
    JOIN annual_agenda_actor() a ON a.workspace_id=d.workspace_id
  WHERE d.workspace_id=annual_agenda_finals.workspace_id AND d.artifact_id=annual_agenda_finals.artifact_id
    AND d.year=annual_agenda_finals.year AND a.role='owner'
    AND a.subject=r.reviewer_subject AND a.id=r.reviewer_mandate_id AND r.decision='approve'
    AND d.captured_at>=make_timestamptz(d.year+1,1,1,0,0,0,'Asia/Jakarta')
));

COMMIT;
