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


-- 7. Inspect effective membership and privilege edges for the staging Worker role.
-- This does not impersonate the role; it reports catalog grants for review.
SELECT member_role.rolname AS member_role,
       granted_role.rolname AS granted_role,
       am.admin_option,
       am.inherit_option,
       am.set_option
FROM pg_catalog.pg_auth_members am
JOIN pg_catalog.pg_roles granted_role ON granted_role.oid=am.roleid
JOIN pg_catalog.pg_roles member_role ON member_role.oid=am.member
WHERE member_role.rolname='ayn_staging_iam_agenda'
   OR granted_role.rolname='ayn_staging_iam_agenda'
ORDER BY member_role.rolname,granted_role.rolname;

SELECT
  CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname='ayn_staging_iam_agenda')
    THEN pg_catalog.has_schema_privilege('ayn_staging_iam_agenda','ayn_office','USAGE') END AS worker_schema_usage,
  CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname='ayn_staging_iam_agenda')
    THEN pg_catalog.has_schema_privilege('ayn_staging_iam_agenda','ayn_office','CREATE') END AS worker_schema_create,
  CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname='ayn_staging_iam_agenda')
         AND pg_catalog.to_regclass('ayn_office.mandates') IS NOT NULL
    THEN pg_catalog.has_table_privilege('ayn_staging_iam_agenda','ayn_office.mandates','SELECT') END AS worker_mandates_select,
  CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname='ayn_staging_iam_agenda')
         AND pg_catalog.to_regclass('ayn_office.sessions') IS NOT NULL
    THEN pg_catalog.has_table_privilege('ayn_staging_iam_agenda','ayn_office.sessions','SELECT') END AS worker_sessions_select,
  CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname='ayn_staging_iam_agenda')
         AND pg_catalog.to_regprocedure('ayn_office.staging_actor()') IS NOT NULL
    THEN pg_catalog.has_function_privilege('ayn_staging_iam_agenda','ayn_office.staging_actor()','EXECUTE') END AS worker_staging_actor_execute;

-- 8. Inspect function-level search_path configuration and hash primitives.
SELECT p.oid::regprocedure AS function_signature,
       pg_catalog.pg_get_userbyid(p.proowner) AS owner,
       p.prosecdef AS security_definer,
       p.proconfig AS function_settings,
       p.proacl AS function_acl
FROM pg_catalog.pg_proc p
JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='ayn_office'
  AND p.proname IN ('staging_actor','gis_require_registry_actor','gis_require_registry_actor_pair')
ORDER BY p.proname,p.oid::regprocedure::text;

SELECT n.nspname AS schema_name, p.proname AS function_name,
       pg_catalog.pg_get_function_identity_arguments(p.oid) AS arguments,
       pg_catalog.pg_get_userbyid(p.proowner) AS owner,
       p.prosecdef AS security_definer,
       p.provolatile AS volatility
FROM pg_catalog.pg_proc p
JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
WHERE p.proname IN ('digest','sha256')
ORDER BY n.nspname,p.proname;

-- 9. Record the effective transaction/session settings visible to this preflight connection.
-- These values describe this connection, not necessarily the Worker's Hyperdrive session.
SELECT current_setting('transaction_isolation') AS transaction_isolation,
       current_setting('row_security') AS row_security,
       current_setting('search_path') AS search_path,
       current_setting('statement_timeout') AS statement_timeout,
       current_setting('session_replication_role') AS session_replication_role;


-- 10. Inspect campaign/location tables needed for historical attribution mapping.
-- Missing tables simply produce fewer/no rows; do not infer schema from application types.
WITH target_tables(table_name) AS (
  VALUES
    ('campaign_registers'),
    ('campaign_register_plans'),
    ('campaign_register_audit'),
    ('campaign_register_source_links'),
    ('agenda_entries'),
    ('pora_events'),
    ('pora_locations')
)
SELECT tt.table_name,
       c.relkind,
       c.relrowsecurity,
       c.relforcerowsecurity,
       pg_catalog.obj_description(c.oid,'pg_class') AS table_comment
FROM target_tables tt
LEFT JOIN pg_catalog.pg_namespace target_ns ON target_ns.nspname='ayn_office'
LEFT JOIN pg_catalog.pg_class c ON c.relname=tt.table_name AND c.relnamespace=target_ns.oid
ORDER BY tt.table_name;

WITH target_tables(table_name) AS (
  VALUES
    ('campaign_registers'),
    ('campaign_register_plans'),
    ('campaign_register_audit'),
    ('campaign_register_source_links'),
    ('agenda_entries'),
    ('pora_events'),
    ('pora_locations')
)
SELECT c.relname AS table_name, a.attnum, a.attname,
       pg_catalog.format_type(a.atttypid,a.atttypmod) AS data_type,
       a.attnotnull AS not_null,
       pg_catalog.pg_get_expr(ad.adbin,ad.adrelid) AS default_expression
FROM pg_catalog.pg_attribute a
JOIN pg_catalog.pg_class c ON c.oid=a.attrelid
JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
LEFT JOIN pg_catalog.pg_attrdef ad ON ad.adrelid=c.oid AND ad.adnum=a.attnum
JOIN target_tables tt ON tt.table_name=c.relname
WHERE n.nspname='ayn_office' AND c.relkind IN ('r','p')
  AND a.attnum>0 AND NOT a.attisdropped
