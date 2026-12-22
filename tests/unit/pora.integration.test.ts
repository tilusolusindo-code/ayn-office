import { inflateSync } from 'node:zlib'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { readFile } from 'node:fs/promises'
import { ACCEPT_INVITATION_PATH, SESSION_PATH, committeeDivisionsPage, committeeHistoryPage, committeeMembersPage, delegatedInvitationIssued, poraPath, poraProgramsPage, poraEventsPage, delegationPath, delegationScopes } from '../../packages/contracts/src/index'
import type { AccessRole } from '../../packages/contracts/src/index'
import { startAccessHarness, testEmail } from '../support/access'

const origin = 'https://ayn-office.example.invalid'
type Actor = { id: string; jwt: string; cookie: string }
let harness: Awaited<ReturnType<typeof startAccessHarness>>
let db: typeof harness.database

async function request(path: string, actor?: Actor, method = 'GET', body?: object, requestOrigin = origin) {
  const headers = new Headers({ Origin: requestOrigin })
  if (actor) {
    headers.set('Cf-Access-Jwt-Assertion', actor.jwt)
    headers.set('Cookie', actor.cookie)
  }
  if (body && !(body instanceof FormData)) headers.set('Content-Type', 'application/json')
  return harness.app.request(origin + path, { method, headers, body:body instanceof FormData?body:body?JSON.stringify(body):undefined }, harness.bindings)
}

async function grant(subject: string, role: AccessRole, params: {
  parent?: string; workspace?: string; event?: string; division?: string; duration?: number
} = {}): Promise<Actor> {
  const id = crypto.randomUUID()
  await db.batch([
    db.prepare('INSERT INTO identities(subject,email,created_at) VALUES (?,?,unixepoch()) ON CONFLICT(subject) DO NOTHING').bind(subject,testEmail(subject)),
    db.prepare(`
      INSERT INTO mandates(id,subject,workspace_id,event_id,division_id,role,parent_id,starts_at,expires_at)
      VALUES (?,?,?,?,?,?,?,unixepoch(),unixepoch()+?)
    `).bind(id,subject,params.workspace ?? 'office',params.event ?? null,params.division ?? null,role,params.parent ?? null,params.duration ?? 3600),
  ])
  const jwt = await harness.assertion(subject)
  const session = await request(SESSION_PATH, { id, jwt, cookie: '' }, 'POST')
  expect(session.status, await session.clone().text()).toBe(204)
  return { id, jwt, cookie: session.headers.get('set-cookie')!.split(';')[0]! }
}

const programs = (actor:Actor) => poraPath(actor.id) + '/programs'
const events = (actor:Actor) => poraPath(actor.id) + '/events'
const committee = (actor: Actor, id: string) => events(actor) + '/' + id + '/committee'
const programInput = (name = 'Program olahraga sintetis') => ({id:crypto.randomUUID(),name,description:'Rincian program internal sintetis'})
const eventInput = (programId:string,name = 'Event simulasi') => ({id:crypto.randomUUID(),programId,name,description:'Rincian bersama',
  venue:'Lokasi sintetis', startsAt:'2027-02-01T01:00:00.123Z', endsAt:'2027-02-01T03:00:00.456Z'})
const programChange = (input:ReturnType<typeof programInput>,version:number,status:string) =>
  ({name:input.name,description:input.description,version,status})
const eventChange = (input:ReturnType<typeof eventInput>,version:number,status:string) =>
  ({name:input.name,description:input.description,venue:input.venue,startsAt:input.startsAt,endsAt:input.endsAt,version,status})
async function programPage(actor:Actor,after?:string) {
  const response = await request(programs(actor)+(after?'?after='+after:''),actor)
  expect(response.status,await response.clone().text()).toBe(200)
  return poraProgramsPage.parse(await response.json())
}
async function eventPage(actor:Actor,programId?:string) {
  const response = await request(events(actor)+(programId?'?programId='+programId:''),actor)
  expect(response.status,await response.clone().text()).toBe(200)
  return poraEventsPage.parse(await response.json())
}
beforeAll(async () => {
  harness = await startAccessHarness()
  db = harness.database
  await db.batch([
    db.prepare("INSERT INTO workspaces VALUES ('office','Kantor sintetis'),('other','Kantor lain'),('pages','Kantor paging')"),
    db.prepare("INSERT INTO access_events VALUES ('office','legacy','Scope lama')"),
  ])
},15000)
afterAll(async () => { await harness?.runtime.dispose() })

