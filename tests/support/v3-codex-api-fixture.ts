import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {sessionCookie} from '../../apps/api/src/access/auth'
import {hashToken} from '../../apps/api/src/access/repository'
import {syntheticAgendaPipeline} from '../../apps/api/src/analytics/synthetic-agenda-pipeline'
import {wibRehearsalSchedule} from '../../apps/api/src/analytics/wib-snapshot-rehearsal'
import {executiveSnapshotFixtureRoutes} from '../../apps/api/src/analytics/executive-snapshot-routes'
import {campaignOperationsFixtureRoutes} from '../../apps/api/src/campaign/register-routes'
import {campaignPlanLifecycleFixtureRoutes} from '../../apps/api/src/campaign/fixture-plan-routes'
import {annualExecutiveReportFixtureRoutes} from '../../apps/api/src/analytics/annual-executive-report-routes'

const origin='https://ayn-v3-fixture.example.invalid'
const civilDay='2027-01-01'
const schedule=wibRehearsalSchedule(civilDay)
const campaignStart=Date.parse('2026-12-10T09:00:00+07:00')
const iso=(value:number)=>new Date(value).toISOString()
const env={APP_MODE:'development',ACCESS_TEAM_DOMAIN:'ayn-fixture.cloudflareaccess.com',ACCESS_AUDIENCE:'a'.repeat(64)}
const principals={owner:'1',lead:'2',other:'3',assistant:'4'} as const
type Principal=keyof typeof principals
const token=(p:Principal)=>principals[p].repeat(64)

/**
 * In-process bridge for Codex browser tests. Only synthesized identities and fresh
 * PGlite data; no local port, upstream requests, network credentials, or Worker mount.
 * Never forward browser credentials to this bridge.
 */
