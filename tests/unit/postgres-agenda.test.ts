import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {afterAll,beforeAll,expect,it} from 'vitest'
import {agendaRepository} from '../../apps/api/src/agenda/repository'
import {postgresAgenda} from '../../apps/api/src/agenda/postgres-agenda'
import {googleRepository} from '../../apps/api/src/google/repository'
import {postgresGoogle} from '../../apps/api/src/google/postgres-oauth'
import {agendaSyncAccess,agendaSyncJobs} from '../../apps/api/src/sync/repository'
import {postgresAgendaSyncAccess,postgresAgendaSyncJobs} from '../../apps/api/src/sync/postgres-outbox'
import {googleImportRepository} from '../../apps/api/src/google/import-repository'
import type {StagedChange} from '../../apps/api/src/google/import-repository'
import {postgresGoogleImport} from '../../apps/api/src/google/postgres-import'
import {startAccessHarness} from '../support/access'

const subjects = ['owner','assistant','outsider','expired'] as const
type Subject = typeof subjects[number]
const expiry = Math.floor(Date.now()/1000)+1800
const identity = (subject:Subject) => ({subject,email:subject+'@example.invalid',expiresAt:expiry})
const token = (subject:Subject) => String(subjects.indexOf(subject)+1).repeat(64)
let pg:PGlite
let local:Awaited<ReturnType<typeof startAccessHarness>>

beforeAll(async()=>{
  pg = new PGlite()
  local = await startAccessHarness(undefined,8)
  await local.database.prepare(await readFile(new URL('../../database/migrations/0045_agenda_catalog_location.sql',import.meta.url),'utf8')).run()
  for (const name of ['0001_iam_foundation','0003_iam_lifecycle','0005_agenda','0006_google_oauth','0007_agenda_google_outbox','0008_google_reconciliation','0009_staging_iam_agenda_role','0037_agenda_catalog_location']) {
    await pg.exec(await readFile(new URL('../../database/postgres/'+name+'.sql',import.meta.url),'utf8'))
  }
  await pg.exec('SET search_path TO ayn_office, pg_catalog')
  const fixtures = [
    "INSERT INTO workspaces VALUES ('office','Kantor'),('other','Lain')",
    ...subjects.map(subject=>`INSERT INTO identities VALUES ('${subject}','${identity(subject).email}',1)`),
    `INSERT INTO mandates(id,subject,workspace_id,role,starts_at,expires_at) VALUES
      ('owner-mandate','owner','office','owner',1,${expiry+10}),
      ('other-mandate','outsider','other','owner',1,${expiry+10}),
      ('expired-mandate','expired','office','owner',1,2)`,
    `INSERT INTO mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at) VALUES
      ('pa-mandate','assistant','office','assistant','owner-mandate',1,${expiry})`,
    ...subjects.map(subject=>`INSERT INTO sessions(id_hash,subject,started_at,expires_at)
      VALUES ('${token(subject)}','${subject}',1,${expiry})`),
  ]
  for (const sql of fixtures) {
    await pg.exec(sql)
    await local.database.prepare(sql).run()
  }
},25000)

afterAll(async()=>{await Promise.all([pg?.close(),local?.runtime.dispose()])})