describe('PORA Office program dan event administratif', () => {
  it('membuat event beserta scope IAM, audit versi, pengubahan nama dan penutupan terotorisasi', async () => {
    const owner = await grant('pora-owner','owner',{duration:7200})
    const pa = await grant('pora-pa','assistant',{parent:owner.id,duration:6000})
    const p = programInput()
    const input = {...eventInput(p.id),locationId:'balai-utara'}
    expect((await request(programs(owner))).status).toBe(401)
    expect((await request(programs(owner),owner,'POST',p,'https://elsewhere.example.invalid')).status).toBe(403)
    expect((await request(programs(owner),owner,'POST',{...p,workspaceId:'other'})).status).toBe(400)
    expect((await request(programs(owner),owner,'POST',p)).status).toBe(201)
    expect((await request(programs(owner),owner,'POST',p)).status).toBe(200)
    expect((await request(programs(owner),owner,'POST',{...p,name:'Berbeda'})).status).toBe(409)
    expect((await request(events(pa),pa,'POST',{...input,endsAt:input.startsAt})).status).toBe(400)
    expect((await request(events(pa),pa,'POST',{...input,locationId:'unknown'})).status).toBe(400)
    expect((await request(events(pa),pa,'POST',{...input,programId:crypto.randomUUID()})).status).toBe(404)
    const concurrent = await Promise.all([request(events(pa),pa,'POST',input),request(events(pa),pa,'POST',input)])
    expect(concurrent.map(({status})=>status).sort()).toEqual([200,201])
    expect((await eventPage(owner,p.id)).entries).toEqual([{...input,programName:p.name,programStatus:'planned',status:'planned',version:1}])
    const scope = await request(delegationPath(pa.id)+'/scopes',pa)
    expect(delegationScopes.parse(await scope.json()).options).toContainEqual({id:input.id,name:input.name})
    expect((await request(programs(owner)+'/'+p.id,owner,'PATCH',programChange(p,1,'cancelled'))).status).toBe(409)
    expect((await request(programs(owner)+'/'+p.id,owner,'PATCH',programChange(p,1,'active'))).status).toBe(204)
    const updates = await Promise.all([
      request(events(owner)+'/'+input.id,owner,'PATCH',{...eventChange(input,1,'active'),name:'Nama A'}),
      request(events(pa)+'/'+input.id,pa,'PATCH',{...eventChange(input,1,'active'),name:'Nama B'}),
    ])
    expect(updates.map(({status})=>status).sort()).toEqual([204,409])
    const entry = (await eventPage(owner,p.id)).entries[0]!
    expect(entry.version).toBe(2)
    expect(entry.locationId).toBe('balai-utara')
    expect(await db.prepare('SELECT name FROM access_events WHERE workspace_id=? AND id=?').bind('office',input.id).first('name')).toBe(entry.name)
    expect((await request(events(pa)+'/'+input.id,pa,'PATCH',eventChange({...input,name:entry.name},2,'completed'))).status).toBe(204)
    expect((await request(events(pa)+'/'+input.id,pa,'PATCH',eventChange(input,3,'active'))).status).toBe(409)
    expect((await request(programs(owner)+'/'+p.id,owner,'PATCH',programChange(p,2,'completed'))).status).toBe(204)
    expect((await request(events(pa),pa,'POST',eventInput(p.id))).status).toBe(409)
    expect((await request(programs(owner)+'/'+p.id,owner,'PATCH',programChange(p,3,'active'))).status).toBe(409)
    expect(await db.prepare('SELECT group_concat(status) AS states FROM (SELECT status FROM pora_program_audit WHERE program_id=? ORDER BY version)').bind(p.id).first('states')).toBe('planned,active,completed')
    expect(await db.prepare('SELECT group_concat(status) AS states FROM (SELECT status FROM pora_event_audit WHERE event_id=? ORDER BY version)').bind(input.id).first('states')).toBe('planned,active,completed')
    expect(await db.prepare("SELECT count(*) AS n FROM access_events WHERE id='legacy'").first('n')).toBe(1)
  })

  it('menjaga workspace komposit, cakupan event/divisi, mandat pilihan, sesi dan cabang dicabut', async () => {
    const owner = await grant('pora-scope-owner','owner',{duration:7200})
    const pa = await grant('pora-scope-pa','assistant',{parent:owner.id,duration:6000})
    const other = await grant('pora-scope-other','owner',{workspace:'other',duration:7200})
    const treasurer = await grant('pora-scope-finance','treasurer',{parent:owner.id,duration:6000})
    const admin = await grant('pora-scope-admin','administrator',{parent:owner.id,duration:6000})
    const program = programInput('Program lingkup')
    const event = eventInput(program.id)
    const sibling = eventInput(program.id,'Event lain')
    expect((await request(programs(owner),owner,'POST',program)).status).toBe(201)
    expect((await request(events(pa),pa,'POST',event)).status).toBe(201)
    expect((await request(events(pa),pa,'POST',sibling)).status).toBe(201)
    expect((await request(programs(other)+'/'+program.id,other,'PATCH',programChange(program,1,'active'))).status).toBe(404)
    expect((await request(events(other)+'/'+event.id,other,'PATCH',eventChange(event,1,'active'))).status).toBe(404)
    expect((await request(events(other),other,'POST',event)).status).toBe(404)
    // Identical IDs in independent workspaces do not alter the original rows.
    expect((await request(programs(other),other,'POST',{...program,name:'Program independen'})).status).toBe(201)
    expect((await request(events(other),other,'POST',{...event,name:'Event independen'})).status).toBe(201)
    expect((await eventPage(other)).entries).toHaveLength(1)
    expect((await eventPage(other)).entries[0]?.name).toBe('Event independen')
    const lead = await grant('pora-lead','event_lead',{parent:pa.id,event:event.id,duration:5000})
    await db.batch([
      db.prepare('INSERT INTO access_divisions VALUES (?,?,?,?)').bind('office',event.id,'div','Divisi sintetis'),
      db.prepare('INSERT INTO access_divisions VALUES (?,?,?,?)').bind('office',event.id,'second','Divisi kedua'),
      db.prepare('INSERT INTO access_divisions VALUES (?,?,?,?)').bind('office',sibling.id,'div','Divisi event lain'),
      db.prepare('INSERT INTO access_divisions VALUES (?,?,?,?)').bind('other',event.id,'div','Divisi workspace lain'),
    ])
    const division = await grant('pora-division','division_lead',{parent:lead.id,event:event.id,division:'div',duration:4000})
    const member = await grant('pora-member','member',{parent:division.id,event:event.id,division:'div',duration:3000})
    const independent = await grant('pora-lead','event_lead',{parent:pa.id,event:sibling.id,duration:4900})
    for (const scoped of [lead,division,member]) {
      expect((await request(programs(scoped),scoped)).status).toBe(404)
      expect((await request(events(scoped),scoped,'POST',eventInput(program.id))).status).toBe(404)
      expect((await request(events(scoped)+'/'+event.id,scoped,'PATCH',eventChange(event,1,'active'))).status).toBe(404)
      const visible = await eventPage(scoped)
      expect(visible.canManage).toBe(false)
      expect(visible.entries).toHaveLength(1)
      expect(visible.entries[0]?.id).toBe(event.id)
      expect(JSON.stringify(visible)).not.toContain(program.description)
    }
    expect((await eventPage(independent)).entries.map(({id})=>id)).toEqual([sibling.id])
    const divisions = (actor:Actor,id=event.id) => request(committee(actor,id)+'/divisions',actor)
    const roster = (actor:Actor,id=event.id,filter='') => request(committee(actor,id)+'/members'+filter,actor)
    expect((await request(committee(owner,event.id)+'/members')).status).toBe(401)
    expect((await request(committee(owner,event.id)+'/members',member)).status).toBe(404)
    expect((await roster(lead,sibling.id)).status).toBe(404)
    expect((await roster(treasurer)).status).toBe(404)
    expect((await roster(admin)).status).toBe(404)
    expect((await roster(lead,event.id,'?workspaceId=other')).status).toBe(400)
    expect((await roster(lead)).headers.get('Cache-Control')).toBe('no-store')
    const legacy = crypto.randomUUID()
    await db.prepare('INSERT INTO access_events VALUES (?,?,?)').bind('office',legacy,'Legacy only').run()
    expect((await divisions(owner,legacy)).status).toBe(404)
    expect(committeeDivisionsPage.parse(await (await divisions(lead)).json()).entries.map(({id})=>id)).toEqual(['div','second'])
    expect(committeeDivisionsPage.parse(await (await divisions(other)).json()).entries).toEqual([{id:'div',name:'Divisi workspace lain',version:1}])
    expect(committeeDivisionsPage.parse(await (await divisions(independent,sibling.id)).json()).entries).toEqual([{id:'div',name:'Divisi event lain',version:1}])
    expect(committeeDivisionsPage.parse(await (await divisions(division)).json())).toEqual({canManage:false,invitationRole:'member',entries:[{id:'div',name:'Divisi sintetis',version:1}],next:null})
    expect(committeeMembersPage.parse(await (await roster(owner)).json()).entries.map(({role})=>role).sort()).toEqual(['division_lead','event_lead','member'])
    expect(committeeMembersPage.parse(await (await roster(division)).json()).entries.map(({role})=>role).sort()).toEqual(['division_lead','member'])
    expect(committeeMembersPage.parse(await (await roster(member)).json()).entries).toEqual([
      expect.objectContaining({mandateId:member.id,role:'member',divisionName:'Divisi sintetis'}),
    ])
    expect(committeeMembersPage.parse(await (await roster(division,event.id,'?divisionId=second')).json()).entries).toEqual([])
    expect(committeeMembersPage.parse(await (await roster(other)).json()).entries).toEqual([])
    await db.prepare('UPDATE mandates SET starts_at=unixepoch()-60, expires_at=unixepoch()-1 WHERE id=?').bind(member.id).run()
    expect((await roster(member)).status).toBe(404)
    expect(committeeMembersPage.parse(await (await roster(division)).json()).entries.map(({role})=>role)).toEqual(['division_lead'])
    const history = (actor:Actor) => request(committee(actor,event.id)+'/history',actor)
    expect((await history(owner)).status).toBe(404)
    expect((await request(events(owner)+'/'+event.id,owner,'PATCH',eventChange(event,1,'cancelled'))).status).toBe(204)
    const auditHistory = committeeHistoryPage.parse(await (await history(owner)).json()).entries
    expect(auditHistory).toHaveLength(3)
    expect(auditHistory.find(({mandateId})=>mandateId===member.id)?.revokedAt).toBeNull()
    expect(auditHistory.find(({mandateId})=>mandateId===lead.id)?.revokedAt).toBeTruthy()
    expect((await history(other)).status).toBe(404)
    expect((await history(division)).status).toBe(404)
    expect(await db.prepare("SELECT actor_subject FROM access_audit WHERE target_id=? AND action='mandate.revoked'").bind(lead.id).first('actor_subject')).toBe('pora-scope-owner')
    expect((await request(events(owner),member)).status).toBe(404)
    for (const prohibited of [treasurer,admin]) {
      expect((await request(events(prohibited),prohibited)).status).toBe(404)
      expect((await request(programs(prohibited),prohibited,'POST',programInput())).status).toBe(404)
    }
    expect((await request(events(member),member)).status).toBe(404)
    expect((await roster(division)).status).toBe(404)
    expect((await divisions(lead)).status).toBe(404)
    expect((await roster(independent,sibling.id)).status).toBe(200)
    expect((await eventPage(independent)).entries[0]?.id).toBe(sibling.id)
    await db.prepare('UPDATE sessions SET revoked_at=unixepoch() WHERE subject=?').bind('pora-scope-pa').run()
    expect((await request(programs(pa),pa)).status).toBe(404)
  },20_000)

  it('membatasi pagination dan tidak mengklaim scope IAM lama saat migrasi atau collision', async () => {
    const manager = await grant('pora-page-owner','owner',{workspace:'pages',duration:7200})
    const legacy = crypto.randomUUID()
    await db.prepare('INSERT INTO access_events VALUES (?,?,?)').bind('pages',legacy,'Legacy UUID').run()
    const p = programInput()
    expect((await request(programs(manager),manager,'POST',p)).status).toBe(201)
    expect((await request(events(manager),manager,'POST',{...eventInput(p.id),id:legacy})).status).toBe(409)
    expect(await db.prepare('SELECT name FROM access_events WHERE workspace_id=? AND id=?').bind('pages',legacy).first('name')).toBe('Legacy UUID')
    for (let i=0;i<21;i++) {
      expect((await request(programs(manager),manager,'POST',programInput('Program '+i))).status).toBe(201)
      expect((await request(events(manager),manager,'POST',eventInput(p.id,'Event '+i))).status).toBe(201)
    }
    const first = await programPage(manager)
    expect(first.entries).toHaveLength(20)
    const second = await programPage(manager,first.next!)
    expect(second.entries).toHaveLength(2)
    expect(new Set([...first.entries,...second.entries].map(({id})=>id)).size).toBe(22)
    const page = await eventPage(manager,p.id)
    expect(page.entries).toHaveLength(20)
    const next = await request(events(manager)+'?programId='+p.id+'&after='+page.next,manager)
    const last = poraEventsPage.parse(await next.json())
    expect(last.entries).toHaveLength(1)
    expect(last.next).toBeNull()
    expect(new Set([...page.entries,...last.entries].map(({id})=>id)).size).toBe(21)
    expect((await eventPage(manager,crypto.randomUUID())).entries).toEqual([])
    expect((await request(events(manager)+'?after=invalid',manager)).status).toBe(400)
    const event = page.entries[0]!.id
    const pa = await grant('pora-page-pa','assistant',{workspace:'pages',parent:manager.id,duration:6000})
    await db.batch(Array.from({length:21}, (_, index) => {
      const id = 'roster-' + String(index).padStart(2,'0')
      return [
        db.prepare("INSERT INTO access_divisions VALUES ('pages',?,?,?)").bind(event,id,id),
        db.prepare('INSERT INTO identities VALUES (?,?,unixepoch())').bind(id,testEmail(id)),
        db.prepare(`INSERT INTO mandates(id,subject,workspace_id,event_id,role,parent_id,starts_at,expires_at)
          VALUES (?,?,'pages',?,'event_lead',?,unixepoch(),unixepoch()+3600)`).bind(id,id,event,pa.id),
      ]
    }).flat())
    const divisionPath = committee(manager,event)+'/divisions'
    const membersPath = committee(manager,event)+'/members'
    const divisionPage = committeeDivisionsPage.parse(await (await request(divisionPath,manager)).json())
    const divisionEnd = committeeDivisionsPage.parse(await (await request(divisionPath+'?after='+divisionPage.next,manager)).json())
    expect(divisionPage.entries).toHaveLength(20)
    expect(divisionEnd).toEqual({canManage:true,invitationRole:null,entries:[{id:'roster-20',name:'roster-20',version:1}],next:null})
    const memberPage = committeeMembersPage.parse(await (await request(membersPath,manager)).json())
    const memberEnd = committeeMembersPage.parse(await (await request(membersPath+'?after='+memberPage.next,manager)).json())
    expect(memberPage.entries).toHaveLength(20)
    expect(memberEnd.entries.map(({mandateId})=>mandateId)).toEqual(['roster-20'])
    expect(memberEnd.next).toBeNull()
  },20_000)
  it('menserialisasi penutupan program dengan pembuatan event dan mempertahankan data IAM pada upgrade', async () => {
    const owner = await grant('pora-race-owner','owner',{duration:7200})
    const program = programInput('Program perlombaan')
    expect((await request(programs(owner),owner,'POST',program)).status).toBe(201)
    const race = await Promise.all([
      request(programs(owner)+'/'+program.id,owner,'PATCH',programChange(program,1,'cancelled')),
      request(events(owner),owner,'POST',eventInput(program.id)),
    ])
    expect([race[0]!.status,race[1]!.status]).toEqual(race[0]!.status===204?[204,409]:[409,201])
    const row = (await programPage(owner)).entries.find(({id})=>id===program.id)!
    const children = await eventPage(owner,program.id)
    expect(row.status==='cancelled' ? children.entries.length===0 : children.entries.length===1).toBe(true)

    const upgrade = await startAccessHarness(undefined,19)
    try {
      const old = upgrade.database
      await old.batch([
        old.prepare("INSERT INTO workspaces VALUES ('old-office','Workspace lama')"),
        old.prepare("INSERT INTO access_events VALUES ('old-office','old-event','Event lama')"),
        old.prepare("INSERT INTO access_divisions VALUES ('old-office','old-event','old-division','Divisi lama')"),
        old.prepare("INSERT INTO identities VALUES ('old-owner','old-owner@example.invalid',unixepoch()),('old-pa','old-pa@example.invalid',unixepoch()),('old-lead','old-lead@example.invalid',unixepoch())"),
        old.prepare(`INSERT INTO mandates(id,subject,workspace_id,event_id,division_id,role,parent_id,starts_at,expires_at) VALUES
          ('old-owner','old-owner','old-office',NULL,NULL,'owner',NULL,unixepoch(),unixepoch()+7200),
          ('old-pa','old-pa','old-office',NULL,NULL,'assistant','old-owner',unixepoch(),unixepoch()+6000),
          ('old-lead','old-lead','old-office','old-event',NULL,'event_lead','old-pa',unixepoch(),unixepoch()+3600)`),
      ])
      const before = await old.prepare('SELECT id,event_id,role FROM active_mandates ORDER BY id').all()
      const migration = await readFile(new URL('../../database/migrations/0020_pora_programs_events.sql',import.meta.url),'utf8')
      await old.batch(migration.trim().split(';\n\n').map((sql)=>old.prepare(sql)))
      expect((await old.prepare('SELECT id,event_id,role FROM active_mandates ORDER BY id').all()).results).toEqual(before.results)
      expect(await old.prepare("SELECT name FROM access_events WHERE id='old-event'").first('name')).toBe('Event lama')
      expect(await old.prepare("SELECT name FROM access_divisions WHERE id='old-division'").first('name')).toBe('Divisi lama')
      expect(await old.prepare('SELECT count(*) AS n FROM pora_events').first('n')).toBe(0)
      expect((await old.prepare('PRAGMA foreign_key_check').all()).results).toEqual([])
    } finally { await upgrade.runtime.dispose() }
  },15000)

})

