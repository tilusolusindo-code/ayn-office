import {readFile,readdir} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {setTimeout} from 'node:timers/promises'
import {afterAll,beforeAll,expect,it} from 'vitest'
import {postgresAgenda} from '../../apps/api/src/agenda/postgres-agenda'
import {postgresGoogleImport} from '../../apps/api/src/google/postgres-import'
import {createPostgresClient} from '../../apps/api/src/postgres/client'
import {postgresAgendaSyncJobs} from '../../apps/api/src/sync/postgres-outbox'

const requireApi = createRequire(new URL('../../apps/api/package.json',import.meta.url))
type Sql = Parameters<typeof createPostgresClient>[0]
const {default:postgres} = requireApi('postgres') as {default:(options:object)=>Sql}
const socket = process.env.AYN_TEST_PG_SOCKET
if (!socket?.startsWith('/')) throw new Error('Set AYN_TEST_PG_SOCKET to a private local PostgreSQL Unix socket directory')
const port = Number(process.env.AYN_TEST_PG_PORT??5432)
const options = {path:socket+'/.s.PGSQL.'+port,port,
  username:process.env.AYN_TEST_PG_USER??process.env.USER,max:1,prepare:false,onnotice:()=>{}}
const dbName = 'ayn_test_'+crypto.randomUUID().replaceAll('-','')
const control = postgres({...options,database:'postgres'})
let created = false
let left:ReturnType<typeof createPostgresClient>
let right:ReturnType<typeof createPostgresClient>
let leftPid:number
let rightPid:number
const session='a'.repeat(64)
const identity={subject:'owner',email:'owner@example.invalid',expiresAt:Math.floor(Date.now()/1000)+3600}
const workspace='office'
const imports = (client:typeof left) => postgresGoogleImport(client,identity,session,workspace)
const agenda = (client:typeof left) => postgresAgenda(client,identity,session,workspace)
const from=Date.now()+60000
const slot = {visibility:'office' as const,title:'Synthetic agenda',location:'',notes:'',
  startsAt:new Date(from).toISOString(),endsAt:new Date(from+60000).toISOString()}

beforeAll(async()=>{
  await control`CREATE DATABASE ${control(dbName)}`
  created=true
  const a = postgres({...options,database:dbName})
  const b = postgres({...options,database:dbName})
  left=createPostgresClient(a)
  right=createPostgresClient(b)
  const migrationDir=new URL('../../database/postgres/',import.meta.url)
  const migrations=(await readdir(migrationDir)).filter(name=>/^\d{4}_.*\.sql$/.test(name)&&!name.startsWith('0002_')).sort()
  for (const name of migrations) await a.unsafe(await readFile(new URL(name,migrationDir),'utf8'))
  await a.unsafe(`
    INSERT INTO ayn_office.workspaces VALUES ('office','Office');
    INSERT INTO ayn_office.identities VALUES ('owner','owner@example.invalid',1);
    INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,starts_at,expires_at)
      VALUES ('owner','owner','office','owner',1,ayn_office.epoch_seconds()+3600);
    INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at)
      VALUES (repeat('a',64),'owner',1,ayn_office.epoch_seconds()+3600);
    INSERT INTO ayn_office.google_calendar_connections(subject,workspace_id,google_subject,google_email,calendar_id,
      calendar_name,refresh_sealed,created_at) VALUES ('owner','office','synthetic','google@example.invalid',
      'calendar','Synthetic calendar','sealed-fixture',1);
    INSERT INTO ayn_office.google_calendar_pull(subject,calendar_id,generation)
      SELECT subject,calendar_id,sync_generation FROM ayn_office.google_calendar_connections;
  `)
  const peers=await Promise.all([a<{pid:number}[]>`SELECT pg_backend_pid() pid`,b<{pid:number}[]>`SELECT pg_backend_pid() pid`])
  leftPid=peers[0][0]!.pid
  rightPid=peers[1][0]!.pid
  expect(leftPid).not.toBe(rightPid)
},20000)

afterAll(async()=>{
  await Promise.all([left?.close(),right?.close()])
  if (created) await control`DROP DATABASE ${control(dbName)}`
  await control.end()
})

it('skips an outbox row leased in an open transaction on a different connection',async()=>{
  for (const id of ['a','b']) {
    expect(await agenda(left).create({...slot,id})).toMatchObject({status:'created'})
    await left.query(`INSERT INTO ayn_office.agenda_google_sync(workspace_id,agenda_id,subject,calendar_id,google_subject,
      generation,remote_id,request_meet) SELECT workspace_id,$1,subject,calendar_id,google_subject,sync_generation,$1,0
      FROM ayn_office.google_calendar_connections`,[id])
  }
  await left.transaction(async tx=>{
    expect(await postgresAgendaSyncJobs(tx).claim('left')).toEqual({remote_id:'a'})
    expect(await postgresAgendaSyncJobs(right).claim('right')).toEqual({remote_id:'b'})
  })
  expect(await postgresAgendaSyncJobs(right).claim('third')).toBeNull()
},15000)

