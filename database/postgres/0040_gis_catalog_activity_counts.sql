BEGIN;
SET LOCAL search_path = ayn_office,pg_catalog;

-- Compare only existing synthetic catalog references; do not derive assignments
-- from free-text venues or attempt to expose coordinates, raw rows or names.
-- SECURITY INVOKER keeps both source tables subject to the caller's RLS.
CREATE FUNCTION gis_catalog_activity_counts(
  p_workspace text,p_mandate text,p_email text,p_from_ms bigint,p_until_ms bigint
) RETURNS TABLE(catalog_id text,pora_events bigint,office_agenda bigint)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,ayn_office
AS $$
  WITH authorized AS (
    SELECT m.workspace_id FROM staging_actor() m
    JOIN identities i ON i.subject=m.subject AND i.email=p_email
    WHERE m.workspace_id=p_workspace AND m.id=p_mandate AND m.role IN ('owner','assistant')
      AND m.event_id IS NULL AND m.division_id IS NULL
      AND p_from_ms BETWEEN 946659600000 AND 4102333200000
      AND p_until_ms BETWEEN 946659600000 AND 4102333200000
      AND p_until_ms>p_from_ms AND p_until_ms-p_from_ms<=2764800000
      AND mod(p_from_ms,86400000)=61200000 AND mod(p_until_ms,86400000)=61200000
  ), catalog(catalog_id) AS (VALUES ('arena-utara'::text),('balai-utara'::text),('taman-selatan'::text)),
  pora AS (
    SELECT e.synthetic_location_id AS catalog_id,count(*) AS n
    FROM authorized a JOIN pora_events e ON e.workspace_id=a.workspace_id
    JOIN catalog c ON c.catalog_id=e.synthetic_location_id
    WHERE e.starts_at_ms>=p_from_ms AND e.starts_at_ms<p_until_ms
      AND e.status IN ('planned','active','completed')
    GROUP BY e.synthetic_location_id
  ), office AS (
    SELECT g.synthetic_location_id AS catalog_id,count(*) AS n
    FROM authorized a JOIN agenda_entries g ON g.workspace_id=a.workspace_id
    JOIN catalog c ON c.catalog_id=g.synthetic_location_id
    WHERE g.starts_at>=p_from_ms AND g.starts_at<p_until_ms
      AND g.visibility='office' AND g.status='scheduled'
    GROUP BY g.synthetic_location_id
  )
  SELECT c.catalog_id,coalesce(p.n,0),coalesce(o.n,0)
  FROM authorized CROSS JOIN catalog c
  LEFT JOIN pora p USING(catalog_id)
  LEFT JOIN office o USING(catalog_id)
  ORDER BY c.catalog_id
$$;
REVOKE ALL ON FUNCTION gis_catalog_activity_counts(text,text,text,bigint,bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION gis_catalog_activity_counts(text,text,text,bigint,bigint) TO ayn_staging_iam_agenda;

COMMIT;
