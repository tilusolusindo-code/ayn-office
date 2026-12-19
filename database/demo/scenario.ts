import type { D1Database } from '@cloudflare/workers-types'

export const workspace='ayn-demo-v07'
export const batch='ayn-v07-internal-synthetic-1'
const origin='ayn-synthetic-v1'
const objectKey='demo-recovery/'+batch+'/fixture.txt'
const objectText='AYN Office · Objek latihan pemulihan sintetis v1.\n'
const users=['ayn-demo-owner','ayn-demo-pa'] as const
const ids={agenda:'1e9a34b0-0001-4000-a001-000000000001',task:'1e9a34b0-0001-4000-a001-000000000002',
  program:'1e9a34b0-0001-4000-a001-000000000003',event:'1e9a34b0-0001-4000-a001-000000000004',
  cms:'1e9a34b0-0001-4000-a001-000000000005',card:'1e9a34b0-0001-4000-a001-000000000006'}
const mandOwner='ayn-demo-mandate-owner',mandPa='ayn-demo-mandate-pa'
interface Bucket {
  get(key:string):Promise<{size:number;text():Promise<string>}|null>
  put(key:string,value:string,options:{httpMetadata:{contentType:string}}):Promise<unknown>
  delete(key:string):Promise<unknown>
}
type RowValues=readonly (string|number|null)[]
type Spec={db:string;id:string;count:number;columns:string;rows:RowValues[];filter:string;args:RowValues}

const from=(epoch:number):Spec[]=>[
  {db:'workspaces',id:'workspace',count:1,columns:'id,name',rows:[[workspace,'AYN Office · Workspace sintetis']],filter:'id=?',args:[workspace]},
  {db:'identities',id:'identitas',count:2,columns:'subject,email,created_at',rows:users.map(x=>[x,x+'@example.invalid',epoch]),
    filter:'subject IN (?,?) OR email IN (?,?)',args:[...users,...users.map(x=>x+'@example.invalid')]},
  {db:'mandates',id:'mandat',count:2,columns:'id,subject,workspace_id,role,parent_id,starts_at,expires_at,revoked_at',
    rows:[[mandOwner,users[0],workspace,'owner',null,epoch,epoch+604800,null],[mandPa,users[1],workspace,'assistant',mandOwner,epoch,epoch+604800,null]],
    filter:'workspace_id=? OR id IN (?,?) OR subject IN (?,?)',args:[workspace,mandOwner,mandPa,...users]},
  {db:'agenda_entries',id:'agenda',count:1,columns:'workspace_id,id,owner_subject,visibility,title,location,notes,starts_at,ends_at,status,version,created_at,updated_at,updated_by',
    rows:[[workspace,ids.agenda,users[0],'office','Briefing sintetis','Ruang latihan','Tidak memuat data asli',(epoch+3600)*1000,(epoch+5400)*1000,'scheduled',1,epoch,epoch,users[0]]],
    filter:'workspace_id=?',args:[workspace]},
  {db:'team_tasks',id:'tugas',count:1,columns:'id,assignee_mandate_id,created_by_mandate_id,updated_by_mandate_id,title,description,due_at,status,version,created_at',
    rows:[[ids.task,mandPa,mandOwner,mandOwner,'Susun briefing sintetis','Tugas untuk latihan pemulihan',epoch+7200,'assigned',1,epoch]],
    filter:'id=? OR assignee_mandate_id IN (?,?) OR created_by_mandate_id IN (?,?)',args:[ids.task,mandOwner,mandPa,mandOwner,mandPa]},
  {db:'pora_programs',id:'program',count:1,columns:'workspace_id,id,name,description,status,version,created_by_mandate_id,updated_by_mandate_id,created_at,updated_at',
    rows:[[workspace,ids.program,'Program sintetis','Simulasi AYN','planned',1,mandOwner,mandOwner,epoch,epoch]],filter:'workspace_id=?',args:[workspace]},
  {db:'pora_events',id:'event',count:1,columns:'workspace_id,id,program_id,name,description,venue,starts_at_ms,ends_at_ms,status,version,created_by_mandate_id,updated_by_mandate_id,created_at,updated_at',
    rows:[[workspace,ids.event,ids.program,'Event sintetis','Latihan kepanitiaan','Lokasi simulasi',(epoch+86400)*1000,(epoch+90000)*1000,'planned',1,mandOwner,mandOwner,epoch,epoch]],
    filter:'workspace_id=?',args:[workspace]},
  {db:'cms_draft_revisions',id:'draf',count:1,columns:'workspace_id,id,version,slug,title,content,status,reason,actor_mandate_id,created_at',
    rows:[[workspace,ids.cms,1,'berita-latihan','Draf sintetis','Teks demo privat. Tidak diterbitkan.','draft',null,mandPa,epoch]],filter:'workspace_id=?',args:[workspace]},
  {db:'commerce_demo_gifts',id:'gift',count:1,columns:'workspace_id,id,credits,actor_mandate_id,created_at',
    rows:[[workspace,ids.card,50,mandOwner,epoch]],filter:'workspace_id=?',args:[workspace]},
]
const dependentAudits=[
  ['agenda_audit','workspace_id=?',[workspace]],
  ['team_task_audit','task_id=?',[ids.task]],
  ['pora_event_audit','workspace_id=?',[workspace]],
  ['pora_program_audit','workspace_id=?',[workspace]],
  ['access_events','workspace_id=?',[workspace]],
] as const
const snapshotVersion=1
type Snapshot={schema:1;seedBatchId:string;workspace:string;epoch:number;rows:Record<string,RowValues[]>;fixture:string}
type Found={epoch:number;workspace_id:string;origin:string}
const expression=(cols:string)=>cols.split(',').map(()=>'?').join(',')
const sorted=(rows:RowValues[])=>rows.map(row=>JSON.stringify(row)).sort()
const rowsObject=(spec:Spec[])=>Object.fromEntries(spec.map(t=>[t.id,t.rows]))
const snapshotFor=(epoch:number):Snapshot=>({schema:snapshotVersion,seedBatchId:batch,workspace,epoch,rows:rowsObject(from(epoch)),fixture:objectText})
const auditSql="INSERT INTO demo_operator_audit (seed_batch_id,action,occurred_at) VALUES (?,?,unixepoch())"