it('imports a candidate once when two connections attempt to consume it',async()=>{
  await left.query(`INSERT INTO ayn_office.google_calendar_candidates VALUES ('owner','external','v1','External',$1,$2,1)`,
    [from,from+60000])
  const results=await Promise.all([
    imports(left).importEvent('external','v1','imp-a'),
    imports(right).importEvent('external','v1','imp-b'),
  ])
  expect(results.filter(result=>result?.created)).toHaveLength(1)
  expect(results[0]?.agendaId).toBeTruthy()
  expect(results[0]?.agendaId).toBe(results[1]?.agendaId)
  const audit=await left.query('SELECT action FROM ayn_office.agenda_audit WHERE agenda_id=$1',[results[0]!.agendaId])
  expect(audit.rows).toEqual([{action:'created'}])
},15000)

it('rejects a reconciliation decision after a competing local agenda update commits',async()=>{
  const agendaId='concurrent-review'
  await left.query(`INSERT INTO ayn_office.google_calendar_candidates VALUES ('owner','review-external','v1','Review',$1,$2,1)`,
    [from,from+60000])
  expect(await imports(left).importEvent('review-external','v1',agendaId)).toMatchObject({created:true})
  await left.query(`INSERT INTO ayn_office.google_agenda_reviews
    VALUES ('owner','office',$1,'cancel-v2',1,'cancel',NULL,NULL,NULL,NULL)`,[agendaId])
  let decision:ReturnType<ReturnType<typeof imports>['decide']>|undefined
  await left.transaction(async tx=>{
    await tx.query(`UPDATE ayn_office.agenda_entries SET version=2,title='Concurrent edit'
      WHERE workspace_id='office' AND id=$1`,[agendaId])
    decision=imports(right).decide({agendaId,revision:'cancel-v2',localVersion:1,choice:'google'})
    let blocked=false
    for (let attempt=0;attempt<100&&!blocked;attempt++) {
      const status=await tx.query<{blocked:boolean}>('SELECT $1::int=ANY(pg_blocking_pids($2::int)) blocked',[leftPid,rightPid])
      blocked=status.rows[0]?.blocked??false
      if (!blocked) await setTimeout(10)
    }
    expect(blocked).toBe(true)
  })
  expect(await decision).toBeNull()
  expect(await agenda(left).get(agendaId)).toMatchObject({title:'Concurrent edit',version:2,status:'scheduled'})
  expect(await imports(right).decide({agendaId,revision:'cancel-v2',localVersion:2,choice:'google'})).toEqual({agenda_id:agendaId})
},15000)

it('rolls back staged candidates when writing the next cursor fails',async()=>{
  const repo=imports(left)
  expect(await repo.claim('successful-page')).toMatchObject({epoch:1})
  expect(await repo.stage('successful-page',1,[{
    id:'staged-external',change:'update',revision:'v1',etag:'v1',title:'Committed fixture',
    start:from,end:from+60000,fingerprint:'synthetic',link:null,echo:false,
  }],'page-after-success',null)).toBe(true)
  expect(await imports(right).list({})).toMatchObject({entries:[{id:'staged-external'}],moreFromGoogle:true})
  await left.query("UPDATE ayn_office.google_calendar_pull SET next_at=0 WHERE subject='owner'")
  expect(await repo.claim('rollback-page')).toMatchObject({epoch:1,page_token:'page-after-success'})
  await left.query("ALTER TABLE ayn_office.google_calendar_pull ADD CONSTRAINT reject_test_cursor CHECK (page_token <> 'reject')")
  try {
    await expect(repo.stage('rollback-page',1,[{
      id:'rollback-external',change:'update',revision:'v1',etag:'v1',title:'Rollback fixture',
      start:from,end:from+60000,fingerprint:'synthetic',link:null,echo:false,
    }],'reject',null)).rejects.toMatchObject({code:'23514'})
    const rows=await right.query("SELECT 1 FROM ayn_office.google_calendar_candidates WHERE event_id='rollback-external'")
    expect(rows.rows).toHaveLength(0)
    const lease=await right.query("SELECT lease,page_token FROM ayn_office.google_calendar_pull WHERE subject='owner'")
    expect(lease.rows).toEqual([{lease:'rollback-page',page_token:'page-after-success'}])
  } finally {
    await left.query('ALTER TABLE ayn_office.google_calendar_pull DROP CONSTRAINT reject_test_cursor')
    await repo.release('rollback-page',0)
  }
},15000)
