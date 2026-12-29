-- Deterministic catalog snapshot of schema ayn_office plus ayn_* roles (no row data, no secrets).
-- Used to prove (a) V3 changes nothing pre-existing and (b) rollback restores the exact pre-V3 catalog.
\pset tuples_only on
\pset format unaligned
SELECT line FROM (
  SELECT 'table|'||c.relname||'|'||pg_get_userbyid(c.relowner)||'|rls='||c.relrowsecurity||'|force='||c.relforcerowsecurity||'|acl='||coalesce(c.relacl::text,'') AS line
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='ayn_office' AND c.relkind IN ('r','p','v','m','S')
  UNION ALL
  SELECT 'column_acl|'||c.relname||'.'||a.attname||'|'||a.attacl::text
    FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='ayn_office' AND a.attacl IS NOT NULL AND NOT a.attisdropped
  UNION ALL
  SELECT 'policy|'||tablename||'|'||policyname||'|'||cmd||'|'||roles::text||'|'||md5(coalesce(qual,'')||'~'||coalesce(with_check,''))
    FROM pg_policies WHERE schemaname='ayn_office'
  UNION ALL
  SELECT 'function|'||p.oid::regprocedure::text||'|'||pg_get_userbyid(p.proowner)||'|secdef='||p.prosecdef||'|cfg='||coalesce(p.proconfig::text,'')||'|acl='||coalesce(p.proacl::text,'')||'|src='||md5(p.prosrc)
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='ayn_office'
  UNION ALL
  SELECT 'trigger|'||c.relname||'|'||t.tgname||'|'||md5(pg_get_triggerdef(t.oid))
    FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='ayn_office' AND NOT t.tgisinternal
  UNION ALL
  SELECT 'schema|'||nspname||'|'||pg_get_userbyid(nspowner)||'|'||coalesce(nspacl::text,'') FROM pg_namespace WHERE nspname='ayn_office'
  UNION ALL
  SELECT 'role|'||rolname||'|login='||rolcanlogin||'|super='||rolsuper||'|inherit='||rolinherit||'|bypassrls='||rolbypassrls||'|createrole='||rolcreaterole
    FROM pg_roles WHERE rolname LIKE 'ayn\_%'
  UNION ALL
  SELECT 'membership|'||g.rolname||'|'||m.rolname||'|admin='||am.admin_option||'|inherit='||am.inherit_option||'|set='||am.set_option
    FROM pg_auth_members am JOIN pg_roles g ON g.oid=am.roleid JOIN pg_roles m ON m.oid=am.member WHERE g.rolname LIKE 'ayn\_%'
) s ORDER BY line;