it('mengelola divisi IAM dalam event terbuka dengan audit, versi dan isolasi cakupan', async () => {
  const owner = await grant('division-owner','owner',{duration:7200})
  const others = await grant('division-other-owner','owner',{workspace:'other',duration:7200})
  const pa = await grant('division-pa','assistant',{parent:owner.id,duration:6000})
  const p = programInput('Program divisi sintetis')
  expect((await request(programs(owner),owner,'POST',p)).status).toBe(201)
  const event = eventInput(p.id)
  const sibling = eventInput(p.id)
  expect((await request(events(owner),owner,'POST',event)).status).toBe(201)
  expect((await request(events(owner),owner,'POST',sibling)).status).toBe(201)
  const lead = await grant('division-chair','event_lead',{parent:pa.id,event:event.id,duration:5000})
  const path = (actor: Actor, id = event.id) => committee(actor,id)+'/divisions'
  const input = {id:crypto.randomUUID(),name:'Logistik Sintetis'}
  expect((await request(path(lead),lead,'POST',input,'https://elsewhere.example.invalid')).status).toBe(403)
  expect((await request(path(lead,sibling.id),lead,'POST',input)).status).toBe(404)
  expect((await request(path(others),others,'POST',input)).status).toBe(404)
  expect((await request(path(lead),lead,'POST',{...input,name:'  '})).status).toBe(400)
  const concurrent = await Promise.all([request(path(lead),lead,'POST',input),request(path(lead),lead,'POST',input)])
  expect(concurrent.map(({status}) => status).sort()).toEqual([200,201])
  expect((await request(path(pa),pa,'POST',input)).status).toBe(409)
  const chief = await grant('division-chief','division_lead',{parent:lead.id,event:event.id,division:input.id,duration:4000})
  const scopes = delegationScopes.parse(await (await request(delegationPath(lead.id)+'/scopes',lead)).json())
  expect(scopes.options).toContainEqual(input)
  const target = (actor: Actor, id: string = input.id) => path(actor)+'/'+id
  expect((await request(target(chief),chief,'PATCH',{version:1,name:'Ditolak'})).status).toBe(404)
  expect((await request(path(chief),chief,'POST',{...input,id:crypto.randomUUID()})).status).toBe(404)
  const renames = await Promise.all([
    request(target(pa),pa,'PATCH',{version:1,name:'Perlengkapan A'}),
    request(target(lead),lead,'PATCH',{version:1,name:'Perlengkapan B'}),
  ])
  expect(renames.map(({status})=>status).sort()).toEqual([204,409])
  const page = committeeDivisionsPage.parse(await (await request(path(chief),chief)).json())
  expect(page.canManage).toBe(false)
  const entry = page.entries[0]!
  expect(entry).toEqual({id:input.id,name:renames[0]?.status===204?'Perlengkapan A':'Perlengkapan B',version:2})
  expect(committeeMembersPage.parse(await (await request(committee(chief,event.id)+'/members',chief)).json()).entries[0])
    .toMatchObject({mandateId:chief.id,divisionName:entry.name})
  expect((await request(path(lead),lead,'POST',input)).status).toBe(409)
  const legacy = 'legacy-division'
  await db.prepare('INSERT INTO access_divisions VALUES (?,?,?,?)').bind('office',event.id,legacy,'Divisi Lama').run()
  expect((await request(target(owner,legacy),owner,'PATCH',{version:1,name:'Divisi Diperbarui'})).status).toBe(204)
  const history = await db.prepare('SELECT version,actor_mandate_id,previous_name,name FROM pora_division_audit WHERE event_id=? AND division_id=? ORDER BY version')
    .bind(event.id,input.id).all()
  expect(history.results).toEqual([
    {version:1,actor_mandate_id:lead.id,previous_name:null,name:input.name},
    {version:2,actor_mandate_id:renames[0]?.status===204?pa.id:lead.id,previous_name:input.name,name:entry.name},
  ])
  expect((await request(events(owner)+'/'+event.id,owner,'PATCH',eventChange(event,1,'cancelled'))).status).toBe(204)
  expect(committeeDivisionsPage.parse(await (await request(path(pa),pa)).json()).canManage).toBe(false)
  expect((await request(target(lead),lead,'PATCH',{version:2,name:'Ditolak'})).status).toBe(404)
  expect((await request(path(pa),pa,'POST',{...input,id:crypto.randomUUID()})).status).toBe(409)
  expect((await db.prepare('PRAGMA foreign_key_check').all()).results).toEqual([])
},15000)

