import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {expect,it} from 'vitest'
import {nativeSnapshotReadinessPath,nativeSnapshotReadinessResponse} from '../../packages/contracts/src/native-snapshot-readiness'
import {nativeSnapshotReadinessRoutes} from '../../apps/api/src/analytics/native-snapshot-readiness-routes'
import {hashToken} from '../../apps/api/src/access/repository'
import {sessionCookie} from '../../apps/api/src/access/auth'

const origin='https://agenda-readiness.example.invalid'
const env={APP_MODE:'development',ACCESS_TEAM_DOMAIN:'annual-readiness-fixture.cloudflareaccess.com',ACCESS_AUDIENCE:'a'.repeat(64)}
const people={owner:'1',pa:'2',other:'3'} as const
type Person=keyof typeof people
const token=(who:Person)=>people[who].repeat(64)
const workspace='annual-office'
const day='2026-12-20'
const end=Date.parse(day+'T00:00:00+07:00'),start=end-86400000
const capture=end+3*3600000,publish=end+6*3600000

it('scopes native current-row diagnostic and never infers sealed daily data from a clean source',async()=>{
  const db=new PGlite()
  const expires=Math.floor(Date.now()/1000)+3600
  try {
    for(const f of ['0001_iam_foundation','0003_iam_lifecycle','0005_agenda','0009_staging_iam_agenda_role',
      '0022_staging_request_scope','0041_annual_agenda_runtime'])
      await db.exec(await readFile(new URL('../../database/postgres/'+f+'.sql',import.meta.url),'utf8'))
    await db.exec("INSERT INTO ayn_office.workspaces VALUES ('annual-office','Office'),('annual-other','Other');")
    for(const who of Object.keys(people) as Person[]){
      await db.query('INSERT INTO ayn_office.identities VALUES ($1,$2,1)',[who,who+'@example.invalid'])
      await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES ($1,$2,1,$3)',
        [await hashToken(token(who)),who,expires])
    }
    await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at)
      VALUES ('annual-owner','owner','annual-office','owner',NULL,1,$1),
      ('annual-pa','pa','annual-office','assistant','annual-owner',1,$1),
      ('annual-other','other','annual-other','owner',NULL,1,$1)`,[expires])
    const entry=async (id:string,starts:number,createdAt:number,visibility='office',ws=workspace)=>db.query(`
      INSERT INTO ayn_office.agenda_entries
        (workspace_id,id,owner_subject,visibility,title,location,notes,starts_at,ends_at,status,version,created_at,updated_at,updated_by)
        VALUES($1,$2,'owner',$3,'Unexposed title','Unexposed address','Unexposed notes',$4,$5,'scheduled',1,$6,$6,'owner')
    `,[ws,id,visibility,starts,starts+3600000,createdAt])
    await entry('moved-record',start,capture/1000-60)
    await entry('outside-window',end,capture/1000+60)
    await entry('private-record',start,capture/1000+60,'principal')
    await entry('other-workspace',start,capture/1000+60,'office','annual-other')
    await db.exec('SET ROLE ayn_staging_iam_agenda')

    const verify=(badEmail:boolean)=>async (a?:string)=>a&&Object.hasOwn(people,a)
      ?{subject:a,email:badEmail?'wrong@example.invalid':a+'@example.invalid',expiresAt:expires}:undefined
    const fetchReadiness=({
      actor='owner',ws=workspace,mandate='annual-'+actor,at=publish+1000,release=true,mode='development',
      requestDay=day,extra='',credential=actor?token(actor):undefined,badEmail=false,fail=false,httpMethod='GET',
    }: {
      actor?:Person|null;ws?:string;mandate?:string;at?:number;release?:boolean;mode?:string;
      requestDay?:string;extra?:string;credential?:string;badEmail?:boolean;fail?:boolean;httpMethod?:string;
    }={})=>{
      const app=nativeSnapshotReadinessRoutes(verify(badEmail),()=>{
        if(!release||fail)throw new Error('Secret unavailable diagnostic')
        return db
      },release?()=>true:undefined,()=>at)
      const headers=new Headers()
      if(actor)headers.set('Cf-Access-Jwt-Assertion',actor)
      if(credential)headers.set('Cookie',sessionCookie+'='+credential)
      return app.request(origin+nativeSnapshotReadinessPath(ws,mandate,requestDay)+extra,{method:httpMethod,headers},{...env,APP_MODE:mode})
    }
    const decode=async(r:Response)=>nativeSnapshotReadinessResponse.parse(await r.json())

    const before=await decode(await fetchReadiness({at:capture-1}))
    expect(before).toMatchObject({phase:'before_capture',status:'not_due',
      captureDueAt:'2026-12-19T20:00:00.000Z',publicationDueAt:'2026-12-19T23:00:00.000Z'})
    const due=await decode(await fetchReadiness({at:capture+61000,actor:'pa'}))
    expect(due).toMatchObject({phase:'capture_due',status:'source_attestation_missing',historicalPayloadAvailable:false})
    const later=await fetchReadiness()
    expect(later.headers.get('cache-control')).toContain('no-store')
    expect(await decode(later)).toMatchObject({phase:'publication_due',status:'source_attestation_missing',publicationAvailable:false})
    expect(JSON.stringify(due)).not.toMatch(/private-record|other-workspace|Unexposed|count|office-identity/)

    await db.exec('RESET ROLE')
    await db.query("UPDATE ayn_office.agenda_entries SET starts_at=$1,ends_at=$2,version=2,updated_at=$3 WHERE id='moved-record'",
      [end+3600000,end+7200000,capture/1000+11])
    await db.exec('SET ROLE ayn_staging_iam_agenda')
    expect(await decode(await fetchReadiness({actor:'pa'}))).toMatchObject({
      status:'post_cutoff_change_observed',historicalPayloadAvailable:false,publicationAvailable:false,
    })
    await db.exec('RESET ROLE')
    await db.query("UPDATE ayn_office.agenda_entries SET updated_at=$1,version=3 WHERE id='moved-record'",[capture/1000-100])
    await db.exec('SET ROLE ayn_staging_iam_agenda')
    expect(await decode(await fetchReadiness())).toMatchObject({status:'timestamps_inconsistent'})

    for(const options of [
      {release:false},{mode:'production'},{ws:'annual-other'},{actor:'other',ws:workspace},
      {mandate:'annual-pa'},{credential:token('pa')},{badEmail:true},{httpMethod:'POST'},
    ] as const)expect((await fetchReadiness(options)).status).toBe(404)
    expect((await fetchReadiness({actor:null})).status).toBe(401)
    expect((await fetchReadiness({requestDay:'2026-02-30'})).status).toBe(400)
    expect((await fetchReadiness({extra:'&runAt=2026-12-21'})).status).toBe(400)
    const failure=await fetchReadiness({fail:true})
    expect(failure.status).toBe(503)
    expect(await failure.json()).toEqual({error:{code:'unavailable'}})
  } finally {await db.close()}
},25000)
