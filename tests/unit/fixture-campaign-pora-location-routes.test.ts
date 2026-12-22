import {createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {afterAll,beforeAll,expect,it} from 'vitest'
import {sessionCookie} from '../../apps/api/src/access/auth'
import {campaignPoraLocationFixtureRoutes} from '../../apps/api/src/gis/fixture-campaign-pora-location-routes'
import {campaignPoraLocationPath,campaignPoraLocationResponse} from '../../packages/contracts/src/campaign-pora-location'

let db:PGlite
const expiry=Math.floor(Date.now()/1000)+3600
const owner='fixture-owner'
const pa='fixture-pa'
const lead='fixture-lead'
const sibling='fixture-sibling-lead'
const guest='fixture-other-owner'
const ids:Record<string,string>={[owner]:'1',[pa]:'2',[lead]:'3',[sibling]:'4',[guest]:'5'}
const actor=(subject=owner,campaignId='fixture-campaign')=>{
  const sessionToken=ids[subject]!.repeat(64)
  return {identity:{subject,email:subject+'@example.invalid',expiresAt:expiry},sessionToken,campaignId,
    idHash:createHash('sha256').update(sessionToken).digest('hex'),mandateId:subject+'-mandate'}
}
beforeAll(async()=>{
  db=new PGlite()
  for(const name of ['0001_iam_foundation','0003_iam_lifecycle','0004_pora_events','0005_agenda',
    '0009_staging_iam_agenda_role','0011_staging_delegation_role','0018_pora_report_metadata','0022_staging_request_scope','0023_staging_pora_scoped',
    '0037_agenda_catalog_location'])
    await db.exec(await readFile(new URL('../../database/postgres/'+name+'.sql',import.meta.url),'utf8'))
  await db.exec(await readFile(new URL('../fixtures/campaign-register.sql',import.meta.url),'utf8'))
  await db.exec("INSERT INTO ayn_office.workspaces VALUES ('fixture-office','Synthetic office'),('fixture-other','Separate')")
  for(const subject of [owner,pa,lead,sibling,guest]){
    const a=actor(subject)
    await db.query('INSERT INTO ayn_office.identities VALUES ($1,$2,1)',[subject,a.identity.email])
    await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES ($1,$2,1,$3)',
      [a.idHash,subject,expiry])
  }
  await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at)
    VALUES ('fixture-owner-mandate','fixture-owner','fixture-office','owner',NULL,1,$1),
      ('fixture-pa-mandate','fixture-pa','fixture-office','assistant','fixture-owner-mandate',1,$1),
      ('fixture-other-owner-mandate','fixture-other-owner','fixture-other','owner',NULL,1,$1)`,[expiry])
  await db.exec(`
    INSERT INTO ayn_office.pora_programs(workspace_id,id,name,description,created_by_mandate_id,
      updated_by_mandate_id,created_at,updated_at) VALUES
      ('fixture-office','fixture-program','Synthetic program','','fixture-owner-mandate','fixture-owner-mandate',1,1),
      ('fixture-other','fixture-program','Separate program','','fixture-other-owner-mandate','fixture-other-owner-mandate',1,1);
    INSERT INTO ayn_office.pora_events(workspace_id,id,program_id,name,description,venue,starts_at_ms,ends_at_ms,
      created_by_mandate_id,updated_by_mandate_id,created_at,updated_at,synthetic_location_id) VALUES
      ('fixture-office','fixture-event','fixture-program','Synthetic event','','Noncatalog venue',1000,2000,
        'fixture-owner-mandate','fixture-owner-mandate',1,1,'balai-utara'),
      ('fixture-office','fixture-other-event','fixture-program','Another event','','Noncatalog venue',1000,2000,
        'fixture-owner-mandate','fixture-owner-mandate',1,1,NULL),
      ('fixture-other','fixture-event','fixture-program','Other office event','','Separate venue',1000,2000,
        'fixture-other-owner-mandate','fixture-other-owner-mandate',1,1,'taman-selatan');
    INSERT INTO ayn_campaign_fixture.campaigns VALUES
      ('fixture-office','fixture-campaign','fixture-event'),
      ('fixture-office','fixture-event-without-catalog','fixture-other-event'),
      ('fixture-other','fixture-campaign','fixture-event');
  `)
  await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,event_id,role,parent_id,starts_at,expires_at)
    VALUES ('fixture-lead-mandate','fixture-lead','fixture-office','fixture-event','event_lead','fixture-pa-mandate',1,$1),
      ('fixture-sibling-lead-mandate','fixture-sibling-lead','fixture-office','fixture-other-event','event_lead',
        'fixture-pa-mandate',1,$1)`,[expiry])
  await db.exec('SET ROLE ayn_staging_iam_agenda')
},20000)
afterAll(async()=>{await db?.close()})

