import {createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {afterAll,beforeAll,expect,it} from 'vitest'
import {sessionCookie} from '../../apps/api/src/access/auth'
import {catalogObservationRoutes} from '../../apps/api/src/gis/catalog-observation-routes'
import {scopePostgres} from '../../apps/api/src/postgres/request-scope'
import {catalogObservationReceipt,catalogObservationResponse,catalogObservationsPath} from '../../packages/contracts/src/catalog-observation'

let db:PGlite
const owner='fixture-owner'
const pa='fixture-pa'
const lead='fixture-lead'
const other='fixture-other-owner'
const expiry=Math.floor(Date.now()/1000)+3600
const tokens:Record<string,string>={[owner]:'1',[pa]:'2',[lead]:'3',[other]:'4'}
const token=(person:string)=>tokens[person]!.repeat(64)
const workspace='office'
const outsiderWorkspace='other-office'
const period={from:'2027-01-01',toExclusive:'2027-01-02'}
const start=Date.parse('2026-12-31T17:00:00.000Z')
const end=start+86_400_000

beforeAll(async()=>{
  db=new PGlite()
  for(const name of ['0001_iam_foundation','0003_iam_lifecycle','0004_pora_events','0005_agenda',
    '0009_staging_iam_agenda_role','0011_staging_delegation_role','0018_pora_report_metadata',
    '0022_staging_request_scope','0023_staging_pora_scoped','0037_agenda_catalog_location','0040_gis_catalog_activity_counts','0046_gis_catalog_observations'])
    await db.exec(await readFile(new URL('../../database/postgres/'+name+'.sql',import.meta.url),'utf8'))
  await db.exec("INSERT INTO ayn_office.workspaces VALUES ('office','Synthetic office'),('other-office','Other office')")
  for(const subject of Object.keys(tokens)){
    await db.query('INSERT INTO ayn_office.identities VALUES ($1,$2,1)',[subject,subject+'@example.invalid'])
    await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES ($1,$2,1,$3)',
      [createHash('sha256').update(token(subject)).digest('hex'),subject,expiry])
  }
  await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at)
    VALUES ('fixture-owner-mandate','fixture-owner','office','owner',NULL,1,$1),
      ('fixture-pa-mandate','fixture-pa','office','assistant','fixture-owner-mandate',1,$1),
      ('fixture-other-owner-mandate','fixture-other-owner','other-office','owner',NULL,1,$1)`,[expiry])
  await db.exec(`
    INSERT INTO ayn_office.pora_programs(workspace_id,id,name,description,created_by_mandate_id,
      updated_by_mandate_id,created_at,updated_at) VALUES
      ('office','same-program','Local programs','','fixture-owner-mandate','fixture-owner-mandate',1,1),
      ('other-office','same-program','Separate program','','fixture-other-owner-mandate','fixture-other-owner-mandate',1,1);
  `)
  const pora=(w:string,actor:string,id:string,time:number,status:string,catalog:string|null)=>
    db.query(`INSERT INTO ayn_office.pora_events(workspace_id,id,program_id,name,description,venue,
      starts_at_ms,ends_at_ms,status,created_by_mandate_id,updated_by_mandate_id,created_at,updated_at,synthetic_location_id)
      VALUES ($1,$2,'same-program','Never-return-title','','Never-return-venue',$3,$4,$5,$6,$6,1,1,$7)`,
    [w,id,time,time+1000,status,actor+'-mandate',catalog])
  await pora(workspace,owner,'same-id',start,'active','balai-utara')
  await pora(workspace,owner,'archived',end-1,'completed','balai-utara')
  await pora(workspace,owner,'too-early',start-1,'planned','balai-utara')
  await pora(workspace,owner,'cancelled',start,'cancelled','balai-utara')
  await pora(workspace,owner,'no-catalog',start,'planned',null)
  await pora(outsiderWorkspace,other,'same-id',start,'planned','taman-selatan')
  await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,event_id,role,parent_id,starts_at,expires_at)
    VALUES ('fixture-lead-mandate','fixture-lead','office','same-id','event_lead','fixture-pa-mandate',1,$1)`,[expiry])
  const agenda=(w:string,person:string,id:string,time:number,visibility:string,status:string,catalog:string|null)=>
    db.query(`INSERT INTO ayn_office.agenda_entries(workspace_id,id,owner_subject,visibility,title,location,notes,
      starts_at,ends_at,status,version,created_at,updated_at,updated_by,synthetic_location_id)
      VALUES ($1,$2,$3,$4,'Never-return-title','Never-return-location','Never-return-notes',$5,$6,$7,1,1,1,$3,$8)`,
    [w,id,person,visibility,time,time+1000,status,catalog])
  await agenda(workspace,owner,'same-id',start,'office','scheduled','arena-utara')
  await agenda(workspace,pa,'office-two',end-1,'office','scheduled','balai-utara')
  await agenda(workspace,owner,'personal',start,'principal','scheduled','arena-utara')
  await agenda(workspace,pa,'ends-exclusive',end,'office','scheduled','arena-utara')
  await agenda(workspace,owner,'agenda-cancelled',start,'office','cancelled','arena-utara')
  await agenda(workspace,owner,'agenda-unmapped',start,'office','scheduled',null)
  await agenda(outsiderWorkspace,other,'same-id',start,'office','scheduled','taman-selatan')
  await db.exec('SET ROLE ayn_staging_iam_agenda')
},20000)
afterAll(async()=>{await db?.close()})

