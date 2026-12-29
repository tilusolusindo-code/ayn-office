-- Minimal stand-ins for platform objects Supabase provides before any AYN migration runs.
-- Run as the harness superuser on a disposable database. Nothing here is an AYN object.
DO $stub$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
END $stub$;
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp" SCHEMA extensions;
GRANT USAGE ON SCHEMA extensions TO PUBLIC;
CREATE SCHEMA IF NOT EXISTS storage;
CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
CREATE TABLE storage.objects(id uuid DEFAULT gen_random_uuid(),bucket_id text);
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
-- Migration 0002 writes to storage.*: the platform grants this to the project owner role (the executor).
GRANT USAGE,CREATE ON SCHEMA storage TO :"executor";
GRANT ALL ON ALL TABLES IN SCHEMA storage TO :"executor";
ALTER TABLE storage.buckets OWNER TO :"executor";
ALTER TABLE storage.objects OWNER TO :"executor";