const env={APP_MODE:'development' as const,ACCESS_TEAM_DOMAIN:'ayn-fixture.cloudflareaccess.com',
  ACCESS_AUDIENCE:'a'.repeat(64)}
const origin='https://ayn-pora-fixture.example.invalid'
function request(subject:string|null,path=campaignPoraLocationPath(owner+'-mandate','fixture-campaign'),
  method='GET',development=true,includeCookie=true) {
  const verify=async(assertion?:string)=>assertion&&Object.hasOwn(ids,assertion)?actor(assertion).identity:undefined
  const app=campaignPoraLocationFixtureRoutes(verify,db)
  const url=new URL(path,origin)
  if(url.origin!==origin||!path.startsWith('/')||path.startsWith('//'))throw new Error('Fixture routes only')
  const headers=new Headers()
  if(subject){
    headers.set('Cf-Access-Jwt-Assertion',subject)
    if(includeCookie)headers.set('Cookie',sessionCookie+'='+actor(subject).sessionToken)
  }
  return app.fetch(new Request(url,{method,headers}),{...env,APP_MODE:development?'development':'production'})
}

it('serves only verified PORA event catalog context via the development GET',async()=>{
  const leadUrl=campaignPoraLocationPath(lead+'-mandate','fixture-campaign')
  const response=await request(lead,leadUrl)
  expect(response.status).toBe(200)
  expect(response.headers.get('cache-control')).toBe('no-store')
  expect(campaignPoraLocationResponse.parse(await response.json())).toEqual({
    synthetic:true,campaignId:'fixture-campaign',scope:'campaign_context',source:'pora_event',
    eventId:'fixture-event',catalogId:'balai-utara',
  })
  const other=await request(guest,campaignPoraLocationPath(guest+'-mandate','fixture-campaign'))
  expect(campaignPoraLocationResponse.parse(await other.json()).catalogId).toBe('taman-selatan')
  expect((await request(owner,leadUrl)).status).toBe(404)
  expect((await request(sibling,campaignPoraLocationPath(sibling+'-mandate','fixture-campaign'))).status).toBe(404)
  expect((await request(lead,leadUrl+'?entry=fixture-visit')).status).toBe(400)
  expect((await request(lead,leadUrl,'GET',false)).status).toBe(404)
  expect((await request(lead,leadUrl,'POST')).status).toBe(404)
})

it('distinguishes missing authentication from non-disclosing absent or expired authorization',async()=>{
  const path=campaignPoraLocationPath(lead+'-mandate','fixture-campaign')
  for(const response of [await request(null,path),await request(lead,path,'GET',true,false)]) {
    expect(response.status).toBe(401)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(await response.json()).toEqual({error:{code:'unauthorized'}})
  }
  const missing=await request(lead,campaignPoraLocationPath(lead+'-mandate','fixture-unknown'))
  expect(missing.status).toBe(404)
  expect(await missing.json()).toEqual({error:{code:'not_found'}})
  await db.exec('RESET ROLE')
  await db.query('UPDATE ayn_office.sessions SET revoked_at=2 WHERE subject=$1',[lead])
  await db.exec('SET ROLE ayn_staging_iam_agenda')
  const revoked=await request(lead,path)
  expect(revoked.status).toBe(404)
  expect(await revoked.json()).toEqual({error:{code:'not_found'}})
})