it('agrees with D1 on agenda privacy, briefing, cursor and mutations',async()=>{
  const iso = (offset:number) => new Date(expiry*1000+offset*60000).toISOString()
  const range = {from:iso(0),to:iso(240)}
  const slot = {id:'agenda-z',visibility:'office' as const,title:'Rapat',location:'Ruang',notes:'Sintetis',startsAt:iso(10),endsAt:iso(20)}
  const privateSlot = {...slot,id:'private',visibility:'principal' as const}
  const readbacks = []
  for (const repository of [
    (s:Subject) => agendaRepository(local.database,identity(s),token(s),'office'),
    (s:Subject) => postgresAgenda(pg,identity(s),token(s),'office'),
  ]) {
    const owner = repository('owner')
    const assistant = repository('assistant')
    expect(await assistant.create(privateSlot)).toEqual({status:'hidden'})
    expect(await owner.create(privateSlot)).toMatchObject({status:'created',version:1})
    expect(await assistant.get(privateSlot.id)).toBeNull()
    expect(await assistant.update(privateSlot.id,{version:1})).toEqual({status:'hidden'})
    expect(await assistant.create(slot)).toMatchObject({status:'created',version:1})
    expect(await assistant.create(slot)).toMatchObject({status:'replayed',version:1})
    expect(await assistant.create({...slot,title:'Berbeda'})).toEqual({status:'conflict'})
    expect(await assistant.get(slot.id)).toMatchObject({hasConflict:false})
    expect(await owner.get(slot.id)).toMatchObject({hasConflict:true})
    expect(await assistant.briefing(range)).toMatchObject({scheduled:1,conflicts:0})
    expect(await owner.briefing(range)).toMatchObject({scheduled:2,conflicts:2})
    expect(await repository('outsider').list(range)).toBeNull()
    expect(await repository('expired').briefing(range)).toBeNull()

    const change = {...slot,startsAt:iso(40),endsAt:iso(50),version:1}
    expect(await owner.update(slot.id,change)).toMatchObject({status:'updated',version:2})
    expect(await assistant.update(slot.id,change)).toEqual({status:'conflict'})
    expect(await assistant.update(slot.id,{version:2})).toMatchObject({status:'updated',version:3})
    expect(await owner.update(slot.id,{version:2})).toMatchObject({status:'updated',version:3})

    for (let n=0;n<31;n++) {
      expect(await assistant.create({...slot,id:'entry-'+String(n).padStart(2,'0')})).toMatchObject({status:'created'})
    }
    const page = await assistant.list(range)
    expect(page?.entries).toHaveLength(30)
    expect(page?.next).toEqual({start:slot.startsAt,id:'entry-29'})
    const second = await assistant.list({...range,afterStart:page?.next?.start,afterId:page?.next?.id})
    expect(second?.entries.map(row=>row.id)).toEqual(['entry-30',slot.id])
    readbacks.push([page,second,await owner.briefing(range)])
  }
  expect(readbacks[0]).toEqual(readbacks[1])
  const audit = "SELECT version, action, actor_subject FROM agenda_audit WHERE agenda_id='agenda-z' ORDER BY version"
  expect((await pg.query(audit)).rows).toEqual((await local.database.prepare(audit).all()).results)

  await pg.exec("ALTER TABLE agenda_audit ADD CONSTRAINT force_audit_fail CHECK (action <> 'cancelled') NOT VALID")
  const repo = postgresAgenda(pg,identity('assistant'),token('assistant'),'office')
  await expect(repo.update('entry-00',{version:1})).rejects.toMatchObject({code:'23514'})
  expect(await repo.get('entry-00')).toMatchObject({status:'scheduled',version:1})
  await pg.exec('ALTER TABLE agenda_audit DROP CONSTRAINT force_audit_fail')
},25000)

