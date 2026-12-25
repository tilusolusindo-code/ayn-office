-- GIS Migration A preflight — READ ONLY.
-- Safe to run against a staging database for evidence collection.
-- This script performs SELECTs only: no DDL, DML, extension installation, or settings changes.
-- Run using the same database role/path used by the staging Worker where possible.

BEGIN TRANSACTION READ ONLY;

-- 1. Confirm schema, server version, PostGIS availability, and relevant roles.
SELECT current_database() AS database_name,
       current_user AS database_role,
       current_schema() AS current_schema,
       current_setting('server_version') AS postgres_version;

SELECT e.extname, e.extversion, n.nspname AS extension_schema
FROM pg_catalog.pg_extension e
JOIN pg_catalog.pg_namespace n ON n.oid=e.extnamespace
WHERE e.extname IN ('postgis','postgis_topology')
ORDER BY e.extname;

SELECT rolname, rolsuper, rolcreaterole, rolcreatedb, rolbypassrls, rolinherit
FROM pg_catalog.pg_roles
WHERE rolname IN ('ayn_staging_iam_agenda','postgres','authenticated','anon')
ORDER BY rolname;

-- 2. Inspect actual key definitions for IAM anchor tables.
SELECT n.nspname AS schema_name, c.relname AS table_name,
       con.conname, con.contype,
       pg_catalog.pg_get_constraintdef(con.oid, true) AS definition
FROM pg_catalog.pg_constraint con
JOIN pg_catalog.pg_class c ON c.oid=con.conrelid
JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='ayn_office'
  AND c.relname IN ('workspaces','mandates','active_mandates','identities')
ORDER BY c.relname, con.contype, con.conname;

-- 3. Inspect columns and nullability used by staging_actor() and RLS policies.
SELECT c.relname AS table_name, a.attnum, a.attname,
       pg_catalog.format_type(a.atttypid,a.atttypmod) AS data_type,
       a.attnotnull AS not_null
FROM pg_catalog.pg_attribute a
JOIN pg_catalog.pg_class c ON c.oid=a.attrelid
JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='ayn_office'
  AND c.relname IN ('workspaces','mandates','active_mandates','identities')
  AND a.attnum>0 AND NOT a.attisdropped
ORDER BY c.relname,a.attnum;

-- 4. Inspect staging_actor() signature, owner, volatility, security mode and definition.
SELECT p.oid::regprocedure AS function_signature,
       pg_catalog.pg_get_userbyid(p.proowner) AS owner,
       p.provolatile, p.prosecdef,
       pg_catalog.pg_get_functiondef(p.oid) AS definition
FROM pg_catalog.pg_proc p
JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='ayn_office' AND p.proname='staging_actor';

-- 5. Inspect existing GIS tables, row security, policies, grants and triggers.
SELECT c.relname AS table_name, c.relrowsecurity, c.relforcerowsecurity
FROM pg_catalog.pg_class c
JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='ayn_office' AND c.relkind='r'
  AND c.relname LIKE 'gis_%'
ORDER BY c.relname;

SELECT tablename, policyname, permissive, roles, cmd, qual, with_check
FROM pg_catalog.pg_policies
WHERE schemaname='ayn_office' AND tablename LIKE 'gis_%'
ORDER BY tablename,policyname;

SELECT c.relname AS table_name, t.tgname,
       pg_catalog.pg_get_triggerdef(t.oid,true) AS definition
FROM pg_catalog.pg_trigger t
JOIN pg_catalog.pg_class c ON c.oid=t.tgrelid
JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='ayn_office' AND NOT t.tgisinternal
  AND c.relname LIKE 'gis_%'
ORDER BY c.relname,t.tgname;

SELECT table_name, grantee, privilege_type
FROM information_schema.role_table_grants
WHERE table_schema='ayn_office' AND table_name LIKE 'gis_%'
ORDER BY table_name,grantee,privilege_type;

-- 6. Inspect current GIS-related functions and execution grants.
SELECT p.oid::regprocedure AS function_signature,
       pg_catalog.pg_get_userbyid(p.proowner) AS owner,
       p.prosecdef,
       pg_catalog.pg_get_functiondef(p.oid) AS definition
FROM pg_catalog.pg_proc p
JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='ayn_office'
  AND (p.proname LIKE '%gis%' OR p.proname='staging_actor')
ORDER BY p.proname;

ROLLBACK;