it('menerbitkan undangan kepanitiaan berjenjang dengan cakupan event yang dipatok server', async () => {
  const owner = await grant('invite-pora-owner','owner',{duration:7200})
  const pa = await grant('invite-pora-pa','assistant',{parent:owner.id,duration:6000})
  const p = programInput('Program undangan sintetis')
  expect((await request(programs(owner),owner,'POST',p)).status).toBe(201)
  const event = eventInput(p.id)
  const sibling = eventInput(p.id)
  for (const row of [event,sibling]) expect((await request(events(pa),pa,'POST',row)).status).toBe(201)
  const path = (actor: Actor, id = event.id) => committee(actor,id)+'/invitations'
  const data = (subject: string, seconds: number, divisionId: string | null = null) => ({
    email:testEmail(subject),membershipExpiresAt:new Date(Date.now()+seconds*1000).toISOString(),divisionId,
  })
  const initial = data('invite-pora-lead',5000)
  expect((await request(path(pa),undefined,'POST',initial)).status).toBe(401)
  expect((await request(path(owner),owner,'POST',initial)).status).toBe(404)
  expect((await request(path(pa),pa,'POST',initial,'https://elsewhere.example.invalid')).status).toBe(403)
  expect((await request(path(pa),pa,'POST',{...initial,role:'owner'})).status).toBe(400)
  expect((await request(path(pa),pa,'POST',data('invite-pora-late',6100))).status).toBe(409)

  const accept = async (subject: string, token: string) => {
    const actor = {id:'pending',jwt:await harness.assertion(subject),cookie:''}
    return request(ACCEPT_INVITATION_PATH,actor,'POST',{token})
  }
  async function enroll(subject: string, invitation: ReturnType<typeof delegatedInvitationIssued.parse>): Promise<Actor> {
    expect((await accept(subject,invitation.token)).status).toBe(204)
    expect((await accept(subject,invitation.token)).status).toBe(403)
    const actor = {id:invitation.id,jwt:await harness.assertion(subject),cookie:''}
    const login = await request(SESSION_PATH,actor,'POST')
    expect(login.status).toBe(204)
    return {...actor,cookie:login.headers.get('set-cookie')!.split(';')[0]!}
  }

  const offered = await Promise.all([request(path(pa),pa,'POST',initial),request(path(pa),pa,'POST',initial)])
  expect(offered.map(({status})=>status).sort()).toEqual([201,409])
  const chairInvite = delegatedInvitationIssued.parse(await offered.find(({status})=>status===201)!.json())
  expect((await accept('invite-pora-wrong',chairInvite.token)).status).toBe(403)
  const chair = await enroll('invite-pora-lead',chairInvite)
  const divisionId = crypto.randomUUID()
  await db.batch([
    db.prepare("INSERT INTO access_divisions VALUES ('office',?,?,'Divisi Utama')").bind(event.id,divisionId),
    db.prepare("INSERT INTO access_divisions VALUES ('office',?,'sibling-only','Divisi Tetangga')").bind(sibling.id),
  ])
  const chiefInput = data('invite-pora-chief',4000,divisionId)
  expect((await request(path(chair,sibling.id),chair,'POST',chiefInput)).status).toBe(404)
  expect((await request(path(chair),chair,'POST',{...chiefInput,divisionId:'sibling-only'})).status).toBe(409)
  const chiefResponse = await request(path(chair),chair,'POST',chiefInput)
  expect(chiefResponse.status).toBe(201)
  const chief = await enroll('invite-pora-chief',delegatedInvitationIssued.parse(await chiefResponse.json()))
  const memberInput = data('invite-pora-member',3000)
  expect((await request(path(chief),chief,'POST',{...memberInput,divisionId})).status).toBe(400)
  const memberResponse = await request(path(chief),chief,'POST',memberInput)
  expect(memberResponse.status).toBe(201)
  const member = await enroll('invite-pora-member',delegatedInvitationIssued.parse(await memberResponse.json()))
  expect((await request(path(member),member,'POST',memberInput)).status).toBe(404)
  expect(committeeMembersPage.parse(await (await request(committee(pa,event.id)+'/members',pa)).json()).entries)
    .toEqual(expect.arrayContaining([expect.objectContaining({mandateId:member.id,role:'member',divisionName:'Divisi Utama'})]))
  expect(await db.prepare("SELECT count(*) AS n FROM access_audit WHERE target_id=? AND action='invitation.issued'").bind(member.id).first('n')).toBe(1)

  const pendingResponse = await request(path(chief),chief,'POST',data('invite-pora-pending',2400))
  expect(pendingResponse.status).toBe(201)
  const pending = delegatedInvitationIssued.parse(await pendingResponse.json())
  expect((await request(events(owner)+'/'+event.id,owner,'PATCH',eventChange(event,1,'cancelled'))).status).toBe(204)
  expect((await request(path(chief),chief,'POST',data('invite-pora-final',2400))).status).toBe(404)
  expect((await request(delegationPath(pa.id)+'/invitations',pa,'POST',{
    email:testEmail('invite-pora-final'),role:'event_lead',scopeId:event.id,membershipExpiresAt:initial.membershipExpiresAt,
  })).status).toBe(409)
  expect((await accept('invite-pora-pending',pending.token)).status).toBe(403)
  expect(await db.prepare("SELECT actor_subject FROM access_audit WHERE target_id=? AND action='invitation.revoked'").bind(pending.id).first('actor_subject')).toBe('invite-pora-owner')
},15000)