it('keeps the WIB day boundary, conflict hint and session revocation consistent in PostgreSQL',async()=>{
  const day = 24*60*60*1000
  const wib = 7*60*60*1000
  const midnight = (Math.floor((expiry*1000+wib)/day)+2)*day-wib
  const iso = (offset:number) => new Date(midnight+offset).toISOString()
  const range = {from:iso(0),to:iso(day)}
  const owner = postgresAgenda(pg,identity('owner'),token('owner'),'office')
  const assistant = postgresAgenda(pg,identity('assistant'),token('assistant'),'office')
  const outsider = postgresAgenda(pg,identity('outsider'),token('outsider'),'other')
  const slot = (suffix:string,starts:number,ends:number,visibility:'office'|'principal'='office') => ({
    id:'agenda-wib-'+suffix,visibility,title:'Jadwal WIB sintetis',location:'',notes:'',startsAt:iso(starts),endsAt:iso(ends),
  })
  for (const item of [slot('prior',-1000,0),slot('cross',-1,1),slot('adjacent',1,2),slot('next',day,day+1000),
    slot('private',1,2,'principal'),slot('cancelled',0,2)]) {
    expect(await owner.create(item)).toMatchObject({status:'created'})
  }
  expect(await owner.update('agenda-wib-cancelled',{version:1})).toMatchObject({status:'updated'})
  expect(await outsider.create(slot('other-workspace',0,2))).toMatchObject({status:'created'})
  // The crossed entry overlaps an office entry just before midnight; conflict is about the full event.
  // The adjacent entry does not overlap it and its only active overlap is private to the owner.
  const list = await assistant.list(range)
  expect(list?.entries.map(({id,status,hasConflict})=>({id,status,hasConflict}))).toEqual([
    {id:'agenda-wib-cross',status:'scheduled',hasConflict:true},
    {id:'agenda-wib-cancelled',status:'cancelled',hasConflict:false},
    {id:'agenda-wib-adjacent',status:'scheduled',hasConflict:false},
  ])
  expect(await assistant.briefing(range)).toMatchObject({scheduled:2,cancelled:1,conflicts:1})
  expect(await owner.briefing(range)).toMatchObject({scheduled:3,cancelled:1,conflicts:3})
  expect(await owner.get('agenda-wib-cross')).toMatchObject({hasConflict:true})
  expect(await owner.get('agenda-wib-adjacent')).toMatchObject({hasConflict:true})

  const temporarySession = 'a'.repeat(64)
  await pg.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES ($1,$2,1,$3)',
    [temporarySession,'assistant',expiry])
  const revoked = postgresAgenda(pg,identity('assistant'),temporarySession,'office')
  expect(await revoked.get('agenda-wib-adjacent')).not.toBeNull()
  await pg.query('UPDATE ayn_office.sessions SET revoked_at=ayn_office.epoch_seconds() WHERE id_hash=$1',[temporarySession])
  expect(await revoked.list(range)).toBeNull()
  expect(await revoked.briefing(range)).toBeNull()
  expect(await revoked.update('agenda-wib-adjacent',{version:1})).toEqual({status:'hidden'})
  expect(await owner.get('agenda-wib-adjacent')).toMatchObject({status:'scheduled',version:1})
},25000)

it('matches D1 OAuth state and guarded revocation using synthetic sealed values',async()=>{
  for (const repository of [
    (s:Subject) => googleRepository(local.database,identity(s),token(s)),
    (s:Subject) => postgresGoogle(pg,identity(s),token(s)),
  ]) {
    const owner = repository('owner')
    const outsider = repository('outsider')
    const state = 'a'.repeat(64)
    const callback = 'https://example.invalid/google/callback'
    expect(await owner.status('office')).toMatchObject({workspace_id:null})
    expect(await outsider.begin('office',state,'synthetic-verifier',callback)).toBeNull()
    expect(await owner.begin('office',state,'synthetic-verifier',callback)).toMatchObject({state_hash:state})
    expect(await owner.claim(state,'https://example.invalid/other')).toBeNull()
    expect(await outsider.claim(state,callback)).toBeNull()
    expect(await owner.claim(state,callback)).toEqual({workspace_id:'office',verifier_sealed:'synthetic-verifier'})
    expect(await owner.claim(state,callback)).toBeNull()
    expect(await owner.begin('office','b'.repeat(64),'replacement',callback)).toBeNull()
    expect(await owner.save('other',state,'google-owner','google@example.invalid','synthetic-refresh')).toBeNull()
    expect(await owner.save('office',state,'google-owner','google@example.invalid','synthetic-refresh')).toEqual({workspace_id:'office'})
    await owner.discardState(state)
    expect(await owner.grant('office')).toEqual({
      refresh_sealed:'synthetic-refresh', calendar_id:null, google_subject:'google-owner',
      google_email:'google@example.invalid', sync_generation:expect.stringMatching(/^[a-f0-9]{32}$/),
    })
    expect(await outsider.grant('office')).toBeNull()
    const calendar = {id:'calendar',name:'Kalender Sintetis',timeZone:'Asia/Jakarta',primary:false}
    expect(await owner.select('office','bad-sealed',calendar)).toBeNull()
    expect(await owner.select('office','synthetic-refresh',calendar)).toEqual({calendar_id:calendar.id})
    expect(await owner.status('office')).toMatchObject({calendar_timezone:calendar.timeZone,revoking:0})
    const claim = await owner.claimRevocation('office')
    expect(claim).toMatchObject({refresh_sealed:'synthetic-refresh',revocation_claimed_at:expect.any(Number)})
    if (!claim) throw new Error('Missing revocation claim')
    expect(await owner.claimRevocation('office')).toBeNull()
    expect(await owner.grant('office')).toBeNull()
    await owner.finishRevocation('office',claim.refresh_sealed,claim.revocation_claimed_at-1)
    expect(await owner.status('office')).toMatchObject({revoking:1})
    await owner.retryRevocation('office',claim.refresh_sealed,claim.revocation_claimed_at)
    const retry = await owner.claimRevocation('office')
    if (!retry) throw new Error('Missing revocation retry')
    await owner.finishRevocation('office',retry.refresh_sealed,retry.revocation_claimed_at)
    expect(await owner.status('office')).toMatchObject({workspace_id:null})
  }
  const audit = 'SELECT subject, action FROM google_calendar_audit ORDER BY id'
  expect((await pg.query(audit)).rows).toEqual((await local.database.prepare(audit).all()).results)
},25000)

