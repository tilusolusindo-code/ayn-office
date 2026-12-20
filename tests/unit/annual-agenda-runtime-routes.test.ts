import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {expect,it} from 'vitest'
import {annualAgendaArtifactPath,annualAgendaArtifactResponse,annualAgendaRuntimeListPath,annualAgendaRuntimeListResponse} from '../../packages/contracts/src/annual-agenda-runtime'
import {annualAgendaRuntimeRoutes} from '../../apps/api/src/analytics/annual-agenda-runtime-routes'
import {createPostgresStaging} from '../../apps/api/src/postgres-staging'
import {annualAgendaComparisonPath,annualAgendaComparisonResponse} from '../../packages/contracts/src/annual-agenda-comparison'
import {hashToken} from '../../apps/api/src/access/repository'
import {sessionCookie} from '../../apps/api/src/access/auth'
import {scopePostgres} from '../../apps/api/src/postgres/request-scope'

const env={APP_MODE:'development',ACCESS_TEAM_DOMAIN:'annual-fixture.cloudflareaccess.com',ACCESS_AUDIENCE:'a'.repeat(64)}
const origin='https://annual-fixture.example.invalid'
const users={owner:'1',pa:'2',outside:'3'} as const
type Actor=keyof typeof users
const hash=(a:Actor)=>users[a].repeat(64)
const begin=(year:number)=>Date.parse(year+'-01-01T00:00:00+07:00')
const migrations=['0001_iam_foundation','0003_iam_lifecycle','0005_agenda','0009_staging_iam_agenda_role',
  '0022_staging_request_scope','0041_annual_agenda_runtime']
const path=(id:string,actor:Actor)=>annualAgendaArtifactPath('annual-office',id)+'?mandateId=annual-'+actor

