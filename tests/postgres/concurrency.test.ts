import {readFile,readdir} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {setTimeout} from 'node:timers/promises'
import {afterAll,beforeAll,expect,it} from 'vitest'
import {postgresAgenda} from '../../apps/api/src/agenda/postgres-agenda'
import {postgresGoogleImport} from '../../apps/api/src/google/postgres-import'
import {createPostgresClient} from '../../apps/api/src/postgres/client'
import {scopePostgres} from '../../apps/api/src/postgres/request-scope'
import {hashToken} from '../../apps/api/src/access/repository'
import {postgresAgendaSyncJobs} from '../../apps/api/src/sync/postgres-outbox'
import {postgresAttachments} from '../../apps/api/src/team/postgres-attachments'
import {postgresTeamCore} from '../../apps/api/src/team/postgres-core'
import {runPostgresTeamReminders} from '../../apps/api/src/team/postgres-reminders'
import {runPostgresPushSimulation} from '../../apps/api/src/push/postgres-service'
import {postgresPushRepository} from '../../apps/api/src/push/postgres-repository'
import {postgresCommerce} from '../../apps/api/src/commerce-demo/postgres-commerce'
import {postgresApprovals} from '../../apps/api/src/approvals/postgres-approvals'
import type {AttachmentBucket} from '../../apps/api/src/env'

