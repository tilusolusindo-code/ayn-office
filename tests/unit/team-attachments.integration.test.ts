import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { SESSION_PATH, teamAttachmentsPage, teamAttachmentMaxBytes, teamPath } from '../../packages/contracts/src/index'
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

const attachments = (actor: Actor, task: string) => taskPath(actor, task) + '/attachments'
const download = (actor: Actor, task: string, id: string, generation = 1) =>
  request(attachments(actor, task) + '/' + id + '/download?generation=' + generation, actor)
async function upload(actor: Actor, task: string, options: {
  id?: string; generation?: number; content?: BlobPart; name?: string; type?: string; requestOrigin?: string; unavailable?: boolean
} = {}) {
  const id = options.id ?? crypto.randomUUID()
  const data = new FormData()
  data.set('id', id)
  data.set('assignmentGeneration', String(options.generation ?? 1))
  data.set('file', new File([options.content ?? 'Catatan sintetis'], options.name ?? 'catatan.txt', { type: options.type ?? 'text/plain' }))
  const response = await harness.app.request(origin + attachments(actor, task), {
    method: 'POST', headers: { Origin: options.requestOrigin ?? origin, Cookie: actor.cookie, 'Cf-Access-Jwt-Assertion': actor.jwt }, body: data,
  }, options.unavailable ? { ...harness.bindings, TASK_ATTACHMENTS: undefined } : harness.bindings)
  return { id, response }
}
async function page(actor: Actor, task: string) {
  const response = await request(attachments(actor, task), actor)
  expect(response.status, await response.clone().text()).toBe(200)
  return teamAttachmentsPage.parse(await response.json())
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

describe('Lampiran privat Team Office (D1 + R2 simulator)', () => {
  it('membatasi akses, mempertahankan riwayat pada pengalihan, dan mencatat audit download pada generasi sekarang', async () => {
    const manager = await grant('attachment-owner','owner',{ duration:7200 })
    const first = await grant('attachment-first','assistant',{ parent:manager.id,duration:6000 })
    const next = await grant('attachment-next','assistant',{ parent:manager.id,duration:6000 })
    const other = await grant('attachment-other','owner',{workspace:'other',duration:7200})
    const independent = await grant('attachment-first','assistant',{workspace:'other',parent:other.id,duration:6000})
    const task = await createTask(manager,first)
    expect(await page(manager,task)).toEqual({canUpload:true,assignmentGeneration:1,entries:[]})
    expect((await request(attachments(first,task))).status).toBe(401)
    expect((await upload(first,task,{requestOrigin:'https://foreign.example.invalid'})).response.status).toBe(403)
    expect((await upload(independent,task)).response.status).toBe(404)
    const {id,response} = await upload(first,task,{name:'Bukti kegiatan.txt'})
    expect(response.status,await response.clone().text()).toBe(201)
    const list = await page(manager,task)
    expect(list.entries[0]).toMatchObject({id,name:'Bukti kegiatan.txt',authorEmail:testEmail('attachment-first'),assignmentGeneration:1})
    expect(JSON.stringify(list)).not.toMatch(/object_key|digest/)
    expect((await upload(first,task,{id,name:'Bukti kegiatan.txt'})).response.status).toBe(200)
    expect((await upload(first,task,{id,name:'Bukti kegiatan.txt',content:'changed'})).response.status).toBe(409)
    expect((await request(attachments(next,task),next)).status).toBe(404)
    expect((await download(independent,task,id)).status).toBe(404)
    const file = await download(manager,task,id)
    expect(file.status,await file.clone().text()).toBe(200)
    expect(file.headers.get('content-disposition')).toContain("filename*=UTF-8''Bukti%20kegiatan.txt")
    expect(file.headers.get('cache-control')).toBe('no-store')
    expect(file.headers.get('x-content-type-options')).toBe('nosniff')
    expect(file.headers.get('content-type')).toBe('application/octet-stream')
    expect(await file.text()).toBe('Catatan sintetis')
    const transfer = await request(taskPath(manager,task) + '/transfer',manager,'POST',{
      version:1,newAssigneeMandateId:next.id,dueAt:dueIn(1200),reason:'Pengalihan sintetis',
    })
    expect(transfer.status,await transfer.clone().text()).toBe(204)
    expect((await download(first,task,id,2)).status).toBe(404)
    expect((await upload(first,task,{generation:2})).response.status).toBe(404)
    expect((await download(manager,task,id,1)).status).toBe(409)
    expect((await upload(next,task,{generation:1})).response.status).toBe(409)
    expect(await page(next,task)).toMatchObject({assignmentGeneration:2,entries:[{id,assignmentGeneration:1}]})
    expect(await (await download(next,task,id,2)).text()).toBe('Catatan sintetis')
    const audits = await db.prepare('SELECT action, assignment_generation, actor_mandate_id FROM team_task_attachment_audit WHERE task_id = ? ORDER BY id').bind(task).all()
    expect(audits.results).toEqual([
      {action:'uploaded',assignment_generation:1,actor_mandate_id:first.id},
      {action:'downloaded',assignment_generation:1,actor_mandate_id:manager.id},
      {action:'downloaded',assignment_generation:2,actor_mandate_id:next.id},
    ])
    expect((await request(taskPath(next,task),next,'PATCH',{version:2,status:'in_progress'})).status).toBe(204)
    expect((await request(taskPath(next,task),next,'PATCH',{version:3,status:'submitted'})).status).toBe(204)
    expect((await request(taskPath(manager,task),manager,'PATCH',{version:4,status:'completed'})).status).toBe(204)
    expect((await page(next,task)).canUpload).toBe(false)
    expect((await upload(manager,task,{generation:2})).response.status).toBe(409)
    expect((await download(next,task,id,2)).status).toBe(200)
  })

  it('menolak tipe, signature, nama, ukuran, dan storage yang tidak tersedia; menjaga limit atomik', async () => {
    const manager = await grant('attachment-limit-owner','owner',{duration:7200})
    const member = await grant('attachment-limit-member','assistant',{parent:manager.id,duration:6000})
    const task = await createTask(manager,member)
    expect((await upload(member,task,{name:'file.svg',type:'image/svg+xml',content:'<svg/>'})).response.status).toBe(400)
    expect((await upload(member,task,{name:'file.pdf',type:'application/pdf',content:'not pdf'})).response.status).toBe(400)
    expect((await upload(member,task,{name:'file.txt',content:new Uint8Array([0,1,2])})).response.status).toBe(400)
    expect((await upload(member,task,{name:'file.exe'})).response.status).toBe(400)
    expect((await upload(member,task,{content:''})).response.status).toBe(400)
    expect((await upload(member,task,{content:new Uint8Array(teamAttachmentMaxBytes + 1)})).response.status).toBe(413)
    expect((await upload(member,task,{unavailable:true})).response.status).toBe(503)
    const pdf = await upload(manager,task,{name:'file.pdf',type:'application/pdf',content:'%PDF-1.4\n%%EOF'})
    expect(pdf.response.status).toBe(201)
    for (let index = 0; index < 8; index++) expect((await upload(member,task)).response.status).toBe(201)
    const competing = await Promise.all([upload(member,task),upload(manager,task)])
    expect(competing.map(({response}) => response.status).sort()).toEqual([201,409])
    expect(await page(member,task)).toMatchObject({canUpload:false,entries:expect.any(Array)})
    expect((await page(member,task)).entries).toHaveLength(10)
    const stored = await db.prepare('SELECT object_key FROM team_task_attachments WHERE id=?').bind(pdf.id).first<{object_key:string}>()
    expect(stored?.object_key).toBeTruthy()
    await harness.bindings.TASK_ATTACHMENTS.put(stored!.object_key,new TextEncoder().encode('x'.repeat('%PDF-1.4\n%%EOF'.length)))
    expect((await download(member,task,pdf.id)).status).toBe(503)
    expect(await db.prepare("SELECT count(*) AS n FROM team_task_attachment_audit WHERE attachment_id=? AND action='downloaded'").bind(pdf.id).first('n')).toBe(0)
    // Revoked recipient loses access; manager retains historical read only.
    await db.prepare('UPDATE mandates SET revoked_at=unixepoch() WHERE id=?').bind(member.id).run()
    expect((await request(attachments(member,task),member)).status).toBe(404)
    expect((await page(manager,task)).canUpload).toBe(false)
  })
  it('mengunci akses ulang setelah penyimpanan atau pembacaan objek dan memutus layanan pada production', async () => {
    const manager = await grant('attachment-race-owner','owner',{duration:7200})
    const member = await grant('attachment-race-member','assistant',{parent:manager.id,duration:6000})
    const next = await grant('attachment-race-next','assistant',{parent:manager.id,duration:6000})
    const task = await createTask(manager,member)
    const fileId = crypto.randomUUID()
    const duplicated = await Promise.all([upload(member,task,{id:fileId}),upload(member,task,{id:fileId})])
    expect(duplicated.map(({response}) => response.status).sort()).toEqual([200,201])
    const bucket = harness.bindings.TASK_ATTACHMENTS
    const downloadPath = attachments(member, task) + '/' + fileId + '/download?generation=1'
    const headers = { Cookie:member.cookie,'Cf-Access-Jwt-Assertion':member.jwt }
    const production = await harness.app.request(origin + downloadPath, { headers }, {...harness.bindings,APP_MODE:'production'})
    expect(production.status).toBe(503)
    const otherTask = await createTask(manager,member)
    expect((await download(member,otherTask,fileId)).status).toBe(404)
    const raced = await harness.app.request(origin + downloadPath, { headers }, {
      ...harness.bindings,
      TASK_ATTACHMENTS: {
        put: bucket.put, delete: bucket.delete,
        async get(key: string) {
          const object = await bucket.get(key)
          const changed = await request(taskPath(manager,task) + '/transfer',manager,'POST',{
            version:1,newAssigneeMandateId:next.id,dueAt:dueIn(1200),reason:'Perubahan selama download',
          })
          expect(changed.status).toBe(204)
          return object
        },
      },
    })
    expect(raced.status).toBe(404)
    expect((await download(next,task,fileId,2)).status).toBe(200)
    const data = new FormData()
    data.set('id',crypto.randomUUID())
    data.set('assignmentGeneration','1')
    data.set('file',new File(['Race'],'race.txt',{type:'text/plain'}))
    const result = await harness.app.request(origin + attachments(member,otherTask), {
      method:'POST',headers:{...headers,Origin:origin},body:data,
    }, {...harness.bindings,TASK_ATTACHMENTS:{
      get:bucket.get,delete:bucket.delete,
      async put(key:string, bytes:ArrayBuffer) {
        await bucket.put(key,bytes)
        await db.prepare('UPDATE mandates SET revoked_at=unixepoch() WHERE id=?').bind(member.id).run()
      },
    }})
    expect(result.status).toBe(404)
    expect((await page(manager,otherTask)).entries).toEqual([])
    expect(await db.prepare('SELECT count(*) AS n FROM team_task_attachments WHERE task_id=?').bind(otherTask).first('n')).toBe(0)
    const listed = await bucket.list()
    const committed = await db.prepare('SELECT count(*) AS n FROM team_task_attachments').first('n')
    expect(listed.objects).toHaveLength(Number(committed))
  })

})
