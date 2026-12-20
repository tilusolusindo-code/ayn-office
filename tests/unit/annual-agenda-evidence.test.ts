import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {expect,it} from 'vitest'
import {annualAgendaArtifactPath} from '../../packages/contracts/src/annual-agenda-runtime'
import {annualAgendaEvidencePath,annualAgendaEvidenceResponse} from '../../packages/contracts/src/annual-agenda-evidence'
import {annualAgendaRuntimeRoutes} from '../../apps/api/src/analytics/annual-agenda-runtime-routes'
import {hashToken} from '../../apps/api/src/access/repository'
import {sessionCookie} from '../../apps/api/src/access/auth'
import {scopePostgres} from '../../apps/api/src/postgres/request-scope'

const env={APP_MODE:'development',ACCESS_TEAM_DOMAIN:'annual-fixture.cloudflareaccess.com',ACCESS_AUDIENCE:'a'.repeat(64)}
const origin='https://annual-fixture.example.invalid'
const actors={owner:'1',pa:'2',outside:'3'} as const
type Actor=keyof typeof actors
const token=(a:Actor)=>actors[a].repeat(64)
const migrations=['0001_iam_foundation','0003_iam_lifecycle','0004_pora_events','0005_agenda','0009_staging_iam_agenda_role',
  '0011_staging_delegation_role','0018_pora_report_metadata','0022_staging_request_scope','0023_staging_pora_scoped',
  '0026_finance_cash_ledger','0027_finance_budgets','0028_pora_finance_snapshot','0041_annual_agenda_runtime','0048_pora_report_finalized_at_ms']