const origin='https://catalog-observation.example.invalid'
const env={APP_MODE:'development',ACCESS_TEAM_DOMAIN:'ayn-fixture.cloudflareaccess.com',ACCESS_AUDIENCE:'a'.repeat(64)}
const verify=async(subject?:string)=>subject&&Object.hasOwn(tokens,subject)
  ?{subject,email:subject+'@example.invalid',expiresAt:expiry}:undefined
const id='00000000-0000-4000-8000-000000000046'
const nextId='00000000-0000-4000-8000-000000000047'
const base=catalogObservationsPath(workspace,owner+'-mandate')
const current={...period,observationId:id}
const attempts:unknown[]=[]
function request(subject:string|null,opts:{url?:string;body?:unknown;raw?:string;enabled?:boolean;mode?:string;
  httpOrigin?:string;length?:string}={}){
  const app=catalogObservationRoutes(verify,()=>{attempts.push(opts);return db},opts.enabled===false?undefined:()=>true)
  const post=opts.body!==undefined||opts.raw!==undefined
  const path=opts.url??(post?base:base+'/'+id)
  const headers=new Headers()
  if(subject){
    headers.set('Cf-Access-Jwt-Assertion',subject)
    headers.set('Cookie',sessionCookie+'='+token(subject))
  }
  if(post){
    headers.set('Origin',opts.httpOrigin??origin)
    headers.set('Content-Type','application/json')
    if(opts.length)headers.set('Content-Length',opts.length)
  }
  return app.fetch(new Request(origin+path,{headers,method:post?'POST':'GET',
    body:post?opts.raw??JSON.stringify(opts.body):undefined}),{...env,APP_MODE:opts.mode??env.APP_MODE})
}

it('does not write on release-off, invalid data, cross-origin, wrong mandate, workspace, or event-only role',async()=>{
  for(const [subject,opts,status] of [
    [owner,{enabled:false,body:current},404],
    [owner,{mode:'production',body:current},404],
    [null,{body:current},401],
    [owner,{httpOrigin:'https://wrong-origin.example.invalid',body:current},403],
    [owner,{body:{...current,capturedAt:'2027-01-01T00:00:00.000Z'}},400],
    [owner,{body:{...current,toExclusive:'2027-04-01'}},400],
    [owner,{raw:' '.repeat(1200)+'{}',length:'10'},413],
  ] as const)expect((await request(subject,opts)).status).toBe(status)
  expect(attempts).toHaveLength(0)
  expect((await request(lead,{body:current,url:catalogObservationsPath(workspace,lead+'-mandate')})).status).toBe(404)
  expect((await request(other,{body:current,url:catalogObservationsPath(workspace,other+'-mandate')})).status).toBe(404)
  expect((await request(owner,{body:current,url:catalogObservationsPath(workspace,pa+'-mandate')})).status).toBe(404)
  await db.exec('RESET ROLE')
  expect((await db.query('SELECT count(*)::int AS n FROM ayn_office.gis_catalog_observations')).rows).toEqual([{n:0}])
  await db.exec('SET ROLE ayn_staging_iam_agenda')
})