it('upgrade mencabut akses event final lama tanpa mengubah event lain atau baris histori', async () => {
  const upgrade = await startAccessHarness(undefined,21)
  try {
    const old = upgrade.database
    await old.batch([
      old.prepare("INSERT INTO workspaces VALUES ('upgrade-pora','Workspace sintetis')"),
      old.prepare("INSERT INTO identities VALUES ('old-root','old-root@example.invalid',unixepoch()),('old-assistant','old-assistant@example.invalid',unixepoch()),('old-chair','old-chair@example.invalid',unixepoch())"),
      old.prepare(`INSERT INTO mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at) VALUES
        ('old-root','old-root','upgrade-pora','owner',NULL,unixepoch()-60,unixepoch()+7200),
        ('old-assistant','old-assistant','upgrade-pora','assistant','old-root',unixepoch()-60,unixepoch()+6000)`),
      old.prepare(`INSERT INTO pora_programs(workspace_id,id,name,description,created_by_mandate_id,updated_by_mandate_id,created_at,updated_at)
        VALUES ('upgrade-pora','program','Program lama','','old-root','old-root',unixepoch(),unixepoch())`),
      old.prepare(`INSERT INTO pora_events(workspace_id,id,program_id,name,description,venue,starts_at_ms,ends_at_ms,status,
        created_by_mandate_id,updated_by_mandate_id,created_at,updated_at) VALUES
        ('upgrade-pora','closed','program','Event lama','','',1,2,'completed','old-root','old-root',unixepoch(),unixepoch()),
        ('upgrade-pora','open','program','Event aktif','','',1,2,'active','old-root','old-root',unixepoch(),unixepoch())`),
      old.prepare(`INSERT INTO mandates(id,subject,workspace_id,role,event_id,parent_id,starts_at,expires_at) VALUES
        ('mine-closed','old-chair','upgrade-pora','event_lead','closed','old-assistant',unixepoch()-60,unixepoch()+5000),
        ('mine-open','old-chair','upgrade-pora','event_lead','open','old-assistant',unixepoch()-60,unixepoch()+5000)`),
    ])
    const migration = await readFile(new URL('../../database/migrations/0022_pora_event_access_closure.sql',import.meta.url),'utf8')
    await old.batch(migration.trim().split(';\n\n').map((sql)=>old.prepare(sql)))
    expect((await old.prepare("SELECT id FROM active_mandates WHERE subject='old-chair'").all()).results).toEqual([{id:'mine-open'}])
    expect(await old.prepare("SELECT count(*) AS n FROM mandates WHERE subject='old-chair'").first('n')).toBe(2)
    expect(await old.prepare("SELECT actor_mandate_id FROM pora_event_access_closures WHERE event_id='closed'").first('actor_mandate_id')).toBe('old-root')
    expect((await old.prepare('PRAGMA foreign_key_check').all()).results).toEqual([])
  } finally { await upgrade.runtime.dispose() }
},15000)