it('reads only a valid final Agenda archive and same-year PORA coverage without rewriting the archive',async()=>{
  const db=new PGlite()
  const now=Math.floor(Date.now()/1000)
  const year=new Date(Date.now()+25_200_000).getUTCFullYear()-1
  const first=Date.parse(year+'-01-01T00:00:00+07:00'),last=Date.parse((year+1)+'-01-01T00:00:00+07:00')
  try {
    for(const migration of migrations)await db.exec(await readFile(new URL('../../database/postgres/'+migration+'.sql',import.meta.url),'utf8'))
    await db.exec("INSERT INTO ayn_office.workspaces VALUES ('annual-office','Office'),('annual-other','Other')")
    for(const actor of Object.keys(actors) as Actor[]) {
      await db.query('INSERT INTO ayn_office.identities VALUES ($1,$2,1)',[actor,actor+'@example.invalid'])
      await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES ($1,$2,1,$3)',
        [await hashToken(token(actor)),actor,now+7200])
    }
    await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at)
      VALUES ('annual-owner','owner','annual-office','owner',NULL,1,$1),
      ('annual-pa','pa','annual-office','assistant','annual-owner',1,$1),
      ('annual-outside','outside','annual-other','owner',NULL,1,$1)`,[now+7200])
    for(const [workspace,owner] of [['annual-office','annual-owner'],['annual-other','annual-outside']]) {
      await db.query(`INSERT INTO ayn_office.pora_programs(workspace_id,id,name,description,created_by_mandate_id,updated_by_mandate_id,created_at,updated_at)
        VALUES ($1,'program','Program fixture','Fixture',$2,$2,1,1)`,[workspace,owner])
    }
    for(const [workspace,id,start,owner] of [
      ['annual-office','first',first,'annual-owner'],['annual-office','last',last-1,'annual-owner'],
      ['annual-office','next',last,'annual-owner'],['annual-other','private-event',first,'annual-outside'],
    ] as const) {
      await db.query(`INSERT INTO ayn_office.pora_events(workspace_id,id,program_id,name,description,venue,
        starts_at_ms,ends_at_ms,status,created_by_mandate_id,updated_by_mandate_id,created_at,updated_at)
        VALUES ($1,$2,'program','Private fixture title','Fixture','Synthetic',$3,$4,'completed',$5,$5,1,1)`,
      [workspace,id,start,start+60_000,owner])
    }
    const addAgenda=(id:string,at:number)=>db.query(`INSERT INTO ayn_office.agenda_entries
      (workspace_id,id,owner_subject,visibility,title,location,notes,starts_at,ends_at,status,version,created_at,updated_at,updated_by)
      VALUES ('annual-office',$1,'owner','office','Private fixture title','','',$2,$3,'scheduled',1,1,1,'owner')`,[id,at,at+60_000])
    await addAgenda('original',first)
    // Retained historic timestamp: test seam only, not a public capture option.
    await scopePostgres(db,'pa',token('pa'),'annual-pa').query(`INSERT INTO ayn_office.annual_agenda_drafts
      (workspace_id,artifact_id,year,creator_subject,creator_mandate_id,captured_at)
      VALUES ('annual-office','archive',$1,'pa','annual-pa',$2)`,[year,new Date(last).toISOString()])
    await db.exec('SET ROLE ayn_staging_iam_agenda')
    const router=annualAgendaRuntimeRoutes(async (a?:string)=>a&&Object.hasOwn(actors,a)
      ?{subject:a,email:a+'@example.invalid',expiresAt:now+7000}:undefined,()=>db,()=>true)
    const request=(url:string,a:Actor,body?:unknown)=>router.request(origin+url+(url.includes('?')?'&':'?')+'mandateId=annual-'+a,{
      method:body?'POST':'GET',headers:{'Cf-Access-Jwt-Assertion':a,Cookie:sessionCookie+'='+token(a),
        ...(body?{Origin:origin,'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,
    },env)
    const archive=annualAgendaArtifactPath('annual-office','archive')
    const evidence=annualAgendaEvidencePath('annual-office','archive')
    expect((await request(evidence,'owner')).status).toBe(404)
    expect((await request(archive,'pa',{action:'request_review'})).status).toBe(204)
    expect((await request(archive,'owner',{action:'review',decision:'approve'})).status).toBe(204)
    expect((await request(archive,'owner',{action:'finalize'})).status).toBe(204)
    const read=await request(evidence,'pa')
    expect(read.status).toBe(200)
    expect(read.headers.get('cache-control')).toBe('private, no-store')
    const initial=annualAgendaEvidenceResponse.parse(await read.json())
    expect(initial).toMatchObject({year,agenda:{id:'archive',total:1},pora:{completed:2,verifiedFinal:0,notVerified:2,finalizedAfterAgendaCapture:0}})
    expect((await request(evidence,'outside')).status).toBe(404)
    expect((await request(evidence+'?mandateId=annual-owner','owner')).status).toBe(400)

    await db.exec('RESET ROLE')
    await addAgenda('late-agenda',first+100_000)
    await db.query(`INSERT INTO ayn_office.pora_event_reports
      (workspace_id,event_id,results,evaluation,follow_up,author_mandate_id,updated_by,updated_at)
      VALUES ('annual-office','first','Private result','Private evaluation','Private follow-up','annual-pa','annual-pa',$1)`,[now-1])
    await db.exec(`UPDATE ayn_office.pora_event_reports SET status='final',version=2,updated_by='annual-owner'
      WHERE workspace_id='annual-office' AND event_id='first'`)
    await db.exec('SET ROLE ayn_staging_iam_agenda')
    const current=annualAgendaEvidenceResponse.parse(await (await request(evidence,'owner')).json())
    expect(current.agenda).toEqual(initial.agenda)
    expect(current.pora).toMatchObject({completed:2,verifiedFinal:1,notVerified:1,finalizedAfterAgendaCapture:1})
    expect(JSON.stringify(current)).not.toMatch(/Private|example\.invalid|private-event/)
    await db.exec('RESET ROLE')
    await db.query("UPDATE ayn_office.sessions SET revoked_at=$1 WHERE subject='pa'",[now])
    await db.exec('SET ROLE ayn_staging_iam_agenda')
    expect((await request(evidence,'pa')).status).toBe(404)
  } finally { await db.close() }
},25000)
