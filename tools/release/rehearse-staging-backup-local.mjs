// Offline only. Never accepts a database URL or accesses staging.
import { Buffer } from 'node:buffer';
import console from 'node:console';
import process from 'node:process';
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir, mkdtemp, readdir, copyFile, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { PGlite } from '@electric-sql/pglite';
import { pgDump } from '@electric-sql/pglite-tools/pg_dump';

const migrations = resolve(process.argv[2] ?? '.', 'database/postgres');
const root = await mkdtemp(resolve(tmpdir(), 'ayn-backup-local-'));
const source = new PGlite();
const target = new PGlite();
const roles = 'CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;';
const runtimeRole = 'CREATE ROLE ayn_app_staging LOGIN INHERIT NOBYPASSRLS IN ROLE ayn_staging_iam_agenda;';
const hash = data => createHash('sha256').update(data).digest('hex');
const run = (db, sql) => db.exec(sql);
const fetchRows = async (db, sql) => (await db.query(sql)).rows;
const qid = s => '"' + s.replaceAll('"', '""') + '"';

async function dataParity(db) {
  const tables = await fetchRows(db, `SELECT schemaname,tablename FROM pg_tables
    WHERE schemaname IN ('ayn_office','storage') ORDER BY schemaname,tablename`);
  return Promise.all(tables.map(async ({schemaname,tablename}) => {
    const rows = await fetchRows(db, `SELECT to_jsonb(t)::text AS val
      FROM ${qid(schemaname)}.${qid(tablename)} t ORDER BY to_jsonb(t)::text COLLATE "C"`);
    return [schemaname,tablename,rows.length,hash(JSON.stringify(rows))];
  }));
}