it('matches D1 outbox states, lease ownership, retries and private agenda protection',async()=>{
  const now = Date.now()+3600000
  const input = {id:'sync-shared',visibility:'office' as const,title:'Google demo',location:'',notes:'',
    startsAt:new Date(now).toISOString(),endsAt:new Date(now+60000).toISOString()}
  const slot = {workspace:'office',agenda:input.id,subject:'owner'}
  const connection = `INSERT INTO google_calendar_connections(subject,workspace_id,google_subject,google_email,
    refresh_sealed,calendar_id,calendar_name,created_at)
    VALUES ('owner','office','sync-google','sync-google@example.invalid','sealed-sync','calendar','Kalender',1)`
  await pg.exec(connection)
  await local.database.prepare(connection).run()
  for (const [agenda, access, jobs] of [
    [agendaRepository(local.database,identity('owner'),token('owner'),'office'),
      (s:Subject)=>agendaSyncAccess(local.database,identity(s),token(s),'office'),agendaSyncJobs(local.database)],
    [postgresAgenda(pg,identity('owner'),token('owner'),'office'),
      (s:Subject)=>postgresAgendaSyncAccess(pg,identity(s),token(s),'office'),postgresAgendaSyncJobs(pg)],
  ] as const) {
    const owner = access('owner')
    const remote = 'remote-synthetic'
    expect(await agenda.create(input)).toMatchObject({status:'created'})
    expect(await agenda.create({...input,id:'sync-private',visibility:'principal'})).toMatchObject({status:'created'})
    expect(await owner.connect('sync-private',true,'private-id')).toBeNull()
    expect(await owner.status('sync-private')).toBeUndefined()
    expect(await access('outsider').status(input.id)).toBeUndefined()
    expect(await owner.status(input.id)).toBeNull()
    expect(await owner.connect(input.id,true,remote)).toEqual({remote_id:remote})
    expect(await owner.connect(input.id,true,remote)).toBeNull()
    expect(await access('assistant').status(input.id)).toMatchObject({state:'queued',canManage:false})
    expect(await jobs.claim('wrong',{...slot,workspace:'other'})).toBeNull()

    expect(await jobs.claim('first',slot)).toEqual({remote_id:remote})
    expect(await jobs.claim('second',slot)).toBeNull()
    expect(await jobs.load(remote,'second')).toBeNull()
    const job = await jobs.load(remote,'first')
    expect(job).toMatchObject({version:1,request_meet:1,applied_version:0})
    if (!job) throw new Error('Missing sync lease')
    await jobs.finish(job,'second',{meet:'failed',url:null})
    expect(await jobs.load(remote,'first')).toMatchObject({version:1})
    await jobs.release(remote,'first',{error:'temporary',blockedVersion:null})
    expect(await jobs.claim('early',slot)).toBeNull()
    expect(await owner.status(input.id)).toMatchObject({state:'retry'})
    expect(await access('assistant').retry(input.id)).toBeNull()
    expect(await owner.retry(input.id)).toEqual({remote_id:remote})
    expect(await jobs.claim('retry')).toEqual({remote_id:remote})
    await jobs.finish(job,'retry',{meet:'ready',url:'https://meet.google.com/abc-defg-hij',clearAccepted:true})
    expect(await owner.status(input.id)).toMatchObject({state:'synced',meet:'ready',canManage:true})

    expect(await agenda.update(input.id,{...input,notes:'Local only',version:1})).toMatchObject({status:'updated'})
    expect(await jobs.claim('local-only',slot)).toBeNull()
    expect(await agenda.update(input.id,{version:2})).toMatchObject({status:'updated'})
    expect(await owner.status(input.id)).toMatchObject({state:'queued',meet:'none',meetUrl:null})
    expect(await jobs.claim('cancel',slot)).toEqual({remote_id:remote})
    const cancelled = await jobs.load(remote,'cancel')
    if (!cancelled) throw new Error('Missing cancellation lease')
    expect(cancelled).toMatchObject({version:3,status:'cancelled',applied_version:2})
    await jobs.finish(cancelled,'cancel',{meet:'none',url:null})
    expect(await owner.status(input.id)).toMatchObject({state:'cancelled',meet:'none'})
    await jobs.cooldown(cancelled,90)
  }
},25000)

