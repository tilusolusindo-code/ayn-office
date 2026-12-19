import {expect,it} from 'vitest'
import officeWorker from '../../apps/api/src/index'
import type {ExecutionContext,ScheduledController} from '@cloudflare/workers-types'
import {runScheduledPushSimulation} from '../../apps/api/src/push/service'
import {startAccessHarness} from '../support/access'

it('mendeduplikasi briefing harian dan hanya mengingatkan agenda lokal yang masih boleh dilihat',async()=>{
  const h=await startAccessHarness()
  const db=h.database
  const now=Math.floor(Date.now()/1000)
  // Pick a local day offset such that the simulation always falls around noon.
  const utcMinute=Math.floor((now%86400)/60)
  const offset=utcMinute<120?720:utcMinute>1320?-720:0
  const localMinute=(utcMinute+offset+1440)%1440
  const bindings={...h.bindings,ENABLE_DEMO:'true',ENABLE_PUSH_SIMULATION:'true'}
  const ownerDevice=crypto.randomUUID(),paDevice=crypto.randomUUID()
  async function send(device:string,payload:{id:string}) {
    writes.push({device,id:payload.id})
    return 202
  }
  const writes:{device:string;id:string}[]=[]
  const agenda=(id:string,visibility:string,workspace='sched')=>db.prepare(`INSERT INTO agenda_entries
    (workspace_id,id,owner_subject,visibility,title,location,notes,starts_at,ends_at,status,version,created_at,updated_at,updated_by)
    VALUES (?,?,?,?,'Teks sintetis', 'Lokasi simulasi','Catatan privat simulasi',?,?,'scheduled',1,?,?,?)`)
    .bind(workspace,id,'o',visibility,(now+600)*1000,(now+1200)*1000,now*1000,now*1000,'o')
  try {
    await db.batch([
      db.prepare("INSERT INTO workspaces VALUES ('sched','A'),('separate','B')"),
      db.prepare("INSERT INTO identities VALUES ('o','o@example.invalid',unixepoch()),('p','p@example.invalid',unixepoch())"),
      db.prepare(`INSERT INTO mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at) VALUES
        ('o','o','sched','owner',NULL,unixepoch()-300,unixepoch()+7200),
        ('p','p','sched','assistant','o',unixepoch()-300,unixepoch()+6500)`),
      db.prepare("INSERT INTO sessions(id_hash,subject,started_at,expires_at) VALUES (?,'o',?-3600,?+3600),(?,'p',?-3600,?+3600)")
        .bind('o'.repeat(64),now,now,'p'.repeat(64),now,now),
      db.prepare("INSERT INTO push_demo_devices(id,subject,session_id_hash,enabled_at) VALUES (?,'o',?,?-1200),(?,'p',?,?-1200)")
        .bind(ownerDevice,'o'.repeat(64),now,paDevice,'p'.repeat(64),now),
      db.prepare(`INSERT INTO push_demo_preferences(subject,access,tasks,approvals,offset_minutes,agenda,briefing,briefing_at)
        VALUES ('o',0,0,0,?,1,1,?),('p',0,0,0,?,1,1,?)`).bind(offset,localMinute-1,offset,localMinute-1),
      agenda('shared','office'),agenda('principal','principal'),agenda('linked','office'),agenda('outside','office','separate'),
      db.prepare(`INSERT INTO agenda_google_sync (workspace_id,agenda_id,subject,calendar_id,google_subject,generation,remote_id,request_meet)
        VALUES ('sched','linked','o','fake-calendar','fake-google','fake-generation','fake-remote',0)`),
    ])
    await runScheduledPushSimulation(bindings,send)
    const expected=[
      [ownerDevice,'agenda:sched:principal:1'],[ownerDevice,'agenda:sched:shared:1'],
      [paDevice,'agenda:sched:shared:1'],
    ].map(([device,event])=>[device,event])
    const rows=(await db.prepare("SELECT device_id,event_id FROM push_demo_deliveries WHERE state='accepted'").all<{device_id:string;event_id:string}>()).results
    expect(rows.filter(r=>r.event_id.startsWith('agenda:')).map(r=>[r.device_id,r.event_id]).sort()).toEqual(expected.sort())
    expect(rows.filter(r=>r.event_id.startsWith('briefing:')).map(r=>r.device_id).sort()).toEqual([ownerDevice,paDevice].sort())
    expect(writes).toHaveLength(5)
    expect(writes.every(x=>/^[a-f0-9]{32}$/.test(x.id))).toBe(true)
    await runScheduledPushSimulation(bindings,send)
    expect(writes).toHaveLength(5)

    await db.prepare("UPDATE push_demo_preferences SET quiet_start=?,quiet_end=? WHERE subject='p'").bind(localMinute-30,localMinute+30).run()
    await db.prepare("UPDATE agenda_entries SET version=2 WHERE workspace_id='sched' AND id='shared'").run()
    await runScheduledPushSimulation(bindings,send)
    expect(writes).toHaveLength(6)
    expect((await db.prepare("SELECT state FROM push_demo_deliveries WHERE device_id=? AND event_id='agenda:sched:shared:2'").bind(paDevice).first())?.state).toBe('pending')
    await db.prepare("UPDATE agenda_entries SET status='cancelled',version=3 WHERE workspace_id='sched' AND id='shared'").run()
    await runScheduledPushSimulation(bindings,send)
    expect((await db.prepare("SELECT state FROM push_demo_deliveries WHERE device_id=? AND event_id='agenda:sched:shared:2'").bind(paDevice).first())?.state).toBe('cancelled')
    // Exercise the actual exported Worker Cron entry point, with only the local transport enabled.
    await db.prepare("UPDATE agenda_entries SET version=2 WHERE workspace_id='sched' AND id='principal'").run()
    const jobs:Promise<unknown>[]=[]
    officeWorker.scheduled({cron:'*/10 * * * *',scheduledTime:Date.now()} as ScheduledController,bindings,
      {waitUntil:(job:Promise<unknown>)=>jobs.push(job)} as unknown as ExecutionContext)
    await Promise.all(jobs)
    expect((await db.prepare("SELECT receiver FROM push_demo_deliveries WHERE device_id=? AND event_id='agenda:sched:principal:2'").bind(ownerDevice).first())?.receiver).toBe('fixture')
  } finally {await h.runtime.dispose()}
},30000)
