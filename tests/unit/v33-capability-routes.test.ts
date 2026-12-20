import {readFile,readdir} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {expect,it} from 'vitest'
import {v33CapabilityRoutes} from '../../apps/api/src/access/v33-capability-routes'
import {sessionCookie} from '../../apps/api/src/access/auth'
import {hashToken} from '../../apps/api/src/access/repository'
import {v33CapabilitiesResponse} from '../../packages/contracts/src/v33-capabilities'

const personas={owner:'1',pa:'2',lead:'3',cashier:'4',outside:'5'} as const
type Actor=keyof typeof personas
const raw=(actor:Actor)=>personas[actor].repeat(64)
const masked={campaign:false,campaignPlanSupersession:false,catalogGis:false,annualAgenda:false,annualCash:false}
const env={APP_MODE:'development',ACCESS_TEAM_DOMAIN:'caps-fixture.cloudflareaccess.com',ACCESS_AUDIENCE:'a'.repeat(64)}

it('requires explicit release, current mandate and native ordered migrations before advertising runtime',async()=>{
  const db=new PGlite()
  const dir=new URL('../../database/postgres/',import.meta.url)
  const names=(await readdir(dir)).filter(n=>/^\d{4}_.+\.sql$/.test(n)&&!n.startsWith('0002_')).sort()
  const expiresAt=Math.floor(Date.now()/1000)+3600
  try {
    for(const file of names.filter(n=>Number(n.slice(0,4))<=37))await db.exec(await readFile(new URL(file,dir),'utf8'))
    await db.exec(`INSERT INTO ayn_office.workspaces VALUES ('w','Office seed'),('other','Other');
      INSERT INTO ayn_office.access_events VALUES ('w','event','Event seed');`)
    for(const a of Object.keys(personas) as Actor[]){
      await db.query('INSERT INTO ayn_office.identities VALUES ($1,$2,1)',[a,a+'@example.invalid'])
      await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES ($1,$2,1,$3)',
        [await hashToken(raw(a)),a,expiresAt])
    }
    await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,event_id,role,parent_id,starts_at,expires_at) VALUES
      ('owner','owner','w',NULL,'owner',NULL,1,$1),
      ('pa','pa','w',NULL,'assistant','owner',1,$1),
      ('lead','lead','w','event','event_lead','pa',1,$1),
      ('cashier','cashier','w',NULL,'treasurer','owner',1,$1),
      ('outside','outside','other',NULL,'owner',NULL,1,$1)`,[expiresAt])
    const verify=async(a?:string)=>a&&Object.hasOwn(personas,a)?{subject:a,email:a+'@example.invalid',expiresAt}:undefined
    const router=v33CapabilityRoutes(verify,()=>db,()=>true)
    const off=v33CapabilityRoutes(verify,()=>{throw new Error('Disabled path cannot use database')})
    const p=(mandate:Actor)=>'/api/v1/workspaces/w/v33-capabilities?mandateId='+mandate
    const req=(persona:Actor,mandate:Actor=persona,binding=false)=>router.request(p(mandate),{
      headers:{'Cf-Access-Jwt-Assertion':persona,Cookie:sessionCookie+'='+raw(persona)},
    },{...env,...(binding?{ENABLE_POSTGRES_STAGING_CAMPAIGN_LOCATION_BINDING:'true'}:{})})
    const get=async(a:Actor,binding=false)=>v33CapabilitiesResponse.parse(await (await req(a,a,binding)).json())

    expect((await off.request(p('owner'),undefined,env)).status).toBe(404)
    expect((await router.request(p('owner'),undefined,{...env,APP_MODE:'production'})).status).toBe(404)
    expect((await router.request(p('owner'),undefined,env)).status).toBe(401)
    await db.exec('SET ROLE ayn_staging_iam_agenda')
    expect(await get('owner')).toEqual(masked)
    expect(await get('owner',true)).toEqual(masked)
    await db.exec('RESET ROLE')
    const slice=names.filter(n=>Number(n.slice(0,4))>=38&&Number(n.slice(0,4))<=45)
    expect(slice.map(n=>n.slice(0,4))).toEqual(['0038','0039','0040','0041','0042','0043','0044','0045'])
    for(const file of slice)await db.exec(await readFile(new URL(file,dir),'utf8'))
    await db.exec('SET ROLE ayn_staging_iam_agenda')
    expect(await get('owner')).toEqual({campaign:true,campaignPlanSupersession:true,catalogGis:true,annualAgenda:true,annualCash:true})
    expect(await get('pa')).toEqual({campaign:true,campaignPlanSupersession:true,catalogGis:true,annualAgenda:true,annualCash:false})
    expect(await get('lead')).toEqual({...masked,campaign:true,campaignPlanSupersession:true})
    expect(await get('cashier')).toEqual({...masked,annualCash:true})
    expect((await req('outside')).status).toBe(404)
    expect((await req('pa','owner')).status).toBe(404)
    expect((await get('owner',true)).campaignLocationBinding).toBeUndefined()
    await db.exec('RESET ROLE')
    const later=names.filter(n=>Number(n.slice(0,4))>=46&&Number(n.slice(0,4))<=47)
    expect(later.map(n=>n.slice(0,4))).toEqual(['0046','0047'])
    for(const file of later)await db.exec(await readFile(new URL(file,dir),'utf8'))
    await db.exec('SET ROLE ayn_staging_iam_agenda')
    expect((await get('owner')).campaignLocationBinding).toBeUndefined()
    expect((await get('owner',true)).campaignLocationBinding).toBe(true)
    expect((await get('pa',true)).campaignLocationBinding).toBeUndefined()
    expect((await get('lead',true)).campaignLocationBinding).toBeUndefined()
    await db.exec('RESET ROLE')
    await db.query('UPDATE ayn_office.sessions SET revoked_at=$1 WHERE subject=$2',[1,'pa'])
    await db.exec('SET ROLE ayn_staging_iam_agenda')
    expect((await req('pa')).status).toBe(404)
  } finally {await db.close()}
},35000)