it('menyimpan LPJ event selesai, memisahkan pengesah dan memperbarui ringkasan program', async () => {
  const owner = await grant('lpj-owner','owner',{duration:7200})
  const pa = await grant('lpj-pa','assistant',{parent:owner.id,duration:6000})
  const other = await grant('lpj-other','owner',{workspace:'other'})
  const sameSubject = await grant('lpj-pa','owner',{duration:7200})
  const secondPa = await grant('lpj-pa-next','assistant',{parent:owner.id,duration:6000})
  const p = programInput()
  const event = eventInput(p.id)
  expect((await request(programs(owner),owner,'POST',p)).status).toBe(201)
  expect((await request(events(owner),owner,'POST',event)).status).toBe(201)
  const report = (actor:Actor) => events(actor)+'/'+event.id+'/report'
  const draft = { version:0, results:'Kegiatan sintetis terlaksana', evaluation:'Evaluasi sintetis', followUp:'Tindak lanjut sintetis' }
  expect((await request(report(pa),pa,'PUT',draft)).status).toBe(404)
  expect((await request(events(owner)+'/'+event.id,owner,'PATCH',eventChange(event,1,'active'))).status).toBe(204)
  expect((await request(events(owner)+'/'+event.id,owner,'PATCH',eventChange(event,2,'completed'))).status).toBe(204)
  expect((await request(report(pa),pa,'PUT',draft,'https://other.example.invalid')).status).toBe(403)
  expect((await request(report(other),other)).status).toBe(404)
  expect((await request(report(owner),owner,'PUT',draft)).status).toBe(409)
  expect((await request(report(pa),pa,'PUT',draft)).status).toBe(204)
  expect((await request(report(pa),pa,'PUT',draft)).status).toBe(409)
  expect((await request(report(secondPa),secondPa,'PUT',{...draft,version:1})).status).toBe(409)
  expect((await request(report(sameSubject)+'/approve',sameSubject,'POST',{version:1})).status).toBe(409)
  expect((await request(report(owner)+'/approve',owner,'POST',{version:2})).status).toBe(409)
  expect((await programPage(owner)).entries.find(({id})=>id===p.id)?.finalReports).toBe(0)
  await db.prepare('UPDATE mandates SET revoked_at=unixepoch() WHERE id=?').bind(pa.id).run()
  expect((await request(report(pa),pa)).status).toBe(404)
  expect((await request(report(secondPa),secondPa,'PUT',{...draft,version:1,followUp:'Diperbarui PA penerus'})).status).toBe(204)
  await db.batch([
    db.prepare(`INSERT INTO finance_budget_lines(workspace_id,id,event_id,label,quantity,unit_price_idr,submitted_by,updated_by,status,updated_at)
      VALUES ('office','lpj-budget',?,'RAB sintetis',2,500000,?,?,'approved',unixepoch()),
        ('office','lpj-pending-budget',?,'RAB tertunda',1,5000000,?,?,'pending',unixepoch())`)
      .bind(event.id,owner.id,owner.id,event.id,owner.id,owner.id),
    db.prepare(`INSERT INTO finance_entries(workspace_id,id,event_id,direction,amount_idr,occurred_on,memo,submitted_by,updated_by,status,updated_at)
      VALUES ('office','lpj-income',?,'income',200000,'2027-02-01','Pemasukan sintetis',?,?,'approved',unixepoch()),
        ('office','lpj-expense',?,'expense',300000,'2027-02-01','Belanja sintetis',?,?,'reconciled',unixepoch()),
        ('office','lpj-unreconciled',?,'expense',400000,'2027-02-01','Belanja sintetis 2',?,?,'approved',unixepoch()),
        ('office','lpj-pending',?,'expense',9000000,'2027-02-01','Menunggu',?,?,'pending',unixepoch()),
        ('office','lpj-general',NULL,'expense',100000,'2027-02-01','Di luar event',?,?,'approved',unixepoch())`)
      .bind(event.id,owner.id,owner.id,event.id,owner.id,owner.id,event.id,owner.id,owner.id,event.id,owner.id,owner.id,owner.id,owner.id),
  ])
  expect(await (await request(report(owner),owner)).json()).toMatchObject({finance:null})
  const pdf = (actor:Actor,version:number)=>request(report(actor)+'/pdf',actor,'POST',{version})
  expect((await pdf(owner,2)).status).toBe(409)

  const fileId=crypto.randomUUID()
  const file=(id=fileId)=>{
    const data=new FormData()
    data.set('id',id)
    data.set('file',new File(['Berkas kegiatan sintetis'],'kegiatan.txt',{type:'text/plain'}))
    return data
  }
  const attachments=(actor:Actor,version:number,suffix='')=>report(actor)+'/attachments'+suffix+'?version='+version
  expect((await request(attachments(pa,2),pa,'POST',file())).status).toBe(404)
  expect((await request(attachments(owner,2),owner,'POST',file())).status).toBe(409)
  expect((await request(attachments(secondPa,2),secondPa,'POST',file())).status).toBe(201)
  expect((await request(report(owner)+'/approve',owner,'POST',{version:2})).status).toBe(204)
  expect((await request(report(secondPa),secondPa,'PUT',{...draft,version:3})).status).toBe(409)
  expect(await (await request(report(owner),owner)).json()).toMatchObject({
    report:{ status:'final', version:3, followUp:'Diperbarui PA penerus' },canEdit:false,canApprove:false,
    finance:{approvedBudget:'1000000',acceptedIncome:'200000',acceptedExpense:'700000',reconciledExpense:'300000'},
  })
  expect(await (await request(report(secondPa),secondPa)).json()).toMatchObject({finance:null})
  expect((await request(report(other),other)).status).toBe(404)
  expect((await pdf(other,3)).status).toBe(404)
  expect((await pdf(pa,3)).status).toBe(404)
  expect((await pdf(owner,2)).status).toBe(409)
  expect((await request(attachments(secondPa,3),secondPa,'POST',file(crypto.randomUUID()))).status).toBe(409)
  expect((await request(attachments(other,3),other)).status).toBe(404)
  expect((await request(attachments(owner,2),owner)).status).toBe(404)
  expect(await (await request(attachments(owner,3),owner)).json()).toMatchObject({canUpload:false,entries:[{id:fileId,version:2}]})
  expect(await (await request(attachments(owner,3,'/'+fileId+'/download'),owner)).text()).toBe('Berkas kegiatan sintetis')
  const [financialPdf,narrativePdf] = await Promise.all([pdf(owner,3),pdf(secondPa,3)])
  async function pageOperators(response:Response) {
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('application/pdf')
    expect(response.headers.get('cache-control')).toBe('no-store')
    const source = Buffer.from(await response.arrayBuffer()).toString('latin1')
    expect(source.startsWith('%PDF-')).toBe(true)
    return [...source.matchAll(/stream\n([\s\S]*?)\nendstream/g)]
      .map(([,bytes])=>inflateSync(Buffer.from(bytes!,'latin1')).toString())
      .join('\n').toLowerCase()
  }
  const label = (text:string)=>Buffer.from(text).toString('hex')
  const financeText = await pageOperators(financialPdf)
  const narrativeText = await pageOperators(narrativePdf)
  expect(financeText).toContain(label('Anggaran disetujui Rp 1.000.000'))
  expect(narrativeText).toContain(label(draft.results))
  expect(narrativeText).not.toContain(label('Anggaran disetujui Rp 1.000.000'))
  expect((await db.prepare('SELECT actor_mandate_id,includes_finance FROM pora_report_exports WHERE event_id=? ORDER BY includes_finance')
    .bind(event.id).all()).results).toEqual([
      {actor_mandate_id:secondPa.id,includes_finance:0},{actor_mandate_id:owner.id,includes_finance:1},
    ])
  await db.prepare("UPDATE finance_entries SET status='reconciled', version=version+1 WHERE id='lpj-unreconciled'").run()
  expect(await (await request(report(owner),owner)).json()).toMatchObject({finance:{reconciledExpense:'300000'}})
  expect((await programPage(owner)).entries.find(({id})=>id===p.id)?.finalReports).toBe(1)
  const audit = await db.prepare('SELECT status,actor_mandate_id FROM pora_event_report_audit WHERE event_id=? ORDER BY version').bind(event.id).all()
  expect(audit.results).toEqual([
    { status:'draft',actor_mandate_id:pa.id },{ status:'draft',actor_mandate_id:secondPa.id },{ status:'final',actor_mandate_id:owner.id },
  ])
})