ORDER BY c.relname,a.attnum;

-- 11. Primary, unique, foreign-key, check and exclusion constraints for campaign/location tables.
SELECT c.relname AS table_name, con.conname, con.contype,
       pg_catalog.pg_get_constraintdef(con.oid,true) AS definition,
       con.convalidated
FROM pg_catalog.pg_constraint con
JOIN pg_catalog.pg_class c ON c.oid=con.conrelid
JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='ayn_office'
  AND c.relname IN (
    'campaign_registers','campaign_register_plans',
    'campaign_register_audit','campaign_register_source_links',
    'agenda_entries','pora_events','pora_locations'
  )
ORDER BY c.relname,con.contype,con.conname;

-- 12. RLS policies, grants, indexes and non-internal triggers on campaign/location tables.
SELECT tablename,policyname,permissive,roles,cmd,qual,with_check
FROM pg_catalog.pg_policies
WHERE schemaname='ayn_office'
  AND tablename IN (
    'campaign_registers','campaign_register_plans',
    'campaign_register_audit','campaign_register_source_links',
    'agenda_entries','pora_events','pora_locations'
  )
ORDER BY tablename,policyname;

SELECT table_name,grantee,privilege_type
FROM information_schema.role_table_grants
WHERE table_schema='ayn_office'
  AND table_name IN (
    'campaign_registers','campaign_register_plans',
    'campaign_register_audit','campaign_register_source_links',
    'agenda_entries','pora_events','pora_locations'
  )
ORDER BY table_name,grantee,privilege_type;

SELECT c.relname AS table_name, i.relname AS index_name,
       pg_catalog.pg_get_indexdef(i.oid) AS definition
FROM pg_catalog.pg_index x
JOIN pg_catalog.pg_class c ON c.oid=x.indrelid
JOIN pg_catalog.pg_class i ON i.oid=x.indexrelid
JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='ayn_office'
  AND c.relname IN (
    'campaign_registers','campaign_register_plans',
    'campaign_register_audit','campaign_register_source_links',
    'agenda_entries','pora_events','pora_locations'
  )
ORDER BY c.relname,i.relname;

SELECT c.relname AS table_name,t.tgname,
       pg_catalog.pg_get_triggerdef(t.oid,true) AS definition
FROM pg_catalog.pg_trigger t
JOIN pg_catalog.pg_class c ON c.oid=t.tgrelid
JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='ayn_office' AND NOT t.tgisinternal
  AND c.relname IN (
    'campaign_registers','campaign_register_plans',
    'campaign_register_audit','campaign_register_source_links',
    'agenda_entries','pora_events','pora_locations'
  )
ORDER BY c.relname,t.tgname;

-- 13. Inspect campaign authorization helpers referenced by the application.
SELECT p.oid::regprocedure AS function_signature,
       pg_catalog.pg_get_userbyid(p.proowner) AS owner,
       p.provolatile,p.prosecdef,p.proconfig,p.proacl,
       pg_catalog.pg_get_functiondef(p.oid) AS definition
FROM pg_catalog.pg_proc p
JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='ayn_office'
  AND p.proname IN (
    'staging_campaign_actor',
    'staging_campaign_source_visible',
    'staging_actor'
  )
ORDER BY p.proname,p.oid::regprocedure::text;


-- 14. Enumerate all campaign/mandate/delegation command functions, including overloads.
-- This avoids assuming exact helper names from TypeScript call sites.
SELECT p.oid::regprocedure AS function_signature,
       p.proname AS function_name,
       pg_catalog.pg_get_userbyid(p.proowner) AS owner,
       p.provolatile AS volatility,
       p.prosecdef AS security_definer,
       p.proconfig AS function_settings,
       p.proacl AS function_acl,
       pg_catalog.pg_get_functiondef(p.oid) AS definition
FROM pg_catalog.pg_proc p
JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='ayn_office'
  AND (
    p.proname ILIKE '%campaign%'
    OR p.proname ILIKE '%mandate%'
    OR p.proname ILIKE '%delegat%'
    OR p.proname ILIKE '%revoke%'
  )
ORDER BY p.proname,p.oid::regprocedure::text;

-- 15. Enumerate function EXECUTE privileges for the Worker and PUBLIC.
-- NULL ACL means PostgreSQL default function privileges apply; inspect has_function_privilege too.
SELECT p.oid::regprocedure AS function_signature,
       CASE WHEN EXISTS (
         SELECT 1 FROM pg_catalog.pg_roles r
         WHERE r.rolname='ayn_staging_iam_agenda'
       ) THEN pg_catalog.has_function_privilege('ayn_staging_iam_agenda',p.oid,'EXECUTE')
       ELSE NULL END AS worker_execute,
       EXISTS (
         SELECT 1
         FROM pg_catalog.aclexplode(
           COALESCE(p.proacl,pg_catalog.acldefault('f',p.proowner))
         ) acl
         WHERE acl.grantee=0 AND acl.privilege_type='EXECUTE'
       ) AS public_execute,
       p.proacl AS raw_acl
FROM pg_catalog.pg_proc p
JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='ayn_office'
  AND (
    p.proname ILIKE '%campaign%'
    OR p.proname ILIKE '%mandate%'
    OR p.proname ILIKE '%delegat%'
    OR p.proname ILIKE '%revoke%'
  )
ORDER BY p.proname,p.oid::regprocedure::text;

ROLLBACK;
