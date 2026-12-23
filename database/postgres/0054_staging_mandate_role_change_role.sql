BEGIN;
SET LOCAL search_path = ayn_office, pg_catalog;
GRANT EXECUTE ON FUNCTION change_mandate_role(TEXT,TEXT,TEXT,TEXT,TEXT) TO ayn_staging_iam_agenda;
COMMIT;
