BEGIN;
-- bcrypt runs in the database so a Workers Free plan (10 ms CPU) never hashes passwords.
-- Supabase keeps pgcrypto in "extensions"; PGlite and plain PostgreSQL use "public". Both are searched.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE FUNCTION ayn_office.hash_password(plain TEXT) RETURNS TEXT
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = extensions, public, pg_catalog
AS $$ SELECT crypt(plain, gen_salt('bf', 10)) $$;

CREATE FUNCTION ayn_office.check_password(plain TEXT, stored TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = extensions, public, pg_catalog
AS $$ SELECT stored IS NOT NULL AND crypt(plain, stored) = stored $$;

REVOKE ALL ON FUNCTION ayn_office.hash_password(TEXT), ayn_office.check_password(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ayn_office.hash_password(TEXT), ayn_office.check_password(TEXT, TEXT) TO ayn_staging_iam_agenda;
COMMIT;