const requireApi = createRequire(new URL('../../apps/api/package.json',import.meta.url))
type Sql = Parameters<typeof createPostgresClient>[0]
const {default:postgres} = requireApi('postgres') as {default:(options:object)=>Sql}
const socket = process.env.AYN_TEST_PG_SOCKET
const host = process.env.AYN_TEST_PG_HOST
if (!socket?.startsWith('/') && host!=='127.0.0.1') {
  throw new Error('Set AYN_TEST_PG_SOCKET to a private local socket or AYN_TEST_PG_HOST=127.0.0.1 for an isolated test cluster')
}
const port = Number(process.env.AYN_TEST_PG_PORT??5432)
const location = socket?.startsWith('/') ? {path:socket+'/.s.PGSQL.'+port} : {host:'127.0.0.1'}
const options = {...location,port,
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

function taskFixture(id:string) {
  return left.query(`INSERT INTO ayn_office.team_tasks(id,assignee_mandate_id,created_by_mandate_id,updated_by_mandate_id,
    title,description,due_at,created_at) VALUES ($1,'owner','owner','owner','Fixture','',ayn_office.epoch_seconds()+600,
    ayn_office.epoch_seconds())`,[id])
}

function storageFixture() {
  const objects=new Map<string,ArrayBuffer>()
  const bucket:AttachmentBucket={
    async put(key,bytes) { objects.set(key,bytes) },
    async get(key) {
      const bytes=objects.get(key)
      return bytes?{size:bytes.byteLength,arrayBuffer:async()=>bytes}:null
    },
    async delete(key) { objects.delete(key) },
  }
  return {objects,bucket}
}

const attachmentActor=[session,identity.subject,identity.email,'owner'] as const
const fixtureBytes=new TextEncoder().encode('fixture').buffer as ArrayBuffer
const fileInput=(id:string)=>({id,name:'fixture.txt',contentType:'text/plain' as const,assignmentGeneration:1})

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

it('enforces SQL RLS for a selected mandate and clears the pooled scope on commit and rollback',async()=>{
  const token='d'.repeat(64)
  await left.query(`INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES($1,$2,1,ayn_office.epoch_seconds()+1800)`,
    [await hashToken(token),identity.subject])
  await left.query(`INSERT INTO ayn_office.workspaces VALUES ('rls-other','Synthetic other workspace')`)
  await left.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,starts_at,expires_at) VALUES
    ('rls-other-owner','owner','rls-other','owner',1,ayn_office.epoch_seconds()+1800)`)
  await taskFixture('rls-office-task')
  await left.query(`INSERT INTO ayn_office.team_tasks(id,assignee_mandate_id,created_by_mandate_id,updated_by_mandate_id,
    title,description,due_at,created_at) VALUES ('rls-other-task','rls-other-owner','rls-other-owner','rls-other-owner',
    'Other fixture','',ayn_office.epoch_seconds()+300,ayn_office.epoch_seconds())`)
  await left.query(`INSERT INTO ayn_office.pora_programs(workspace_id,id,name,description,created_by_mandate_id,updated_by_mandate_id,created_at,updated_at)
    VALUES ('office','rls-shared-program','Office','Fixture','owner','owner',1,1),
    ('rls-other','rls-shared-program','Other','Fixture','rls-other-owner','rls-other-owner',1,1)`)
  await left.query('SET ROLE ayn_staging_iam_agenda')
  try {
    const office=scopePostgres(left,'owner',token,'owner')
    const other=scopePostgres(left,'owner',token,'rls-other-owner')
    const rogue=scopePostgres(left,'owner',await hashToken(token),'rls-other-owner')
    const list='SELECT id FROM ayn_office.team_tasks WHERE id LIKE \'rls-%\' ORDER BY id'
    expect((await left.query(list)).rows).toEqual([])
    expect((await office.query(list)).rows).toEqual([{id:'rls-office-task'}])
    expect((await other.query(list)).rows).toEqual([{id:'rls-other-task'}])
    expect((await rogue.query(list)).rows).toEqual([])
    expect((await office.query(`SELECT name FROM ayn_office.pora_programs WHERE id='rls-shared-program'`)).rows).toEqual([{name:'Office'}])
    expect((await office.query(`UPDATE ayn_office.team_tasks SET status='in_progress',updated_by_mandate_id='owner'
      WHERE id='rls-other-task' RETURNING id`)).rows).toEqual([])
    await expect(office.query(`INSERT INTO ayn_office.pora_programs(workspace_id,id,name,description,created_by_mandate_id,updated_by_mandate_id,created_at,updated_at)
      VALUES ('rls-other','rls-forbidden','Other','Fixture','owner','owner',1,1)`)).rejects.toMatchObject({code:'42501'})
    await expect(office.query(`INSERT INTO ayn_office.team_task_audit(task_id,version,actor_mandate_id,status,occurred_at)
      VALUES ('rls-office-task',99,'owner','completed',1)`)).rejects.toMatchObject({code:'42501'})
    await expect(office.transaction(async tx=>{
      expect((await tx.query(list)).rows).toEqual([{id:'rls-office-task'}])
      throw new Error('Fixture rollback')
    })).rejects.toThrow('Fixture rollback')
    expect((await left.query(list)).rows).toEqual([])
  } finally {
    await left.query('RESET ROLE')
  }
  expect((await left.query(`SELECT status FROM ayn_office.team_tasks WHERE id='rls-other-task'`)).rows).toEqual([{status:'assigned'}])
},15000)

it('serializes checklist changes with the task version and writes one audit for competing edits',async()=>{
  await left.query(`INSERT INTO ayn_office.identities VALUES ('team-assistant','team-assistant@example.invalid',1)`)
  await left.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at)
    VALUES ('team-assistant','team-assistant','office','assistant','owner',1,ayn_office.epoch_seconds()+1800)`)
  const teams=[left,right].map(client=>postgresTeamCore(client,identity,session,'owner'))
  const task={id:'checklist-race',assigneeMandateId:'team-assistant',title:'Synthetic task',description:'',
    dueAt:new Date(Date.now()+600000).toISOString()}
  expect(await teams[0]!.create(task)).toBe('created')
  const outcomes=await Promise.all(teams.map((repository,index)=>repository.addChecklistItem(task.id,{
    id:'line-'+index,label:'Synthetic checklist item',version:1,
  })))
  expect(outcomes.sort()).toEqual(['conflict','created'])
  expect((await left.query('SELECT version,state FROM ayn_office.team_checklist_audit WHERE task_id=$1',[task.id])).rows)
    .toEqual([{version:2,state:'open'}])
},15000)

