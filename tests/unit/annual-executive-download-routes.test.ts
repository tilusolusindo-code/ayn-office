import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {afterAll,beforeAll,expect,it} from 'vitest'
import {annualExecutiveArtifactsFixture} from '../../apps/api/src/analytics/annual-executive-artifacts'
import {sessionCookie} from '../../apps/api/src/access/auth'
import {hashToken} from '../../apps/api/src/access/repository'
import {annualExecutiveDownloadFixtureRoutes} from '../../apps/api/src/analytics/annual-executive-download-routes'
import type {QueryClient} from '../../apps/api/src/access/postgres-delegation'
import {wibRehearsalSchedule} from '../../apps/api/src/analytics/wib-snapshot-rehearsal'

let db:PGlite
const workspace='fixture-office'
const clock=wibRehearsalSchedule('2027-01-01').reportAtMs
const fixture={year:'2026',metricVersion:'v1'}
const roles={owner:'a',assistant:'b',outsider:'c'} as const
const expiresAt=4102444800
const origin='https://ayn-archive-fixture.example.invalid'
const token=(who:keyof typeof roles)=>roles[who].repeat(64)
const hashes=new Map<string,string>()
const lifecycle=(who:keyof typeof roles,at=clock,scope=workspace)=>annualExecutiveArtifactsFixture(
  db,{subject:who,email:who+'@example.invalid',expiresAt},hashes.get(who) ?? '',scope,()=>at,
)
beforeAll(async()=>{
  db=new PGlite()
  for(const f of ['0001_iam_foundation','0003_iam_lifecycle','0005_agenda','0009_staging_iam_agenda_role'])
    await db.exec(await readFile(new URL('../../database/postgres/'+f+'.sql',import.meta.url),'utf8'))
  for(const f of ['wib-analytics-rehearsal','annual-executive-artifacts','annual-executive-download-audit'])
    await db.exec(await readFile(new URL('../fixtures/'+f+'.sql',import.meta.url),'utf8'))
  await db.exec("INSERT INTO ayn_office.workspaces VALUES ('fixture-office','Fixture'),('fixture-other','Other');")
  for(const [who,key] of Object.entries(roles)){
    const hash=await hashToken(key.repeat(64))
    hashes.set(who,hash)
    await db.query('INSERT INTO ayn_office.identities VALUES ($1,$2,1)',[who,who+'@example.invalid'])
    await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES ($1,$2,1,$3)',[hash,who,expiresAt])
  }
  await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at) VALUES
    ('fixture-owner','owner','fixture-office','owner',NULL,1,$1),
    ('fixture-assistant','assistant','fixture-office','assistant','fixture-owner',1,$1),
    ('fixture-other','outsider','fixture-other','owner',NULL,1,$1)
  `,[expiresAt])
  await db.exec(`
    INSERT INTO ayn_analytics_rehearsal.snapshots
    SELECT 'fixture-office',d::date,'v1',
      extract(epoch FROM d-interval '31 hour')::bigint*1000,extract(epoch FROM d-interval '7 hour')::bigint*1000,
      extract(epoch FROM d-interval '4 hour')::bigint*1000,extract(epoch FROM d-interval '7 hour')::bigint*1000,
      'fixture-rev-1',CASE WHEN d::date='2027-01-01' THEN 5 ELSE 0 END
    FROM generate_series(timestamp '2026-01-02',timestamp '2027-01-01',interval '1 day') series(d);
    INSERT INTO ayn_analytics_rehearsal.reports
    SELECT workspace_id,business_date,metric_version,captured_at_ms+10800000 FROM ayn_analytics_rehearsal.snapshots;
    GRANT SELECT ON ayn_analytics_rehearsal.snapshots,ayn_analytics_rehearsal.reports TO ayn_staging_iam_agenda;
    SET ROLE ayn_staging_iam_agenda;
  `)
},20000)
afterAll(()=>db?.close())

async function request({
  artifact='fixture-download',format='pdf',who='assistant',scope=workspace,mode='development',
  from=origin,method='POST',query='',body,client=db,
}:{
  artifact?:string;format?:string;who?:keyof typeof roles|null;scope?:string;mode?:string;
  from?:string;method?:string;query?:string;body?:string;client?:QueryClient;
}={}){
  const verify=async (subject?:string)=>subject&&Object.hasOwn(roles,subject)
    ?{subject,email:subject+'@example.invalid',expiresAt}:undefined
  const route=annualExecutiveDownloadFixtureRoutes(verify,()=>client,()=>clock+5000)
  const headers=new Headers({Origin:from})
  if(who){
    headers.set('Cf-Access-Jwt-Assertion',who)
    headers.set('Cookie',sessionCookie+'='+token(who))
  }
  return route.fetch(new Request(origin+`/api/v1/workspaces/${scope}/analytics/annual-executive-artifacts/${artifact}/download/${format}`+query,{
    method,headers,body,
  }),{APP_MODE:mode,ACCESS_TEAM_DOMAIN:'ayn-fixture.cloudflareaccess.com',ACCESS_AUDIENCE:'a'.repeat(64)})
}

it('serves only an exact signed-off final as an attachment and appends one scoped preparation record per format',async()=>{
  const id='fixture-download'
  const pa=lifecycle('assistant')
  const owner=lifecycle('owner',clock+1000)
  expect(await pa.draft(id,fixture)).toBe(true)
  expect((await request()).status).toBe(404)
  expect(await owner.review(id,'approve')).toBe(true)
  expect((await request()).status).toBe(404)
  expect(await owner.finalize(id)).toBe(true)

  for(const [format,mime,magic] of [
    ['pdf','application/pdf',[0x25,0x50,0x44,0x46]],
    ['xlsx','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',[0x50,0x4b,0x03,0x04]],
  ] as const){
    const response=await request({format})
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe(mime)
    expect(response.headers.get('cache-control')).toContain('no-store')
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    expect(response.headers.get('content-disposition')).toBe(`attachment; filename="ayn-agenda-fixture-2026-v1.${format}"`)
    expect([...new Uint8Array(await response.arrayBuffer()).slice(0,4)]).toEqual(magic)
  }

  expect((await request({who:null})).status).toBe(401)
  expect((await request({from:'https://different.example.invalid'})).status).toBe(403)
  expect((await request({scope:'fixture-other'})).status).toBe(404)
  expect((await request({who:'outsider'})).status).toBe(404)
  expect((await request({mode:'production'})).status).toBe(404)
  expect((await request({method:'GET'})).status).toBe(404)
  expect((await request({query:'?artifactVersion=old'})).status).toBe(400)
  expect((await request({body:'requested data'})).status).toBe(400)
  expect((await request({format:'csv'})).status).toBe(400)
  const failAudit:QueryClient={query:(sql,params)=>{
    if(sql.includes('INSERT INTO ayn_analytics_rehearsal.annual_download_audit'))throw new Error('Audit unavailable')
    return db.query(sql,params)
  }}
  const blocked=await request({format:'xlsx',client:failAudit})
  expect(blocked.status).toBe(503)
  expect(blocked.headers.get('content-disposition')).toBeNull()
  expect(await blocked.json()).toEqual({error:{code:'unavailable'}})

  await expect(db.query('UPDATE ayn_analytics_rehearsal.annual_download_audit SET requested_format=\'pdf\''))
    .rejects.toMatchObject({code:'42501'})
  await db.exec('RESET ROLE')
  const {rows}=await db.query(`
    SELECT workspace_id,artifact_id,actor_subject,requested_format,prepared_at_ms::double precision
    FROM ayn_analytics_rehearsal.annual_download_audit ORDER BY id`)
  expect(rows).toEqual(['pdf','xlsx'].map(requested_format=>({
    workspace_id:workspace,artifact_id:id,actor_subject:'assistant',requested_format,prepared_at_ms:clock+5000,
  })))
})