export const demoPlan=()=>({workspace,seedBatchId:batch,origin,tables:Object.fromEntries(from(1).map(t=>[t.id,t.count])),
  fixtureObjects:1,credentials:0})

export function demoScenario(db:D1Database,bucket:Bucket) {
  async function registry() {
    const state=await db.prepare('SELECT workspace_id,origin,epoch FROM demo_seed_registry WHERE seed_batch_id=?').bind(batch).first<Found>()
    if (state&&(state.workspace_id!==workspace||state.origin!==origin)) throw new Error('Metadata batch tidak sesuai.')
    return state
  }
  async function projection(epoch:number) {
    const spec=from(epoch)
    const selections=await db.batch(spec.map(x=>db.prepare(`SELECT ${x.columns} FROM ${x.db} WHERE ${x.filter}`).bind(...x.args)))
    const rows=Object.fromEntries(spec.map((x,i)=>[x.id,(selections[i]?.results??[]).map(row=>x.columns.split(',').map(col=>(row as Record<string,RowValues[number]>)[col]??null))]))
    return {rows,consistent:spec.every(x=>JSON.stringify(sorted(rows[x.id]??[]))===JSON.stringify(sorted(x.rows)))}
  }
  async function objectState() {
    const object=await bucket.get(objectKey)
    if (!object) return 'missing'
    if (object.size>4096) return 'conflict'
    return await object.text()===objectText?'matches':'conflict'
  }
  async function verifyAudit() {
    const counts=await db.batch(dependentAudits.map(([table,where,args])=>db.prepare(`SELECT count(*) AS n FROM ${table} WHERE ${where}`).bind(...args)))
    return counts.every(r=>(r.results[0] as {n:number}|undefined)?.n===1)
  }
  async function seed(epoch:number,source:'seed'|'restore'='seed') {
    if (!Number.isSafeInteger(epoch)||epoch<1||epoch>4_102_444_800) throw new Error('Waktu seed tidak valid.')
    const existing=await registry()
    if (existing) {
      if (source==='restore'&&existing.epoch!==epoch) throw new Error('Target sudah memuat batch bertanggal lain.')
      if (!(await projection(existing.epoch)).consistent||!await verifyAudit()) throw new Error('Data demo telah berubah; tidak ditimpa.')
    }
    const object=await objectState()
    if (object==='conflict'||(!existing&&object!=='missing')) throw new Error('Objek sudah ada tanpa kepemilikan batch yang sesuai.')
    if (!existing) {
      const rows=await projection(epoch)
      if (Object.values(rows.rows).some(values=>values.length>0)) throw new Error('ID demo bentrok; tidak ada perubahan.')
      const inserts=from(epoch).flatMap(s=>s.rows.map(row=>db.prepare(`INSERT INTO ${s.db}(${s.columns}) VALUES (${expression(s.columns)})`).bind(...row)))
      await db.batch([
        db.prepare('INSERT INTO demo_seed_registry (seed_batch_id,workspace_id,origin,epoch) VALUES (?,?,?,?)').bind(batch,workspace,origin,epoch),
        ...inserts,
        db.prepare(auditSql).bind(batch,source),
      ])
    } else if (object==='matches') return {state:'unchanged',workspace}
    // Repeating the operator command repairs a missing fixture without duplicating SQL rows.
    await bucket.put(objectKey,objectText,{httpMetadata:{contentType:'text/plain; charset=utf-8'}})
    if (await objectState()!=='matches') throw new Error('Fixture gagal diverifikasi; jalankan seed ulang untuk pemulihan.')
    return {state:existing?'fixture_repaired':source==='seed'?'seeded':'restored',workspace}
  }
  async function backup():Promise<Snapshot> {
    const existing=await registry()
    if (!existing) throw new Error('Belum ada batch sintetis.')
    const {rows,consistent}=await projection(existing.epoch)
    if (!consistent||!await verifyAudit()||await objectState()!=='matches') throw new Error('Backup menolak data berubah atau objek yang hilang.')
    const ordered=Object.fromEntries(from(existing.epoch).map(x=>[x.id,x.rows.map(row=>rows[x.id]?.find(found=>JSON.stringify(found)===JSON.stringify(row))??[])]))
    return {...snapshotFor(existing.epoch),rows:ordered}
  }
  return {
    seed,
    backup,
    async status() {
      const existing=await registry()
      return {workspace,seedBatchId:batch,state:existing
        ? (await projection(existing.epoch)).consistent&&await verifyAudit()?await objectState()==='matches'?'ready':'fixture_missing_or_changed':'changed'
        : 'not_seeded'}
    },
    async restore(raw:unknown) {
      const epoch=(raw as Partial<Snapshot>|null)?.epoch
      if (typeof epoch!=='number'||!Number.isSafeInteger(epoch)) throw new Error('Snapshot latihan tidak cocok.')
      const expected=snapshotFor(epoch)
      if (JSON.stringify(raw)!==JSON.stringify(expected)) throw new Error('Hanya snapshot sintetis bawaan tanpa perubahan yang diterima.')
      return seed(epoch,'restore')
    },
    async clean() {
      const existing=await registry()
      if (!existing) return {state:'not_seeded',workspace}
      if (!(await projection(existing.epoch)).consistent||!await verifyAudit()) throw new Error('Batch telah berubah; cleanup ditolak.')
      const object=await objectState()
      if (object==='conflict') throw new Error('Isi objek tidak cocok; cleanup ditolak.')
      const scope=from(existing.epoch)
      const del=(table:string,where:string,args:RowValues)=>db.prepare(`DELETE FROM ${table} WHERE ${where}`).bind(...args)
      const before=dependentAudits.filter(([table])=>table!=='access_events').map(([table,where,args])=>del(table,where,args))
      const deleteData=[...scope].reverse().flatMap(t=>[
        del(t.db,t.filter,t.args),...(t.db==='pora_events'?[del('access_events','workspace_id=?',[workspace])]:[]),
      ])
      // R2 is removed first: if D1 rollback is needed, seed repairs the missing fixture.
      if (object==='matches') await bucket.delete(objectKey)
      try {
        await db.batch([...before,...deleteData,
          db.prepare('DELETE FROM demo_seed_registry WHERE seed_batch_id=? AND workspace_id=?').bind(batch,workspace),
          db.prepare(auditSql).bind(batch,'clean'),
        ])
      } catch {
        if (object==='matches'&&await objectState()==='missing') {
          await bucket.put(objectKey,objectText,{httpMetadata:{contentType:'text/plain; charset=utf-8'}})
        }
        throw new Error('Cleanup D1 ditolak karena ada relasi di luar seed. Data demo tidak dihapus.')
      }
      return {state:'cleaned',workspace}
    },
  }
}