it('freezes native Agenda, requires separate review, and never finalizes an open-period snapshot',async()=>{
  const db=new PGlite()
  const now=Math.floor(Date.now()/1000)
  const year=new Date(Date.now()+25_200_000).getUTCFullYear()-1
  try {
    for(const m of migrations)await db.exec(await readFile(new URL('../../database/postgres/'+m+'.sql',import.meta.url),'utf8'))
    await db.exec("INSERT INTO ayn_office.workspaces VALUES ('annual-office','Office'),('annual-other','Other');")
    for(const role of ['owner','pa','outside'] as const) {
      await db.query('INSERT INTO ayn_office.identities VALUES ($1,$2,1)',[role,role+'@example.invalid'])
      await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES ($1,$2,1,$3)',
        [await hashToken(hash(role)),role,now+7200])
    }
    await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at)
      VALUES ('annual-owner','owner','annual-office','owner',NULL,1,$1),
      ('annual-pa','pa','annual-office','assistant','annual-owner',1,$1),
      ('annual-outside','outside','annual-other','owner',NULL,1,$1)`,[now+7200])
    const entry=async(id:string,start:number,visibility='office',status='scheduled',workspace='annual-office')=>{
      await db.query(`INSERT INTO ayn_office.agenda_entries
        (workspace_id,id,owner_subject,visibility,title,location,notes,starts_at,ends_at,status,version,created_at,updated_at,updated_by)
        VALUES ($1,$2,'owner',$3,'Fixture','','',$4,$5,$6,1,1,1,'owner')`,[workspace,id,visibility,start,start+3000000,status])
    }
    await entry('prior',begin(year)-1)
    await entry('first',begin(year))
    await entry('last',begin(year+1)-1)
    await entry('outside-range',begin(year+1))
    await entry('private',begin(year),'principal')
    await entry('cancelled',begin(year),'office','cancelled')
    await entry('other-workspace',begin(year),'office','scheduled','annual-other')
    await db.exec('SET ROLE ayn_staging_iam_agenda')

    const verify=async (a?:string)=>a&&Object.hasOwn(users,a)?{subject:a,email:a+'@example.invalid',expiresAt:now+7000}:undefined
    const router=annualAgendaRuntimeRoutes(verify,()=>db,()=>true)
    const request=(id:string,actor:Actor,body?:unknown,site=origin)=>router.request(origin+path(id,actor),{
      method:body===undefined?'GET':'POST',headers:{'Cf-Access-Jwt-Assertion':actor,Cookie:sessionCookie+'='+hash(actor),
        ...(body!==undefined?{Origin:site,'Content-Type':'application/json'}:{})},body:body===undefined?undefined:JSON.stringify(body),
    },env)
    const state=async(id:string,actor:Actor)=>annualAgendaArtifactResponse.parse(await (await request(id,actor)).json())
    const listRequest=(a:Actor,extra='')=>router.request(origin+annualAgendaRuntimeListPath('annual-office')+'?mandateId=annual-'+a+extra,{
      headers:{'Cf-Access-Jwt-Assertion':a,Cookie:sessionCookie+'='+hash(a)},
    },env)
    const actions=async (a:Actor,id:string)=>annualAgendaRuntimeListResponse.parse(await (await listRequest(a)).json())
      .entries.find(item=>item.id===id)?.allowedActions

    expect((await request('closed','outside',{action:'capture',year})).status).toBe(404)
    expect((await request('closed','pa',{action:'capture',year},'https://outside.example.invalid')).status).toBe(403)
    expect((await request('closed','pa',{action:'capture',year,monthly:[9]})).status).toBe(400)
    expect((await request('closed','pa',{action:'capture',year})).status).toBe(204)
    expect((await request('closed','pa',{action:'capture',year})).status).toBe(204)
    expect((await request('closed','pa',{action:'capture',year:year-1})).status).toBe(409)
    expect((await request('closed','owner',{action:'capture',year})).status).toBe(409)
    expect(await actions('pa','closed')).toEqual(['request_review'])
    expect(await actions('owner','closed')).toEqual([])
    expect((await listRequest('outside')).status).toBe(404)
    expect((await request('closed','owner',{action:'review',decision:'approve'})).status).toBe(409)
    expect((await request('closed','pa',{action:'request_review'})).status).toBe(204)
    expect(await actions('owner','closed')).toEqual(['review'])
    expect((await request('closed','pa',{action:'review',decision:'approve'})).status).toBe(404)
    expect((await request('closed','owner',{action:'review',decision:'approve'})).status).toBe(204)
    expect(await actions('owner','closed')).toEqual(['finalize'])
    expect((await request('closed','owner',{action:'finalize'})).status).toBe(204)
    const frozen=await state('closed','owner')
    expect(frozen).toMatchObject({state:'final',closedAtCapture:true,monthly:[1,0,0,0,0,0,0,0,0,0,0,1]})
    expect(JSON.stringify(frozen)).not.toContain('example.invalid')
    expect((await request('closed','outside')).status).toBe(404)
    expect((await request('closed','owner',{action:'finalize'})).status).toBe(409)
    expect((await request('open','pa',{action:'capture',year:year+1})).status).toBe(204)
    expect((await request('open','pa',{action:'request_review'})).status).toBe(204)
    expect((await request('open','owner',{action:'review',decision:'approve'})).status).toBe(204)
    expect(await actions('owner','open')).toEqual([])
    expect((await request('open','owner',{action:'finalize'})).status).toBe(409)
    expect(await state('open','pa')).toMatchObject({state:'approved',closedAtCapture:false,finalizedAt:null})
    const scoped=scopePostgres(db,'owner',hash('owner'),'annual-owner')
    await expect(scoped.query("UPDATE ayn_office.annual_agenda_drafts SET month_counts=array_fill(999,ARRAY[12])")).rejects.toMatchObject({code:'42501'})
    await expect(scoped.query(`INSERT INTO ayn_office.annual_agenda_drafts
      (workspace_id,artifact_id,year,creator_subject,creator_mandate_id,month_counts)
      VALUES ('annual-office','fake-counts',$1,'owner','annual-owner',array_fill(999,ARRAY[12]))`,[year])).rejects.toMatchObject({code:'42501'})
    await db.exec('RESET ROLE')
    await entry('late-office',begin(year)+1000)
    await db.exec('SET ROLE ayn_staging_iam_agenda')
    expect(await state('closed','owner')).toEqual(frozen)
    expect((await request('older','pa',{action:'capture',year:year-1})).status).toBe(204)
    expect((await request('older','pa',{action:'request_review'})).status).toBe(204)
    expect((await request('older','owner',{action:'review',decision:'approve'})).status).toBe(204)
    expect((await request('older','owner',{action:'finalize'})).status).toBe(204)
    // Identical timestamps require the artifact ID tie-breaker. Recent drafts hide the older finals on page one.
    await db.exec('RESET ROLE')
    await scopePostgres(db,'pa',hash('pa'),'annual-pa').query(`INSERT INTO ayn_office.annual_agenda_drafts
      (workspace_id,artifact_id,year,creator_subject,creator_mandate_id,captured_at)
      SELECT 'annual-office','new-'||lpad(n::text,2,'0'),$1,'pa','annual-pa',statement_timestamp()
      FROM generate_series(1,21) AS n`,[year])
    await db.exec('SET ROLE ayn_staging_iam_agenda')
    const legacy=await (await listRequest('pa')).json()
    expect(legacy).not.toHaveProperty('next')
    expect(legacy.entries).toHaveLength(20)
    const pageOne=annualAgendaRuntimeListResponse.parse(await (await listRequest('pa','&paged=1')).json())
    expect(pageOne.entries.map(e=>e.id)).toEqual(Array.from({length:20},(_,i)=>'new-'+String(21-i).padStart(2,'0')))
    expect(pageOne).toMatchObject({next:'new-02',hasMore:true})
    const pageTwo=annualAgendaRuntimeListResponse.parse(await (await listRequest('pa','&paged=1&after='+pageOne.next)).json())
    expect(pageTwo.entries.map(e=>e.id)).toEqual(['new-01','older','open','closed'])
    expect(pageTwo).toMatchObject({next:null,hasMore:false})
    const finals=annualAgendaRuntimeListResponse.parse(await (await listRequest('pa','&paged=1&state=final')).json())
    expect(finals.entries.map(e=>e.id)).toEqual(['older','closed'])
    const filtered=annualAgendaRuntimeListResponse.parse(await (await listRequest('pa','&paged=1&state=final&year='+year)).json())
    expect(filtered.entries.map(e=>e.id)).toEqual(['closed'])
    expect((await listRequest('outside','&paged=1&state=final')).status).toBe(404)
    expect((await listRequest('pa','&paged=1&paged=1')).status).toBe(400)
    const app=createPostgresStaging(verify,()=>({
      query:db.query.bind(db),transaction:db.transaction.bind(db),close:async()=>{},
    }))
    const diff=(who:Actor,fromArtifactId:string,toArtifactId:string,enabled=true,extra='')=>app.fetch(
      new Request(origin+annualAgendaComparisonPath('annual-office')+'?'+new URLSearchParams({mandateId:'annual-'+who,fromArtifactId,toArtifactId})+extra,
        {headers:{'Cf-Access-Jwt-Assertion':who,Cookie:sessionCookie+'='+hash(who)}}),
      {...env,AYN_HYPERDRIVE:{connectionString:'postgresql://fixture.invalid/staging'},
        ...(enabled?{ENABLE_POSTGRES_STAGING_V33:'true'}:{})},
    )
    const compared=await diff('pa','older','closed')
    expect(compared.status).toBe(200)
    expect(compared.headers.get('cache-control')).toBe('private, no-store')
    const baseline=annualAgendaComparisonResponse.parse(await compared.json())
    expect(baseline).toMatchObject({
      from:{total:1},to:{total:2},totalDelta:1,monthlyDelta:[1,0,0,0,0,0,0,0,0,0,0,0],
    })
    expect(baseline).not.toHaveProperty('basis')
    const withBasis=await diff('pa','older','closed',true,'&includeBasis=yes')
    expect(withBasis.status).toBe(200)
    const sealedBasis=annualAgendaComparisonResponse.parse(await withBasis.json())
    expect(sealedBasis).toEqual({...baseline,basis:{
      definitionVersion:'agenda-scheduled-wib-start-v1',
      population:'same_workspace_scheduled_office_agenda_at_capture',cadence:'year',calendar:'Asia/Jakarta',
      fromPeriod:{fromInclusive:(year-1)+'-01-01',toExclusive:year+'-01-01'},
      toPeriod:{fromInclusive:year+'-01-01',toExclusive:(year+1)+'-01-01'},
      sourceRecordVersions:'not_recorded',geographicBoundary:'not_applicable',lateDataPolicy:'final_not_recomputed',
    }})
    expect(annualAgendaComparisonResponse.safeParse({...sealedBasis,
      basis:{...sealedBasis.basis,fromPeriod:sealedBasis.basis?.toPeriod}}).success).toBe(false)
    expect((await diff('pa','older','closed',true,'&includeBasis=yes&includeBasis=yes')).status).toBe(400)
    expect((await diff('pa','older','closed',true,'&includeBasis=no')).status).toBe(400)
    expect((await diff('owner','older','closed',false)).status).toBe(404)
    await db.exec('RESET ROLE')
    // A source row changes version across the WIB year boundary. Neither sealed year may be recalculated.
    await db.query(`UPDATE ayn_office.agenda_entries
      SET starts_at=$1,ends_at=$2,version=2,updated_at=2 WHERE workspace_id='annual-office' AND id='prior'`,
    [begin(year),begin(year)+3000000])
    await db.exec('SET ROLE ayn_staging_iam_agenda')
    expect(annualAgendaComparisonResponse.parse(await (await diff('owner','older','closed')).json())).toEqual(baseline)
    expect(annualAgendaComparisonResponse.parse(await (await diff('owner','older','closed',true,'&includeBasis=yes')).json()))
      .toEqual(sealedBasis)
    expect((await diff('owner','open','closed')).status).toBe(404)
    expect((await diff('outside','older','closed')).status).toBe(404)
    expect((await diff('owner','closed','closed')).status).toBe(400)
    // An admin-only synthetic restore corruption must not serve comparison deltas.
    // The same history timestamp gate governs manifest and export reads.
    await db.exec('RESET ROLE')
    await db.exec("UPDATE ayn_office.annual_agenda_review_requests SET requested_at='2000-01-01' WHERE workspace_id='annual-office' AND artifact_id='older'")
    await db.exec('SET ROLE ayn_staging_iam_agenda')
    expect((await diff('owner','older','closed')).status).toBe(404)
    expect((await diff('owner','closed','older')).status).toBe(404)
    // Archive browse must agree with the comparison/export seal guard. Under a
    // malformed restored final, never expose it as final or reopen it as a draft.
    const rejectedDetail=await request('older','owner')
    expect(rejectedDetail.status).toBe(404)
    expect(await rejectedDetail.json()).toEqual({error:{code:'not_found'}})
    const intact=annualAgendaRuntimeListResponse.parse(await (await listRequest('pa','&paged=1&state=final')).json())
    expect(intact.entries.map(x=>x.id)).toEqual(['closed'])
    for(const status of ['draft','approved','review_requested']) {
      const visible=annualAgendaRuntimeListResponse.parse(await (await listRequest('owner','&paged=1&state='+status)).json())
      expect(visible.entries.map(x=>x.id)).not.toContain('older')
    }
    const dark=annualAgendaRuntimeRoutes(verify,()=>{throw new Error('must not query when disabled')})
    expect((await dark.request(origin+path('closed','owner'),undefined,env)).status).toBe(404)
  } finally { await db.close() }
},25000)