it('retains immutable current-only receipts; valid retries replay, later source changes require a new observation',async()=>{
  const startedAt=Date.now()
  const first=await request(owner,{body:current})
  expect(first.status).toBe(201)
  expect(first.headers.get('cache-control')).toBe('no-store')
  const r=catalogObservationReceipt.parse(await first.json())
  expect(r).toMatchObject({status:'recorded',observation:{
    observationId:id,period,workspaceId:workspace,locationCatalog:'synthetic',
    provenance:'captured_current_rows',historicalReplay:false,
    cells:[
      {catalogId:'arena-utara',poraEvents:0,officeAgenda:1},
      {catalogId:'balai-utara',poraEvents:2,officeAgenda:1},
      {catalogId:'taman-selatan',poraEvents:0,officeAgenda:0},
    ],
  }})
  expect(Date.parse(r.observation.capturedAt)).toBeGreaterThanOrEqual(startedAt-1000)
  const readPa=await request(pa,{url:catalogObservationsPath(workspace,pa+'-mandate')+'/'+id})
  expect(catalogObservationResponse.parse(await readPa.json())).toEqual(r.observation)
  const scoped=scopePostgres(db,owner,token(owner),owner+'-mandate')
  await expect(scoped.query(`INSERT INTO ayn_office.gis_catalog_observations
    (workspace_id,id,mandate_id,from_ms,until_ms,cells) VALUES ($1,$2::uuid,$3,$4,$5,'[]')`,
  [workspace,nextId,owner+'-mandate',start,end])).rejects.toThrow('permission denied')
  await expect(scoped.query('UPDATE ayn_office.gis_catalog_observations SET captured_at=now()'))
    .rejects.toThrow('permission denied')
  await expect(scoped.query('DELETE FROM ayn_office.gis_catalog_observations')).rejects.toThrow('permission denied')

  await db.exec('RESET ROLE')
  await db.exec(`UPDATE ayn_office.agenda_entries SET status='cancelled',version=2
    WHERE workspace_id='office' AND id='same-id'`)
  await db.exec('SET ROLE ayn_staging_iam_agenda')
  const retry=await request(owner,{body:current})
  expect(retry.status).toBe(200)
  expect(catalogObservationReceipt.parse(await retry.json())).toEqual({...r,status:'replayed'})
  expect((await request(owner,{body:{...current,toExclusive:'2027-01-03'}})).status).toBe(409)
  expect((await request(pa,{body:current,url:catalogObservationsPath(workspace,pa+'-mandate')})).status).toBe(409)
  const next=await request(owner,{body:{...current,observationId:nextId}})
  expect(next.status).toBe(201)
  expect(catalogObservationReceipt.parse(await next.json())).toMatchObject({observation:{
    observationId:nextId,cells:[{officeAgenda:0},{officeAgenda:1},{officeAgenda:0}],
  }})
  expect(await (await request(owner)).json()).toEqual(r.observation)
  expect((await request(other,{url:catalogObservationsPath(outsiderWorkspace,other+'-mandate')+'/'+id})).status).toBe(404)
  await db.exec('RESET ROLE')
  expect((await db.query('SELECT count(*)::int AS n FROM ayn_office.gis_catalog_observations')).rows).toEqual([{n:2}])
  await db.query('UPDATE ayn_office.sessions SET revoked_at=2 WHERE subject=$1',[owner])
  await db.exec('SET ROLE ayn_staging_iam_agenda')
  expect((await request(owner)).status).toBe(404)
  expect((await request(owner,{body:current})).status).toBe(404)
})