async function catalogParity(db) {
  await run(db,'SET search_path=public,pg_catalog');
  return {
    objects: await fetchRows(db, `SELECT n.nspname,c.relname,c.relkind,c.relrowsecurity,c.relforcerowsecurity,pg_get_userbyid(c.relowner) AS owner,(SELECT string_agg(format('%s:%s:%s:%s',pg_get_userbyid(acl.grantor),CASE WHEN acl.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(acl.grantee) END,acl.privilege_type,acl.is_grantable),',' ORDER BY pg_get_userbyid(acl.grantor),CASE WHEN acl.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(acl.grantee) END,acl.privilege_type,acl.is_grantable) FROM aclexplode(COALESCE(c.relacl,acldefault(CASE WHEN c.relkind='S' THEN 's'::"char" ELSE 'r'::"char" END,c.relowner))) acl) AS acl,
      CASE WHEN c.relkind IN ('v','m') THEN replace(pg_get_viewdef(c.oid),'( VALUES','(VALUES') ELSE null END AS view
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('ayn_office','storage')
      ORDER BY 1,2`),
    functions: await fetchRows(db, `SELECT n.nspname,p.proname,pg_get_function_identity_arguments(p.oid) AS args,
      pg_get_userbyid(p.proowner) AS owner,(SELECT string_agg(format('%s:%s:%s:%s',pg_get_userbyid(acl.grantor),CASE WHEN acl.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(acl.grantee) END,acl.privilege_type,acl.is_grantable),',' ORDER BY pg_get_userbyid(acl.grantor),CASE WHEN acl.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(acl.grantee) END,acl.privilege_type,acl.is_grantable) FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) acl) AS acl,pg_get_functiondef(p.oid) AS ddl
      FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname IN ('ayn_office','storage') AND p.prokind IN ('f','p') ORDER BY 1,2,3`),
    policies: await fetchRows(db, `SELECT *,array_to_string(roles,',') AS policy_roles FROM pg_policies
      WHERE schemaname IN ('ayn_office','storage') ORDER BY schemaname,tablename,policyname`),
    columns: await fetchRows(db, `SELECT n.nspname,c.relname,a.attnum,a.attname,format_type(a.atttypid,a.atttypmod) AS type,
      a.attnotnull,a.attacl::text AS acl,pg_get_expr(d.adbin,d.adrelid) AS default_expr
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
      LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
      WHERE n.nspname IN ('ayn_office','storage') ORDER BY 1,2,3`),
    constraints: await fetchRows(db, `SELECT n.nspname,c.relname,k.conname,pg_get_constraintdef(k.oid,true) AS ddl,k.convalidated
      FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname IN ('ayn_office','storage') ORDER BY 1,2,3`),
    triggers: await fetchRows(db, `SELECT n.nspname,c.relname,t.tgname,pg_get_triggerdef(t.oid) AS ddl,t.tgenabled
      FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname IN ('ayn_office','storage') AND NOT t.tgisinternal ORDER BY 1,2,3`),
    schema: await fetchRows(db, `SELECT nspname,pg_get_userbyid(nspowner) AS owner,nspacl::text AS acl
      FROM pg_namespace WHERE nspname IN ('ayn_office','storage') ORDER BY 1`),
  };
}
try {
  await run(source, roles + `
    CREATE SCHEMA storage;
    CREATE TABLE storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    CREATE TABLE storage.objects(bucket_id text REFERENCES storage.buckets(id),name text,PRIMARY KEY(bucket_id,name));
    ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
    GRANT USAGE ON SCHEMA storage TO anon,authenticated;
    GRANT SELECT ON storage.objects TO anon,authenticated;
    CREATE POLICY unrelated_client_allow ON storage.objects FOR SELECT TO anon,authenticated USING (true);`);
  const names = (await readdir(migrations)).filter(s => /^00\d\d_.*\.sql$/.test(s) && s < '0038').sort();
  assert.equal(names.at(-1)?.slice(0,4),'0037');
  for (const name of names) await run(source,await readFile(resolve(migrations,name),'utf8'));
  await run(source, runtimeRole + `
    INSERT INTO ayn_office.workspaces VALUES ('fixture-owner','Kantor sintetis'), ('fixture-other','Kantor terpisah');
    INSERT INTO ayn_office.identities VALUES ('fixture-identity','fixture@example.invalid',1700000000);
    INSERT INTO storage.objects VALUES ('ayn-office-private','synthetic/document.bin');`);
  const expected = await dataParity(source);
  const expectedCatalog = await catalogParity(source);
  const result = await pgDump({pg:source,args:['--schema=ayn_office','--schema=storage','--inserts']});
  const dump = await result.text();
  assert.match(dump,/PostgreSQL database dump complete/);
  await writeFile(resolve(root,'backup.sql'),dump,{mode:0o600,flag:'wx'});
  const signedOffHash = hash(dump);
  // Only known pg_dump psql wrappers can be removed; no SQL gets rewritten.
  const restoredDump = await readFile(resolve(root,'backup.sql'),'utf8');
  assert.equal(hash(restoredDump),signedOffHash);
  const body = restoredDump.replace(/^\\(?:un)?restrict [A-Za-z0-9]+\r?$/gm,'');
  await run(target, roles + `CREATE ROLE ayn_staging_iam_agenda NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
    CREATE ROLE ayn_staging_push_runner NOLOGIN NOINHERIT NOBYPASSRLS;` + runtimeRole);
  await run(target,'BEGIN;\n'+body+'\nCOMMIT;');
  assert.deepEqual(await dataParity(target),expected);
  const actual = await catalogParity(target);
  for (const key of Object.keys(expectedCatalog)) {
    assert.equal(actual[key].length,expectedCatalog[key].length,key);
    for (let i=0;i<actual[key].length;i++) assert.deepEqual(actual[key][i],expectedCatalog[key][i],key);
  }
  await run(target,'SET row_security=on');
  for (const role of ['anon','authenticated']) {
    await run(target,`SET ROLE ${role};`);
    assert.deepEqual(await fetchRows(target,'SELECT name FROM storage.objects'),[]);
    assert.deepEqual(await fetchRows(target,"SELECT has_schema_privilege(current_user,'ayn_office','USAGE') AS can_use"),[{can_use:false}]);
    await run(target,'RESET ROLE');
  }
  await run(target,'SET ROLE ayn_app_staging');
  assert.deepEqual(await fetchRows(target,`SELECT has_schema_privilege(current_user,'ayn_office','USAGE') AS can_use,
      has_table_privilege(current_user,'ayn_office.workspaces','DELETE') AS can_delete`),[{can_use:true,can_delete:false}]);
  await run(target,'RESET ROLE');
  assert.deepEqual(await fetchRows(target,"SELECT public FROM storage.buckets WHERE id='ayn-office-private'"),[{public:false}]);
  for (const folder of ['source','backup','restored']) await mkdir(resolve(root,folder,'synthetic'),{recursive:true,mode:0o700});
  const objectKey='synthetic/document.bin';
  const object = Buffer.from('AYN Office synthetic restore fixture\n');
  await writeFile(resolve(root,'source',objectKey),object,{mode:0o600,flag:'wx'});
  await copyFile(resolve(root,'source',objectKey),resolve(root,'backup',objectKey));
  const expectedObject = hash(await readFile(resolve(root,'source',objectKey)));
  assert.equal(hash(await readFile(resolve(root,'backup',objectKey))),expectedObject);
  await copyFile(resolve(root,'backup',objectKey),resolve(root,'restored',objectKey));
  assert.equal(hash(await readFile(resolve(root,'restored',objectKey))),expectedObject);
  assert.deepEqual(await fetchRows(target,'SELECT name FROM storage.objects'),[{name:objectKey}]);
  console.log(JSON.stringify({mode:'offline-synthetic',tables:expected.length,policies:actual.policies.length,schemaAclRls:'pass',isolatedRestore:'pass',clientDenials:2,privateObjectSha256:expectedObject,fixtureRuntimePrivilege:'pass; not a separate login'}));
} finally {
  await Promise.allSettled([source.close(),target.close()]);
  await rm(root,{force:true,recursive:true});
}