export async function openV3CodexApiFixture() {
  const db=new PGlite()
  const expiresAt=Math.floor(Date.now()/1000)+3600
  try {
    for(const name of ['0001_iam_foundation','0003_iam_lifecycle','0005_agenda','0009_staging_iam_agenda_role']) {
      await db.exec(await readFile(new URL('../../database/postgres/'+name+'.sql',import.meta.url),'utf8'))
    }
    for(const name of ['wib-analytics-rehearsal','campaign-register','campaign-completion','campaign-plan-lifecycle']){
      await db.exec(await readFile(new URL('../fixtures/'+name+'.sql',import.meta.url),'utf8'))
    }
    await db.exec(`
      INSERT INTO ayn_office.workspaces VALUES ('fixture-office','Demo Office'),('fixture-other','Other Demo');
      INSERT INTO ayn_office.access_events VALUES ('fixture-office','fixture-event','Event Synthetic');
      INSERT INTO ayn_campaign_fixture.campaigns VALUES ('fixture-office','fixture-campaign','fixture-event');
    `)
    for(const p of Object.keys(principals) as Principal[]){
      await db.query('INSERT INTO ayn_office.identities VALUES ($1,$2,1)',[p,p+'@example.invalid'])
      await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES ($1,$2,1,$3)',[await hashToken(token(p)),p,expiresAt])
    }
    await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,event_id,role,parent_id,starts_at,expires_at) VALUES
      ('fixture-owner','owner','fixture-office',NULL,'owner',NULL,1,$1),
      ('fixture-assistant','assistant','fixture-office',NULL,'assistant','fixture-owner',1,$1),
      ('fixture-lead','lead','fixture-office','fixture-event','event_lead','fixture-assistant',1,$1),
      ('fixture-other-owner','other','fixture-other',NULL,'owner',NULL,1,$1)`,[expiresAt])
    await db.query(`INSERT INTO ayn_campaign_fixture.entries VALUES
      ('fixture-office','fixture-campaign','fixture-visit','Kunjungan contoh','visit','planned',$1,$2,NULL,NULL,1),
      ('fixture-office','fixture-campaign','fixture-activity','Kegiatan contoh','activity','completed',$3,$4,$3,NULL,1)
    `,[campaignStart,campaignStart+3600000,campaignStart+7200000,campaignStart+10800000])

    await db.query(`INSERT INTO ayn_analytics_rehearsal.source_manifests
      (workspace_id,business_date,revision,announced_at_ms,completed_through_ms,expected_ids)
      VALUES ('fixture-office',$1,1,$2,$2,'["fixture-office-meeting","fixture-cancelled"]')`,[civilDay,schedule.toMs])
    await db.query(`INSERT INTO ayn_analytics_rehearsal.source_agenda_rows
      (workspace_id,business_date,revision,agenda_id,starts_at_ms,received_at_ms,visibility,status)
      VALUES ('fixture-office',$1,1,'fixture-office-meeting',$2,$3,'office','scheduled'),
             ('fixture-office',$1,1,'fixture-cancelled',$2,$3,'office','cancelled')`,[civilDay,schedule.fromMs,schedule.toMs])
    const pipeline=syntheticAgendaPipeline(db)
    const published={synthetic:true,workspaceId:'fixture-office',businessDate:civilDay,metricVersion:'v1'}
    const capture=await pipeline.capture({...published,runAt:iso(schedule.analyticsAtMs)})
    const report=await pipeline.executiveReport({...published,runAt:iso(schedule.reportAtMs)})
    if(capture.status!=='captured'||report.status!=='published')throw new Error('Synthetic report initialization failed')
    await db.exec(`GRANT USAGE ON SCHEMA ayn_analytics_rehearsal TO ayn_staging_iam_agenda;
      GRANT SELECT ON ALL TABLES IN SCHEMA ayn_analytics_rehearsal TO ayn_staging_iam_agenda;
      SET ROLE ayn_staging_iam_agenda;`)

    const verify=async (subject?:string)=>subject&&Object.hasOwn(principals,subject)
      ?{subject,email:subject+'@example.invalid',expiresAt}:undefined
    const campaign=campaignOperationsFixtureRoutes(verify,db)
    const campaignPlan=campaignPlanLifecycleFixtureRoutes(verify,db)
    const simulatedNow=()=>wibRehearsalSchedule('2027-01-02').reportAtMs
    const snapshots=executiveSnapshotFixtureRoutes(verify,()=>db,simulatedNow)
    const annual=annualExecutiveReportFixtureRoutes(verify,()=>db,simulatedNow)
    return {
      async request(path:string,actor:Principal|null='owner',method='GET',body?:unknown) {
        const url=new URL(path,origin)
        if(url.origin!==origin||url.hash||!path.startsWith('/')||path.startsWith('//'))throw new Error('Expected a synthetic API path')
        const campaigns=method==='GET'&&/^\/api\/v1\/campaigns\/[^/]+\/[^/]+\/(register|mandate|reconciliation)$/.test(url.pathname)
        const completion=method==='POST'&&/^\/api\/v1\/campaigns\/[^/]+\/[^/]+\/completion$/.test(url.pathname)
        const plan=method==='POST'&&/^\/api\/v1\/campaigns\/[^/]+\/[^/]+\/plan$/.test(url.pathname)
        const snapshot=method==='GET'&&/^\/api\/v1\/workspaces\/[^/]+\/analytics\/executive-snapshot(\/status)?$/.test(url.pathname)
        const annualReport=method==='GET'&&/^\/api\/v1\/workspaces\/[^/]+\/analytics\/annual-executive-report$/.test(url.pathname)
        if(!campaigns&&!completion&&!plan&&!snapshot&&!annualReport)return Response.json({error:{code:'not_found'}},{status:404,headers:{'Cache-Control':'no-store'}})
        const headers=new Headers()
        if(actor){headers.set('Cf-Access-Jwt-Assertion',actor);headers.set('Cookie',sessionCookie+'='+token(actor))}
        if(completion||plan){headers.set('Origin',origin);headers.set('Content-Type','application/json')}
        return (plan?campaignPlan:campaigns||completion?campaign:annualReport?annual:snapshots).fetch(new Request(url,{
          method,headers,body:completion||plan?JSON.stringify(body):undefined,
        }),env)
      },
      close:()=>db.close(),
    }
  } catch(error) {
    await db.close()
    throw error
  }
}
