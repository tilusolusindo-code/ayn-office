import {createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {afterAll,beforeAll,expect,it} from 'vitest'
import {sessionCookie} from '../../apps/api/src/access/auth'
import {campaignRuntimeReconciliationRoutes} from '../../apps/api/src/campaign/campaign-reconciliation-runtime-routes'
import {scopePostgres} from '../../apps/api/src/postgres/request-scope'
import {runtimeCampaignReconciliationPath,runtimeCampaignReconciliationResponse}
  from '../../packages/contracts/src/campaign-reconciliation-runtime'

let db:PGlite
const owner='fixture-owner'
const pa='fixture-pa'
const lead='fixture-lead'
const sibling='fixture-sibling'
const outsider='fixture-outsider'
const credentials:Record<string,string>={[owner]:'1',[pa]:'2',[lead]:'3',[sibling]:'4',[outsider]:'5'}
const token=(subject:string)=>credentials[subject]!.repeat(64)
const expiry=Math.floor(Date.now()/1000)+3600
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0')
const campaign=id(100)
const workspace='office'
const start=Date.parse('2026-12-09T17:00:00.000Z')
const until=start+86_400_000
const actual=until+86_400_000
const params={from:'2026-12-10',toExclusive:'2026-12-11'}

beforeAll(async()=>{
  db=new PGlite()
  for(const name of ['0001_iam_foundation','0003_iam_lifecycle','0005_agenda','0009_staging_iam_agenda_role','0038_campaign_register_runtime'])
    await db.exec(await readFile(new URL('../../database/postgres/'+name+'.sql',import.meta.url),'utf8'))
  await db.exec(`INSERT INTO ayn_office.workspaces VALUES ('office','Office'),('other','Other');
    INSERT INTO ayn_office.access_events VALUES ('office','exact-event','Event'),('office','other-event','Different'),
      ('other','exact-event','Other office event')`)
  for(const subject of Object.keys(credentials)){
    await db.query('INSERT INTO ayn_office.identities VALUES ($1,$2,1)',[subject,subject+'@example.invalid'])
    await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES ($1,$2,1,$3)',
      [createHash('sha256').update(token(subject)).digest('hex'),subject,expiry])
  }
  await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,event_id,role,parent_id,starts_at,expires_at)
    VALUES ('fixture-owner-mandate','fixture-owner','office',NULL,'owner',NULL,1,$1),
      ('fixture-pa-mandate','fixture-pa','office',NULL,'assistant','fixture-owner-mandate',1,$1),
      ('fixture-lead-mandate','fixture-lead','office','exact-event','event_lead','fixture-pa-mandate',1,$1),
      ('fixture-sibling-mandate','fixture-sibling','office','other-event','event_lead','fixture-pa-mandate',1,$1),
      ('fixture-outsider-mandate','fixture-outsider','other',NULL,'owner',NULL,1,$1)`,[expiry])
  await db.exec('SET ROLE ayn_staging_iam_agenda')
  for(const [person,w] of [[owner,workspace],[outsider,'other']] as const) {
    const scoped=scopePostgres(db,person,token(person),person+'-mandate')
    const created=await scoped.query('SELECT ayn_office.staging_create_campaign($1,$2::uuid,$3,$4) AS status',
      [w,campaign,'exact-event','Never-return-campaign'])
    expect(created.rows).toEqual([{status:'recorded'}])
  }
  const scoped=scopePostgres(db,lead,token(lead),lead+'-mandate')
  const creations=await scoped.query(`SELECT outcome.status FROM generate_series(1,22) n
    CROSS JOIN LATERAL ayn_office.staging_change_campaign_plan($1,$2::uuid,
      ('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,
      ('00000000-0000-4000-8000-'||lpad((n+1000)::text,12,'0'))::uuid,
      'create',0,'visit','Never-return-title',$3::bigint+n*1000,$3::bigint+n*1000+500,NULL,NULL) outcome`,[workspace,campaign,start])
  expect(creations.rows).toEqual(Array.from({length:22},()=>({status:'recorded'})))
  for(const [n,command,at] of [[1,'complete',actual],[2,'cancel',null]] as const) {
    const {rows}=await scoped.query(`SELECT status FROM ayn_office.staging_change_campaign_plan($1,$2::uuid,$3::uuid,$4::uuid,
      $5,1,NULL,NULL,NULL,NULL,$6::bigint,NULL)`,[workspace,campaign,id(n),id(n+2000),command,at])
    expect(rows).toEqual([{status:'recorded'}])
  }
  for(const [n,at] of [[92,start-1],[93,until]] as const) {
    const {rows}=await scoped.query(`SELECT status FROM ayn_office.staging_change_campaign_plan($1,$2::uuid,$3::uuid,$4::uuid,
      'create',0,'visit','Never-return-title',$5::bigint,$5::bigint+500,NULL,NULL)`,[workspace,campaign,id(n),id(n+2000),at])
    expect(rows).toEqual([{status:'recorded'}])
  }
  // Simulate out-of-band imported plan with absent create lineage. Runtime role
  // cannot make this row: 0038 permits only scoped, append-only mutators.
  await db.exec('RESET ROLE')
  await db.query(`INSERT INTO ayn_office.campaign_register_plans VALUES
    ($1,$2::uuid,$3::uuid,'activity','Never-return-title',$4::bigint,$4::bigint+500)`,
  [workspace,campaign,id(90),start])
  await db.exec('SET ROLE ayn_staging_iam_agenda')
},20000)
afterAll(async()=>{await db?.close()})

const origin='https://ayn-reconciliation-runtime.example.invalid'
const env={APP_MODE:'development',ACCESS_TEAM_DOMAIN:'ayn-fixture.cloudflareaccess.com',ACCESS_AUDIENCE:'a'.repeat(64)}
const verify=async(subject?:string)=>subject&&Object.hasOwn(credentials,subject)
  ?{subject,email:subject+'@example.invalid',expiresAt:expiry}:undefined
const route=(w:string,m:string)=>runtimeCampaignReconciliationPath(w,m+'-mandate',campaign)
let opened=0
function request(subject:string|null,opts:{url?:string;enabled?:boolean;mode?:string;method?:string}={}){
  const app=campaignRuntimeReconciliationRoutes(verify,()=>{opened++;return db},opts.enabled===false?undefined:()=>true)
  const url=new URL(opts.url??route(workspace,owner)+'?'+new URLSearchParams(params),origin)
  const headers=new Headers()
  if(subject){
    headers.set('Cf-Access-Jwt-Assertion',subject)
    headers.set('Cookie',sessionCookie+'='+token(subject))
  }
  return app.fetch(new Request(url,{headers,method:opts.method}),{...env,APP_MODE:opts.mode??env.APP_MODE})
}

it('reconciles the uncapped planned-start WIB cohort and exposes only matching source timing and status',async()=>{
  const response=await request(owner)
  expect(response.status).toBe(200)
  expect(response.headers.get('cache-control')).toBe('no-store')
  expect(runtimeCampaignReconciliationResponse.parse(await response.json())).toMatchObject({
    timezone:'Asia/Jakarta',period:params,basis:'planned_start',dataQuality:'inconsistent_sources',
    counts:{scheduled:23,open:20,completed:1,cancelled:1,inconsistent:1},source:null,
  })
  const raw=await (await request(lead,{url:route(workspace,lead)+'?'+new URLSearchParams({...params,entryId:id(1)})})).json()
  const drill=runtimeCampaignReconciliationResponse.parse(raw)
  expect(drill.source).toEqual({entryId:id(1),kind:'visit',state:'completed',
    plannedAt:new Date(start+1000).toISOString(),plannedEndsAt:new Date(start+1500).toISOString(),
    actualAt:new Date(actual).toISOString()})
  expect(JSON.stringify(raw)).not.toContain('Never-return')
  const issue=await request(pa,{url:route(workspace,pa)+'?'+new URLSearchParams({...params,kind:'activity',entryId:id(90)})})
  expect(runtimeCampaignReconciliationResponse.parse(await issue.json())).toMatchObject({
    counts:{scheduled:1,inconsistent:1},source:{state:'inconsistent',actualAt:null},
  })
  const empty=await request(outsider,{url:route('other',outsider)+'?'+new URLSearchParams(params)})
  expect(runtimeCampaignReconciliationResponse.parse(await empty.json())).toMatchObject({
    dataQuality:'classified',counts:{scheduled:0,completed:0},source:null,
  })
})

it('does not disclose counts or source under wrong event/workspace/session, or write from the GET candidate',async()=>{
  const baseline=opened
  expect((await request(owner,{enabled:false})).status).toBe(404)
  expect((await request(owner,{mode:'production'})).status).toBe(404)
  expect((await request(null)).status).toBe(401)
  expect((await request(owner,{method:'POST'})).status).toBe(404)
  expect(opened).toBe(baseline)
  for(const [subject,activeMandate,w,q] of [
    [sibling,sibling,workspace,params],
    [lead,owner,workspace,params],
    [outsider,outsider,workspace,params],
    [owner,owner,workspace,{...params,entryId:id(92)}],
    [owner,owner,workspace,{...params,entryId:id(1),kind:'activity'}],
  ] as const){
    const denied=await request(subject,{url:route(w,activeMandate)+'?'+new URLSearchParams(q)})
    expect(denied.status).toBe(404)
    expect(await denied.json()).toEqual({error:{code:'not_found'}})
  }
  expect((await request(owner,{url:route(workspace,owner)+'?from=2026-12-10&toExclusive=2027-12-10'})).status).toBe(400)
  await db.exec('RESET ROLE')
  expect((await db.query('SELECT count(*)::int AS n FROM ayn_office.campaign_register_audit')).rows).toEqual([{n:26}])
  await db.query('UPDATE ayn_office.sessions SET revoked_at=2 WHERE subject=$1',[owner])
  await db.exec('SET ROLE ayn_staging_iam_agenda')
  expect((await request(owner)).status).toBe(404)
})
