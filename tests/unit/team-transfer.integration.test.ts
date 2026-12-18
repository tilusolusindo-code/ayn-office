import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { readFile } from 'node:fs/promises'
import { runScheduledTeamReminders } from '../../apps/api/src/team/reminders'
import { ACCESS_NOTIFICATIONS_PATH, SESSION_PATH, accessNotificationsPage, teamCommentsPage, teamPath, teamTasksPage, teamTransferOptions } from '../../packages/contracts/src/index'
import type { AccessRole } from '../../packages/contracts/src/index'
import { startAccessHarness, testEmail } from '../support/access'

const origin = 'https://ayn-office.example.invalid'
type Actor = { id: string; jwt: string; cookie: string }
let harness: Awaited<ReturnType<typeof startAccessHarness>>
let db: typeof harness.database
const tasksPath = (id: string) => teamPath(id) + '/tasks'
const taskPath = (actor: Actor, taskId: string) => tasksPath(actor.id) + '/' + taskId
const dueIn = (seconds: number) => new Date(Date.now() + seconds * 1000).toISOString()

async function request(path: string, actor?: Actor, method = 'GET', body?: object, requestOrigin = origin) {
  const headers = new Headers({ Origin: requestOrigin })
  if (actor) {
    headers.set('Cf-Access-Jwt-Assertion', actor.jwt)
    headers.set('Cookie', actor.cookie)
  }
  if (body) headers.set('Content-Type', 'application/json')
  return harness.app.request(origin + path, { method, headers, body: body ? JSON.stringify(body) : undefined }, harness.bindings)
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

async function createTask(manager: Actor, receiver: Actor, dueAt = dueIn(1800)) {
  const body = { id: crypto.randomUUID(), assigneeMandateId: receiver.id, title: 'Pengalihan tugas sintetis',
    description: 'Rincian operasional', dueAt }
  expect((await request(tasksPath(manager.id),manager,'POST',body)).status).toBe(201)
  return body.id
}

async function tasks(actor: Actor) {
  const response = await request(tasksPath(actor.id), actor)
  expect(response.status, await response.clone().text()).toBe(200)
  return teamTasksPage.parse(await response.json()).entries
}

async function options(actor: Actor, taskId: string) {
  const response = await request(taskPath(actor, taskId) + '/transfer-options', actor)
  expect(response.status,await response.clone().text()).toBe(200)
  return teamTransferOptions.parse(await response.json())
}

const transition = (actor: Actor, taskId: string, version: number, status: string) =>
  request(taskPath(actor,taskId),actor,'PATCH',{ version,status })
const transfer = (actor: Actor, taskId: string, receiver: Actor, version: number, dueAt = dueIn(1200), reason = 'Distribusi beban sintetis') =>
  request(taskPath(actor,taskId) + '/transfer',actor,'POST',{ version,newAssigneeMandateId: receiver.id,dueAt,reason })
const comment = (actor: Actor,taskId: string,assignmentGeneration: number,body: string) =>
  request(taskPath(actor,taskId) + '/comments',actor,'POST',{ id: crypto.randomUUID(),body,assignmentGeneration })

async function comments(actor: Actor,taskId: string) {
  const response = await request(taskPath(actor,taskId) + '/comments',actor)
  expect(response.status,await response.clone().text()).toBe(200)
  return teamCommentsPage.parse(await response.json())
}
async function notices(actor: Actor) {
  const response = await request(ACCESS_NOTIFICATIONS_PATH,actor)
  expect(response.status).toBe(200)
  return accessNotificationsPage.parse(await response.json()).entries.filter(({ task }) => task)
}

beforeAll(async () => {
  harness = await startAccessHarness()
  db = harness.database
  await db.batch([
    db.prepare("INSERT INTO workspaces VALUES ('office','Sintetis'),('other','Lain')"),
    db.prepare("INSERT INTO access_events VALUES ('office','a','Event A'),('office','b','Event B')"),
  ])
},15000)
afterAll(async () => { await harness?.runtime.dispose() })

describe('Pengalihan penugasan Team Office', () => {
  it('mempertahankan checklist dan thread, mengunci penugasan lama dan memutus generasi notifikasi', async () => {
    const manager = await grant('transfer-owner','owner',{ duration:7200 })
    const first = await grant('transfer-first','assistant',{ parent:manager.id,duration:6000 })
    const next = await grant('transfer-next','assistant',{ parent:manager.id,duration:5600 })
    const third = await grant('transfer-third','assistant',{ parent:manager.id,duration:5500 })
    const treasurer = await grant('transfer-treasurer','treasurer',{ parent:manager.id,duration:5500 })
    const other = await grant('transfer-other-owner','owner',{ workspace:'other',duration:7200 })
    const independent = await grant('transfer-first','assistant',{ workspace:'other',parent:other.id,duration:5500 })
    const taskId = await createTask(manager,first)
    const itemId = crypto.randomUUID()
    expect(await options(manager,taskId)).toMatchObject({ version:1 })
    expect((await options(manager,taskId)).entries.map(({mandateId}) => mandateId).sort()).toEqual([next.id,third.id].sort())
    expect((await request(taskPath(first,taskId) + '/transfer-options',first)).status).toBe(404)
    expect((await request(taskPath(independent,taskId) + '/transfer-options',independent)).status).toBe(404)
    expect((await transfer(first,taskId,next,1)).status).toBe(404)
    expect((await transfer(manager,taskId,treasurer,1)).status).toBe(409)
    expect((await transfer(manager,taskId,independent,1)).status).toBe(409)
    expect((await transfer(manager,taskId,first,1)).status).toBe(409)
    expect((await request(taskPath(manager,taskId) + '/transfer',manager,'POST',{
      version:1,newAssigneeMandateId:next.id,dueAt:dueIn(1000),reason:'Alasan',
    },'https://foreign.example.invalid')).status).toBe(403)
    expect((await transfer(manager,taskId,next,1,dueIn(1000),' ')).status).toBe(400)
    expect((await transfer(manager,taskId,next,1,dueIn(6000))).status).toBe(409)

    expect((await request(taskPath(manager,taskId) + '/checklist',manager,'POST',{ id:itemId,label:'Siapkan dokumen',version:1 })).status).toBe(201)
    expect((await transition(first,taskId,2,'in_progress')).status).toBe(204)
    expect((await request(taskPath(first,taskId) + '/checklist/' + itemId,first,'PATCH',{ version:3,action:'complete' })).status).toBe(204)
    expect((await comment(manager,taskId,1,'Catatan penugasan awal')).status).toBe(201)
    await runScheduledTeamReminders(harness.bindings)
    const oldNotices = await notices(first)
    expect(oldNotices.map(({kind})=>kind)).toEqual(expect.arrayContaining(['task_assigned','task_commented','task_due_soon']))
    const read = oldNotices.find(({kind})=>kind==='task_commented')!
    expect((await request(ACCESS_NOTIFICATIONS_PATH+'/'+read.id+'/read',first,'PATCH')).status).toBe(200)
    expect((await transition(first,taskId,4,'submitted')).status).toBe(204)
    const newDue = dueIn(1000)
    expect((await transfer(manager,taskId,next,5,newDue)).status).toBe(204)
    expect((await transfer(manager,taskId,third,5,newDue)).status).toBe(409)
    expect(await tasks(first)).toEqual([])
    expect(await tasks(independent)).toEqual([])
    expect((await request(taskPath(first,taskId)+'/comments',first)).status).toBe(404)
    expect((await comment(first,taskId,1,'Tidak lagi berwenang')).status).toBe(404)
    expect((await transition(first,taskId,5,'in_progress')).status).toBe(404)
    expect((await comment(manager,taskId,1,'Draft untuk penerima lama')).status).toBe(409)
    expect((await tasks(next))[0]).toMatchObject({ id:taskId,assigneeMandateId:next.id,status:'assigned',
      assignmentGeneration:2,version:6,checklist:[{id:itemId,completed:true}],canTransfer:false })
    expect((await tasks(manager))[0]?.canTransfer).toBe(true)
    expect(await comments(next,taskId)).toMatchObject({ assignmentGeneration:2,entries:[{body:'Catatan penugasan awal',assignmentGeneration:1}] })
    expect(await notices(first)).toEqual([])
    expect((await request(ACCESS_NOTIFICATIONS_PATH+'/'+read.id+'/read',first,'PATCH')).status).toBe(404)
    expect((await notices(next)).map(({kind})=>kind)).toEqual(['task_reassigned'])
    await Promise.all([runScheduledTeamReminders(harness.bindings),runScheduledTeamReminders(harness.bindings)])
    expect((await notices(next)).map(({kind})=>kind).sort()).toEqual(['task_due_soon','task_reassigned'])
    expect((await comment(next,taskId,2,'Catatan penerima kedua')).status).toBe(201)

    expect((await transfer(manager,taskId,first,6)).status).toBe(204)
    expect((await tasks(first))[0]).toMatchObject({ assignmentGeneration:3,version:7,status:'assigned' })
    expect(await notices(next)).toEqual([])
    await runScheduledTeamReminders(harness.bindings)
    const currentNotices = await notices(first)
    expect(currentNotices.map(({kind})=>kind).sort()).toEqual(['task_due_soon','task_reassigned'])
    expect(currentNotices.every(({id})=>!oldNotices.some(old=>old.id===id))).toBe(true)
    expect((await request(ACCESS_NOTIFICATIONS_PATH+'/'+read.id+'/read',first,'PATCH')).status).toBe(404)
    expect((await comment(first,taskId,1,'Draft dari generasi pertama')).status).toBe(409)
    expect((await comments(first,taskId)).entries).toHaveLength(2)
    const audit = await db.prepare('SELECT version,assignment_generation,previous_assignee_id,new_assignee_id,previous_status FROM team_task_transfers WHERE task_id=? ORDER BY version').bind(taskId).all()
    expect(audit.results).toEqual([
      {version:6,assignment_generation:2,previous_assignee_id:first.id,new_assignee_id:next.id,previous_status:'submitted'},
      {version:7,assignment_generation:3,previous_assignee_id:next.id,new_assignee_id:first.id,previous_status:'assigned'},
    ])
    const [statusAudit,checklistAudit] = await db.batch([
      db.prepare('SELECT version FROM team_task_audit WHERE task_id=?').bind(taskId),
      db.prepare('SELECT version FROM team_checklist_audit WHERE task_id=?').bind(taskId),
    ])
    expect([...statusAudit!.results,...checklistAudit!.results,...audit.results].map(x=>(x as { version: number }).version).sort()).toEqual([1,2,3,4,5,6,7])
    expect(await db.prepare("SELECT count(*) FROM team_task_notifications WHERE task_id=? AND kind='task_due_soon'").bind(taskId).first('count(*)')).toBe(3)
  })

  it('memulihkan tugas anggota kedaluwarsa hanya kepada mandat aktif pada event yang persis sama', async () => {
    const owner = await grant('transfer-event-owner','owner',{duration:7200})
    const manager = await grant('transfer-event-pa','assistant',{parent:owner.id,duration:6500})
    const former = await grant('transfer-event-former','event_lead',{parent:manager.id,event:'a',duration:5000})
    const receiver = await grant('transfer-event-receiver','event_lead',{parent:manager.id,event:'a',duration:2500})
    const otherEvent = await grant('transfer-event-other','event_lead',{parent:manager.id,event:'b',duration:5000})
    const taskId = await createTask(manager,former)
    await db.prepare('UPDATE mandates SET starts_at=unixepoch()-60,expires_at=unixepoch()-1 WHERE id=?').bind(former.id).run()
    expect((await tasks(manager))[0]).toMatchObject({ canTransfer:true,allowedStatuses:[] })
    expect((await options(manager,taskId)).entries.map(({mandateId})=>mandateId)).toEqual([receiver.id])
    expect((await transfer(manager,taskId,otherEvent,1)).status).toBe(409)
    expect((await transfer(manager,taskId,receiver,1,dueIn(-1))).status).toBe(409)
    expect((await transfer(manager,taskId,receiver,1,dueIn(3000))).status).toBe(409)
    expect((await transfer(manager,taskId,receiver,1,dueIn(1100))).status).toBe(204)
    expect((await tasks(receiver))[0]).toMatchObject({status:'assigned',assignmentGeneration:2,version:2})
  })

  it('menyelesaikan perlombaan pengalihan atau persetujuan tepat satu kali', async () => {
    const manager = await grant('transfer-race-owner','owner',{duration:7200})
    const first = await grant('transfer-race-first','assistant',{parent:manager.id,duration:6000})
    const next = await grant('transfer-race-next','assistant',{parent:manager.id,duration:6000})
    const third = await grant('transfer-race-third','assistant',{parent:manager.id,duration:6000})
    const taskId = await createTask(manager,first)
    const replies = await Promise.all([transfer(manager,taskId,next,1),transfer(manager,taskId,third,1)])
    expect(replies.map(({status})=>status).sort()).toEqual([204,409])
    const active = replies[0]!.ok ? next : third
    expect((await transition(active,taskId,2,'in_progress')).status).toBe(204)
    expect((await transition(active,taskId,3,'submitted')).status).toBe(204)
    const race = await Promise.all([transfer(manager,taskId,first,4),transition(manager,taskId,4,'completed')])
    expect(race.map(({status})=>status).sort()).toEqual([204,409])
    const task = (await tasks(manager))[0]!
    expect(task.version).toBe(5)
    if (task.status==='completed') {
      expect(task.canTransfer).toBe(false)
      expect((await transfer(manager,taskId,first,5)).status).toBe(409)
      expect((await request(taskPath(manager,taskId)+'/transfer-options',manager)).status).toBe(404)
    } else expect(task).toMatchObject({status:'assigned',assigneeMandateId:first.id,assignmentGeneration:3})
  })
})


it('memigrasikan notifikasi dan komentar lama tanpa mengganti ID atau status baca', async () => {
  const previous = await startAccessHarness(undefined,17)
  const oldDb = previous.database
  try {
    await oldDb.batch([
      oldDb.prepare("INSERT INTO workspaces VALUES ('upgrade','Upgrade sintetis')"),
      oldDb.prepare("INSERT INTO identities VALUES ('upgrade-root','upgrade-root@example.invalid',unixepoch()),('upgrade-staff','upgrade-staff@example.invalid',unixepoch())"),
      oldDb.prepare(`INSERT INTO mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at)
        VALUES ('upgrade-owner','upgrade-root','upgrade','owner',NULL,unixepoch(),unixepoch()+7200),
        ('upgrade-member','upgrade-staff','upgrade','assistant','upgrade-owner',unixepoch(),unixepoch()+6000)`),
      oldDb.prepare(`INSERT INTO team_tasks(id,assignee_mandate_id,created_by_mandate_id,updated_by_mandate_id,title,description,due_at,created_at)
        VALUES ('upgrade-task','upgrade-member','upgrade-owner','upgrade-owner','Tugas lama','',unixepoch()+1800,unixepoch())`),
      oldDb.prepare("UPDATE team_task_notifications SET read_at=unixepoch() WHERE task_id='upgrade-task'"),
      oldDb.prepare(`INSERT INTO team_task_notifications(task_id,assignee_mandate_id,recipient_mandate_id,recipient_subject,kind,version,created_at)
        VALUES ('upgrade-task','upgrade-member','upgrade-member','upgrade-staff','task_due_soon',0,unixepoch())`),
      oldDb.prepare(`INSERT INTO team_task_comments(id,task_id,author_mandate_id,body,created_at)
        VALUES ('upgrade-comment','upgrade-task','upgrade-owner','Riwayat lama',unixepoch())`),
      oldDb.prepare("UPDATE team_task_comment_notifications SET read_at=unixepoch() WHERE comment_id='upgrade-comment'"),
    ])
    const oldNotices = await oldDb.prepare("SELECT id,kind,version,read_at FROM team_task_notifications ORDER BY id").all()
    const oldCommentNotices = await oldDb.prepare("SELECT id,read_at FROM team_task_comment_notifications").all()
    expect(oldNotices.results).toHaveLength(2)
    const migration = await readFile(new URL('../../database/migrations/0018_team_task_transfers.sql',import.meta.url),'utf8')
    await oldDb.batch(migration.trim().split(';\n\n').map(sql=>oldDb.prepare(sql)))
    expect((await oldDb.prepare("SELECT id,kind,version,read_at FROM team_task_notifications ORDER BY id").all()).results).toEqual(oldNotices.results)
    expect((await oldDb.prepare("SELECT id,read_at FROM team_task_comment_notifications").all()).results).toEqual(oldCommentNotices.results)
    expect(await oldDb.prepare("SELECT assignment_generation FROM team_tasks WHERE id='upgrade-task'").first('assignment_generation')).toBe(1)
    expect(await oldDb.prepare("SELECT assignment_generation FROM team_task_comments WHERE id='upgrade-comment'").first('assignment_generation')).toBe(1)
    expect((await oldDb.prepare("SELECT id FROM visible_team_task_notifications").all()).results).toHaveLength(2)
    expect((await oldDb.prepare("SELECT id FROM visible_team_comment_notifications").all()).results).toHaveLength(1)
    await runScheduledTeamReminders(previous.bindings)
    expect(await oldDb.prepare("SELECT count(*) FROM team_task_notifications").first('count(*)')).toBe(2)
    expect((await oldDb.prepare('PRAGMA foreign_key_check').all()).results).toEqual([])
  } finally { await previous.runtime.dispose() }
})
