import {createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {afterAll,beforeAll,expect,it} from 'vitest'
import {sessionCookie} from '../../apps/api/src/access/auth'
import {catalogGisRoutes} from '../../apps/api/src/gis/catalog-gis-routes'
import {catalogGisPath,catalogGisResponse} from '../../packages/contracts/src/catalog-gis'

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
    '0022_staging_request_scope','0023_staging_pora_scoped','0037_agenda_catalog_location','0040_gis_catalog_activity_counts'])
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

const origin='https://ayn-catalog-runtime.example.invalid'
const env={APP_MODE:'development',ACCESS_TEAM_DOMAIN:'ayn-fixture.cloudflareaccess.com',ACCESS_AUDIENCE:'a'.repeat(64)}
const verify=async(subject?:string)=>subject&&Object.hasOwn(tokens,subject)
  ?{subject,email:subject+'@example.invalid',expiresAt:expiry}:undefined
let opened=0
const routes=(enabled:boolean)=>catalogGisRoutes(verify,()=>{opened++;return db},enabled?()=>true:undefined)
const defaultPath=(w:string,person:string)=>
  catalogGisPath(w,person+'-mandate')+'?'+new URLSearchParams(period)
function request(subject:string|null,opts:{path?:string;enabled?:boolean;mode?:string}={}){
  const app=routes(opts.enabled!==false)
  const url=new URL(opts.path??defaultPath(workspace,owner),origin)
  const headers=new Headers()
  if(subject){
    headers.set('Cf-Access-Jwt-Assertion',subject)
    headers.set('Cookie',sessionCookie+'='+token(subject))
  }
  return app.fetch(new Request(url,{headers}),{...env,APP_MODE:opts.mode??env.APP_MODE})
}

it('reads real catalog-associated source tables using separate counts and half-open WIB, excluding private data',async()=>{
  const response=await request(owner)
  expect(response.status).toBe(200)
  expect(response.headers.get('cache-control')).toBe('no-store')
  const aggregate=catalogGisResponse.parse(await response.json())
  expect(aggregate).toEqual({
    metric:'catalog_activity_starts',locationCatalog:'synthetic',coverage:'current_rows_with_catalog_location',
    timezone:'Asia/Jakarta',period,workspaceId:workspace,cells:[
      {catalogId:'arena-utara',poraEvents:0,officeAgenda:1},
      {catalogId:'balai-utara',poraEvents:2,officeAgenda:1},
      {catalogId:'taman-selatan',poraEvents:0,officeAgenda:0},
    ],
  })
  expect(await (await request(pa,{path:defaultPath(workspace,pa)})).json()).toEqual(aggregate)
  const across=catalogGisResponse.parse(await (await request(other,{path:defaultPath(outsiderWorkspace,other)})).json())
  expect(across.cells).toMatchObject([
    {catalogId:'arena-utara',poraEvents:0,officeAgenda:0},
    {catalogId:'balai-utara',poraEvents:0,officeAgenda:0},
    {catalogId:'taman-selatan',poraEvents:1,officeAgenda:1},
  ])
  expect(JSON.stringify(aggregate)).not.toContain('Never-return')
})

it('is release-off by default, fails closed on actor, scope, release and malformed period, and cannot read without scoped token',async()=>{
  const baseline=opened
  expect((await request(owner,{enabled:false})).status).toBe(404)
  expect((await request(owner,{mode:'production'})).status).toBe(404)
  expect((await request(owner,{mode:'preview'})).status).toBe(404)
  expect((await request(null)).status).toBe(401)
  expect((await request(owner,{path:defaultPath(workspace,owner)+'&from=2027-01-01'})).status).toBe(400)
  expect((await request(owner,{path:catalogGisPath(workspace,owner+'-mandate')+'?from=2027-01-01&toExclusive=2027-03-01'}))
    .status).toBe(400)
  expect(opened).toBe(baseline)
  expect((await request(lead,{path:defaultPath(workspace,lead)})).status).toBe(404)
  expect((await request(owner,{path:defaultPath(workspace,pa)})).status).toBe(404)
  expect((await request(other,{path:defaultPath(workspace,other)})).status).toBe(404)
  const {rows}=await db.query('SELECT * FROM ayn_office.gis_catalog_activity_counts($1,$2,$3,$4,$5)',
    [workspace,owner+'-mandate',owner+'@example.invalid',start,end])
  expect(rows).toEqual([])
  await db.exec('RESET ROLE')
  await db.query('UPDATE ayn_office.sessions SET revoked_at=2 WHERE subject=$1',[owner])
  await db.exec('SET ROLE ayn_staging_iam_agenda')
  expect((await request(owner)).status).toBe(404)
})