it('records one administrative decision across simultaneous reviewers of the same version',async()=>{
  const expires=Math.floor(Date.now()/1000)+900
  const requester={subject:'team-assistant',email:'team-assistant@example.invalid',expiresAt:expires}
  const requesterHash='e'.repeat(64)
  await left.query(`INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES($1,$2,1,$3)`,
    [requesterHash,requester.subject,expires])
  const input={id:crypto.randomUUID(),title:'Synthetic approval',description:'Competing decisions'}
  expect(await postgresApprovals(left,requester,requesterHash,'team-assistant').create(input)).toBe('created')
  const reviewers=[left,right].map(client=>postgresApprovals(client,identity,session,'owner'))
  const outcomes=await Promise.all([reviewers[0]!.decide(input.id,{version:1,action:'approve',note:''}),
    reviewers[1]!.decide(input.id,{version:1,action:'reject',note:'Synthetic rejection'})])
  expect(outcomes.sort()).toEqual(['conflict','updated'])
  expect((await left.query(`SELECT count(*)::int AS count FROM ayn_office.approval_audit WHERE request_id=$1`,[input.id])).rows)
    .toEqual([{count:2}])
},15000)

it('serializes the attachment quota across two connections and removes the losing object',async()=>{
  const id='quota-fixture'
  await taskFixture(id)
  const {objects,bucket}=storageFixture()
  const first=postgresAttachments(left,attachmentActor,bucket)
  const second=postgresAttachments(right,attachmentActor,bucket)
  for (let index=0;index<9;index+=1) {
    expect(await first.addAttachment(id,fileInput('file-'+index),fixtureBytes)).toBe('created')
  }
  const results=await Promise.all([first.addAttachment(id,fileInput('left'),fixtureBytes),
    second.addAttachment(id,fileInput('right'),fixtureBytes)])
  expect(results.sort()).toEqual(['conflict','created'])
  expect(objects.size).toBe(10)
  expect(await first.attachments(id)).toMatchObject({canUpload:false,entries:expect.arrayContaining([expect.objectContaining({name:'fixture.txt'})])})
  expect((await left.query('SELECT count(*)::int AS uploads FROM ayn_office.team_task_attachment_audit WHERE task_id=$1',[id])).rows)
    .toEqual([{uploads:10}])
},15000)

it('deduplicates simultaneous reminder runs and removes stale reminder visibility',async()=>{
  await taskFixture('notice-race')
  await Promise.all([runPostgresTeamReminders(left),runPostgresTeamReminders(right)])
  expect((await left.query(`SELECT kind FROM ayn_office.team_task_notifications
    WHERE task_id='notice-race' AND version=0`)).rows).toEqual([{kind:'task_due_soon'}])
  await left.query(`UPDATE ayn_office.team_tasks SET created_at=ayn_office.epoch_seconds()-600,
    due_at=ayn_office.epoch_seconds()-1 WHERE id='notice-race'`)
  await runPostgresTeamReminders(left)
  expect((await left.query(`SELECT kind FROM ayn_office.visible_team_task_notifications
    WHERE task_title='Fixture' AND kind='task_overdue'`)).rows).toEqual([{kind:'task_overdue'}])
  await left.query(`UPDATE ayn_office.team_tasks SET status='completed',version=2 WHERE id='notice-race'`)
  expect((await left.query(`SELECT 1 FROM ayn_office.visible_team_task_notifications WHERE kind='task_overdue'`)).rows).toEqual([])
},15000)

it('does not disclose bytes or record a download after a competing reassignment',async()=>{
  const task='stale-generation-fixture',id='stale-generation-file'
  await taskFixture(task)
  const {bucket}=storageFixture()
  const writer=postgresAttachments(left,attachmentActor,bucket)
  expect(await writer.addAttachment(task,fileInput(id),fixtureBytes)).toBe('created')
  const reader=postgresAttachments(left,attachmentActor,{...bucket,async get(key){
    await right.query('UPDATE ayn_office.team_tasks SET assignment_generation=2 WHERE id=$1',[task])
    return bucket.get(key)
  }})
  expect(await reader.downloadAttachment(task,id,1)).toEqual({status:'conflict'})
  expect((await left.query('SELECT action FROM ayn_office.team_task_attachment_audit WHERE task_id=$1',[task])).rows)
    .toEqual([{action:'uploaded'}])
},15000)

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