it('matches D1 for incremental Google import, cursor reset and reconciliation',async()=>{
  const actor = identity('assistant')
  const hash = token('assistant')
  const start = Date.now()+3600000
  const connection = `INSERT INTO google_calendar_connections(subject,workspace_id,google_subject,google_email,
    refresh_sealed,calendar_id,calendar_name,created_at)
    VALUES ('assistant','office','import-google','import-google@example.invalid','sealed-import','calendar','Kalender',1)`
  await pg.exec(connection)
  await local.database.prepare(connection).run()
  const change = (id:string,revision:string,link:string|null=null):Extract<StagedChange,{change:'update'}>=>({
    id,revision,etag:revision,change:'update',title:'Synthetic '+revision,start,end:start+60000,
    fingerprint:'fingerprint-'+revision,link,echo:false,
  })
  const outcomes = []
  for (const [repo,agenda,sync,outsider,wrongPin,exactPin,execute] of [
    [googleImportRepository(local.database,actor,hash,'office'),agendaRepository(local.database,actor,hash,'office'),
      agendaSyncAccess(local.database,actor,hash,'office'),googleImportRepository(local.database,actor,hash,'other'),
      googleImportRepository(local.database,actor,hash,'office','other-calendar'),
      googleImportRepository(local.database,actor,hash,'office','calendar'),
      async (statement:string)=>{await local.database.prepare(statement).run()}],
    [postgresGoogleImport(pg,actor,hash,'office'),postgresAgenda(pg,actor,hash,'office'),
      postgresAgendaSyncAccess(pg,actor,hash,'office'),postgresGoogleImport(pg,actor,hash,'other'),
      postgresGoogleImport(pg,actor,hash,'office','other-calendar'),postgresGoogleImport(pg,actor,hash,'office','calendar'),
      async (statement:string)=>{await pg.exec(statement)}],
  ] as const) {
    const due = () => execute("UPDATE google_calendar_pull SET next_at=0 WHERE subject='assistant'")
    expect(await outsider.list({})).toBeNull()
    expect(await repo.list({})).toEqual({entries:[],reviews:[],next:null,moreFromGoogle:false})
    expect(await repo.claim('page-1')).toMatchObject({epoch:1,page_token:null,sync_token:null})
    expect(await repo.claim('stale')).toBeNull()
    expect((await repo.wait())?.seconds).toBeGreaterThan(0)
    expect(await repo.stage('stale',1,[change('omit','v1')],null,'bad')).toBe(false)
    expect(await repo.stage('page-1',1,[change('external','v1')],'page-2',null)).toBe(true)
    expect(await exactPin.list({})).toMatchObject({moreFromGoogle:true,entries:[{id:'external'}]})
    expect(await wrongPin.list({})).toBeNull()
    expect(await wrongPin.importEvent('external','v1','must-not-import')).toBeNull()
    await due()
    expect(await repo.claim('page-2')).toMatchObject({page_token:'page-2'})
    expect(await repo.stage('page-2',1,[],null,'cursor-1')).toBe(true)
    expect(await repo.importEvent('external','stale','import-agenda')).toBeNull()
    expect(await repo.importEvent('external','v1','import-agenda')).toEqual({agendaId:'import-agenda',created:true})
    expect(await repo.importEvent('external','v1','duplicate')).toEqual({agendaId:'import-agenda',created:false})
    expect(await repo.list({})).toMatchObject({entries:[],moreFromGoogle:false})
    expect(await sync.status('import-agenda')).toMatchObject({state:'imported'})

    await due()
    expect(await repo.claim('cursor-expired')).toMatchObject({sync_token:'cursor-1'})
    expect(await repo.reset('wrong')).toBe(false)
    expect(await repo.reset('cursor-expired')).toBe(true)
    await due()
    expect(await repo.claim('replacement')).toMatchObject({epoch:2,sync_token:null})
    const linked = {id:'linked-agenda',visibility:'office' as const,title:'Linked',location:'',notes:'',
      startsAt:new Date(start).toISOString(),endsAt:new Date(start+60000).toISOString()}
    expect(await agenda.create(linked)).toMatchObject({status:'created'})
    expect(await sync.connect(linked.id,false,'linked-remote')).toEqual({remote_id:'linked-remote'})
    expect(await repo.stage('replacement',2,[change('external','v2'),change('linked-remote','edit','linked-remote')],null,'cursor-2')).toBe(true)
    const review = await repo.list({})
    expect(review?.reviews.map(r=>r.agendaId)).toEqual(['import-agenda','linked-agenda'])
    expect(await sync.status('linked-agenda')).toMatchObject({state:'review'})
    expect(await wrongPin.decide({agendaId:'import-agenda',revision:'v2',localVersion:1,choice:'google'})).toBeNull()
    expect(await repo.decide({agendaId:'import-agenda',revision:'v2',localVersion:2,choice:'google'})).toBeNull()
    expect(await repo.decide({agendaId:'import-agenda',revision:'v2',localVersion:1,choice:'google'})).toEqual({agenda_id:'import-agenda'})
    expect(await repo.decide({agendaId:'linked-agenda',revision:'edit',localVersion:1,choice:'local'})).toEqual({agenda_id:'linked-agenda'})
    expect(await agenda.get('import-agenda')).toMatchObject({version:2,title:'Synthetic v2'})
    expect(await agenda.get('linked-agenda')).toMatchObject({version:1,title:'Linked'})
    await due()
    expect(await repo.claim('cancel')).toMatchObject({sync_token:'cursor-2'})
    expect(await repo.stage('cancel',2,[{id:'external',change:'cancel',revision:'cancelled'},
      {id:'linked-remote',change:'hidden'}],null,'cursor-3')).toBe(true)
    expect(await repo.decide({agendaId:'import-agenda',revision:'cancelled',localVersion:2,choice:'google'})).toEqual({agenda_id:'import-agenda'})
    expect(await agenda.get('import-agenda')).toMatchObject({status:'cancelled',version:3})
    expect(await repo.list({})).toMatchObject({reviews:[]})
    outcomes.push([review,await agenda.get('import-agenda'),await sync.status('linked-agenda')])
  }
  expect(outcomes[0]).toEqual(outcomes[1])
},25000)
