import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import console from 'node:console'
import {createHash} from 'node:crypto'
import {appendFile,mkdtemp,readFile,readdir} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import process from 'node:process'
import {URL} from 'node:url'
import postgres from '../../apps/api/node_modules/postgres/src/index.js'

const [bin,scratch]=process.argv.slice(2)
if(!bin||!scratch||process.argv.length!==4)throw new Error('Provide a PostgreSQL 17 bin directory and an existing private scratch directory.')
const command=(name,args)=>execFileSync(join(resolve(bin),name),args,{encoding:'utf8',stdio:['ignore','pipe','pipe']})
const version=command('postgres',['--version']).trim()
assert.match(version,/^postgres \(PostgreSQL\) 17\./)
const cluster=await mkdtemp(join(resolve(scratch),'ayn-rc-pg17-'))
const data=join(cluster,'data')
const port=57449
const root=new URL('../../database/postgres/',import.meta.url)
const names=(await readdir(root)).filter(name=>/^\d{4}_.+\.sql$/.test(name)).sort()
assert.equal(new Set(names.map(name=>name.slice(0,4))).size,names.length)
const expected='0049_approval_task_follow_up.sql'
assert.equal(names.at(-1),expected)
const probe=await readFile(new URL('./staging-v33-catalog-probe.sql',import.meta.url),'utf8')
const sql=async name=>readFile(new URL(name,root),'utf8')
const hash=value=>createHash('sha256').update(value).digest('hex')
const profile=prefix=>names.filter(name=>Number(name.slice(0,4))<=prefix&&name!=='0002_private_storage_bucket.sql')
const ledger=profile(49)
const migration=await sql(expected)
assert.match(migration,/^BEGIN;[\s\S]+COMMIT;\s*$/)

command('initdb',['-D',data,'-U','rc_admin','--auth-local=trust','--auth-host=reject','--no-locale','--encoding=UTF8'])
// No TCP listener. Only this private scratch directory contains the Unix socket.
await appendFile(join(data,'postgresql.conf'),`\nlisten_addresses=''\nport=${port}\nunix_socket_directories='${cluster.replaceAll("'","''")}'\n`)
command('pg_ctl',['-D',data,'-l',join(cluster,'postgres.log'),'-w','start'])
let admin,runtime
try {
  const connection={host:cluster,port,database:'postgres',ssl:false,max:1,onnotice:()=>{}}
  admin=postgres({...connection,username:'rc_admin'})
  for(const name of profile(48))await admin.unsafe(await sql(name))
  await admin.unsafe('CREATE ROLE ayn_app_staging LOGIN INHERIT; GRANT ayn_staging_iam_agenda TO ayn_app_staging')
  runtime=postgres({...connection,username:'ayn_app_staging'})
  const checkBaseline=()=>runtime.begin('read only',async tx=>(await tx.unsafe(probe))[0])
  const baseline=await checkBaseline()
  assert.equal(baseline.direct_staging_role,true)
  assert.equal(baseline.shape_matches,true)
  const [before]=await admin`SELECT to_regclass('ayn_office.approval_task_receipts') IS NULL AS missing`
  assert.equal(before.missing,true)

  const rollback=new Error('intentional fixture DDL rollback')
  await assert.rejects(admin.begin(async tx=>{
    await tx.unsafe(migration.replace(/^BEGIN;|COMMIT;\s*$/g,''))
    const [present]=await tx`SELECT to_regclass('ayn_office.approval_task_receipts') IS NOT NULL AS created`
    assert.equal(present.created,true)
    throw rollback
  }),error=>error===rollback)
  const [afterRollback]=await admin`SELECT to_regclass('ayn_office.approval_task_receipts') IS NULL AS missing`
  assert.equal(afterRollback.missing,true)

  await admin.unsafe(migration)
  const after=await checkBaseline()
  assert.deepEqual(after,baseline)
  const [receipt]=await runtime.begin('read only',tx=>tx`
    SELECT c.relrowsecurity AS rls, pg_get_userbyid(c.relowner)<>current_user AS separate_owner,
      has_table_privilege(current_user,c.oid,'SELECT') AS can_select,
      has_table_privilege(current_user,c.oid,'INSERT') AS can_insert,
      has_any_column_privilege(current_user,c.oid,'UPDATE') AS can_update,
      has_table_privilege(current_user,c.oid,'DELETE') AS can_delete,
      has_table_privilege(current_user,c.oid,'TRUNCATE') AS can_truncate,
      ARRAY(SELECT p.polcmd::text FROM pg_policy p WHERE p.polrelid=c.oid ORDER BY p.polcmd::text) AS commands
    FROM pg_class c WHERE c.oid='ayn_office.approval_task_receipts'::regclass`)
  assert.deepEqual(receipt,{
    rls:true,separate_owner:true,can_select:true,can_insert:true,can_update:false,can_delete:false,can_truncate:false,commands:['a','r'],
  })
  console.log(JSON.stringify({database:version,transport:'temporary Unix socket only',purpose:'synthetic-ddl-compatibility',
    appliedCount:ledger.length,providerStorageSkipped:'0002_private_storage_bucket.sql',localReadOnlyProbeV7Unchanged:true,
    migration0049Rollback:true,migration0049ReceiptPolicy:receipt,
    pins:Object.fromEntries(await Promise.all(ledger.filter(name=>Number(name.slice(0,4))>=38).map(async name=>[name,hash(await sql(name))]))),
  },null,2))
} finally {
  await Promise.all([runtime?.end(),admin?.end()])
  command('pg_ctl',['-D',data,'-m','fast','-w','stop'])
}