it('debits a synthetic gift only once across two concurrent PostgreSQL connections',async()=>{
  const token='c'.repeat(64)
  await left.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES($1,$2,1,ayn_office.epoch_seconds()+1800)',
    [await hashToken(token),identity.subject])
  const card={id:crypto.randomUUID(),credits:50 as const}
  const first={id:crypto.randomUUID(),giftId:card.id,items:[{sku:'workshop' as const,quantity:1}]}
  const second={...first,id:crypto.randomUUID()}
  await Promise.all([left.query('SET ROLE ayn_staging_iam_agenda'),right.query('SET ROLE ayn_staging_iam_agenda')])
  try {
    const repoLeft=postgresCommerce(scopePostgres(left,identity.subject,token,'owner'))
    const repoRight=postgresCommerce(scopePostgres(right,identity.subject,token,'owner'))
    expect(await repoLeft.issue(card)).toBe('created')
    let competing:Promise<{result:Awaited<ReturnType<typeof repoRight.checkout>>}|{error:unknown}>|undefined
    await left.transaction(async tx=>{
      await tx.query("SELECT set_config('ayn.subject',$1,true),set_config('ayn.session_token',$2,true),set_config('ayn.mandate','owner',true)",
        [identity.subject,token])
      const one=await tx.query(`INSERT INTO ayn_office.commerce_demo_orders(workspace_id,id,gift_id,items_json,total,actor_mandate_id)
        VALUES ('office',$1,$2,'[{"sku":"workshop","quantity":1,"unitCredits":40}]',40,'owner') RETURNING id`,[first.id,card.id])
      expect(one.rows).toEqual([{id:first.id}])
      competing=repoRight.checkout(second).then(result=>({result}),error=>({error}))
      let blocked=false
      for (let attempt=0;attempt<100&&!blocked;attempt++) {
        blocked=(await tx.query<{blocked:boolean}>('SELECT $1::int=ANY(pg_blocking_pids($2::int)) blocked',[leftPid,rightPid])).rows[0]?.blocked??false
        if (!blocked) await setTimeout(10)
      }
      expect(blocked).toBe(true)
    })
    expect(await competing).toEqual({result:{state:'conflict'}})
    expect(await repoRight.checkout(first)).toMatchObject({state:'replayed'})
    expect(await repoLeft.dashboard()).toMatchObject({cards:[{id:card.id,balance:10}],orders:[{id:first.id,total:40}]})
    const rollbackCard={id:crypto.randomUUID(),credits:50 as const}
    const rolledBackOrder=crypto.randomUUID()
    expect(await repoLeft.issue(rollbackCard)).toBe('created')
    await expect(left.transaction(async tx=>{
      await tx.query("SELECT set_config('ayn.subject',$1,true),set_config('ayn.session_token',$2,true),set_config('ayn.mandate','owner',true)",
        [identity.subject,token])
      await tx.query(`INSERT INTO ayn_office.commerce_demo_orders(workspace_id,id,gift_id,items_json,total,actor_mandate_id)
        VALUES ('office',$1,$2,'[{"sku":"workshop","quantity":1,"unitCredits":40}]',40,'owner')`,[rolledBackOrder,rollbackCard.id])
      throw new Error('synthetic rollback')
    })).rejects.toThrow('synthetic rollback')
    expect(await repoRight.dashboard()).toMatchObject({
      cards:expect.arrayContaining([{id:rollbackCard.id,initial:50,balance:50}]),
      orders:[{id:first.id,total:40}],
    })

    await expect(scopePostgres(left,identity.subject,token,'owner').query(
      'UPDATE ayn_office.commerce_demo_gifts SET remaining=credits WHERE id=$1',[card.id])).rejects.toMatchObject({code:'42501'})
  } finally {
    await Promise.all([left.query('RESET ROLE'),right.query('RESET ROLE')])
  }
},15000)


it('leases Push once across separate runners and denies Push reads after session revocation',async()=>{
  const token='f'.repeat(64), id=crypto.randomUUID()
  const hash=await hashToken(token)
  await left.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES($1,$2,1,ayn_office.epoch_seconds()+1800)',
    [hash,identity.subject])
  const api=()=>postgresPushRepository(scopePostgres(left,identity.subject,token))
  const env={APP_MODE:'development',ENABLE_DEMO:'true',ENABLE_PUSH_SIMULATION:'true'}
  await left.query('SET ROLE ayn_staging_iam_agenda')
  try {
    expect(await api().enable(id)).toBe('created')
    expect(await api().enable(id)).toBe('existing')
    expect(await api().preferences({access:true,tasks:false,approvals:false,agenda:false,briefing:false,briefingAt:480,
      quietStart:null,quietEnd:null,offsetMinutes:0})).toBe(true)
    const subscription={deviceId:id,endpoint:'https://web.push.apple.com/fixture',expirationTime:null,
      keys:{p256dh:'A'.repeat(87),auth:'B'.repeat(22)}}
    expect(await api().browserSubscribe(subscription)).toBe(true)
    expect(await api().browserSubscribe(subscription)).toBe(true)
    expect(await api().browserLinked(id)).toBe(true)
    await expect(left.query('SELECT auth_key FROM ayn_office.push_browser_subscriptions')).rejects.toMatchObject({code:'42501'})
    expect(await api().browserDisable(id)).toBe(true)
    await expect(left.query('SELECT tag FROM ayn_office.push_demo_deliveries')).rejects.toMatchObject({code:'42501'})
  } finally {await left.query('RESET ROLE')}
  await left.query(`INSERT INTO ayn_office.access_audit(action,actor_subject,target_id,occurred_at)
    VALUES ('mandate.renewed','owner','owner',ayn_office.epoch_seconds())`)
  const delivered:{deviceId:string;tag:string}[]=[]
  const transport=async (deviceId:string,body:{id:string})=>{delivered.push({deviceId,tag:body.id});return 202}
  await Promise.all([left.query('SET ROLE ayn_staging_push_runner'),right.query('SET ROLE ayn_staging_push_runner')])
  try {
    await expect(left.query('SELECT id_hash FROM ayn_office.sessions')).rejects.toMatchObject({code:'42501'})
    await Promise.all([runPostgresPushSimulation(left,env,transport),runPostgresPushSimulation(right,env,transport)])
    expect(delivered).toHaveLength(1)
    expect(delivered[0]).toEqual({deviceId:id,tag:expect.stringMatching(/^[a-f0-9]{32}$/)})
    expect((await right.query("SELECT state,receiver,attempts FROM ayn_office.push_demo_deliveries WHERE device_id=$1",[id])).rows)
      .toEqual([{state:'accepted',receiver:'fixture',attempts:1}])
  } finally {await Promise.all([left.query('RESET ROLE'),right.query('RESET ROLE')])}
  await left.query('SET ROLE ayn_staging_iam_agenda')
  try {
    expect(await api().resolveClick(delivered[0]!.tag)).toEqual({section:'inbox'})
    expect(await postgresPushRepository(scopePostgres(left,identity.subject,await hashToken(token)))
      .resolveClick(delivered[0]!.tag)).toBeNull()
  } finally {await left.query('RESET ROLE')}
  const minute=Math.floor(Date.now()/60000)%1440
  await left.query('SET ROLE ayn_staging_iam_agenda')
  try {
    expect(await api().preferences({access:true,tasks:false,approvals:false,agenda:false,briefing:false,briefingAt:480,
      quietStart:(minute+1410)%1440,quietEnd:(minute+30)%1440,offsetMinutes:0})).toBe(true)
  } finally {await left.query('RESET ROLE')}
  await left.query(`INSERT INTO ayn_office.access_audit(action,actor_subject,target_id,occurred_at)
    VALUES ('mandate.renewed','owner','owner',ayn_office.epoch_seconds())`)
  await left.query('SET ROLE ayn_staging_push_runner')
  try {
    await runPostgresPushSimulation(left,env,transport)
    expect((await left.query("SELECT attempts FROM ayn_office.push_demo_deliveries WHERE device_id=$1 AND state='pending'",[id])).rows)
      .toEqual([{attempts:0}])
  } finally {await left.query('RESET ROLE')}
  await left.query('UPDATE ayn_office.sessions SET revoked_at=ayn_office.epoch_seconds() WHERE id_hash=$1',[hash])
  await left.query('SET ROLE ayn_staging_iam_agenda')
  try {expect(await api().resolveClick(delivered[0]!.tag)).toBeNull()} finally {await left.query('RESET ROLE')}
  await left.query('SET ROLE ayn_staging_push_runner')
  try {
    await runPostgresPushSimulation(left,env,transport)
    expect((await left.query('SELECT id FROM ayn_office.push_demo_devices WHERE id=$1',[id])).rows).toEqual([])
  } finally {await left.query('RESET ROLE')}
  expect(delivered).toHaveLength(1)
},15000)
