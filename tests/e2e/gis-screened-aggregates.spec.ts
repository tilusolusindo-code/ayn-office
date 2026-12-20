import {createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {expect,test} from '@playwright/test'
import {createPostgresGisLocal} from '../../apps/api/src/postgres-gis-local'
import {createPostgresStaging} from '../../apps/api/src/postgres-staging'
import {sessionCookie} from '../../apps/api/src/access/auth'
import {fixtureLocationLedger} from '../../apps/api/src/gis/fixture-location-ledger'
import {geographicReplayOperatorFixtureRoutes} from '../../apps/api/src/gis/geographic-replay-operator-fixture-routes'
import {geographicReplayOperatorPath,geographicReplayRecorded} from '../../packages/contracts/src/geographic-replay-operator'
import {fixtureBoundaryRegistry} from '../../apps/api/src/gis/fixture-boundary-registry'
import {fixtureAreaAggregateReleases} from '../../apps/api/src/gis/fixture-area-aggregate-release'
import {checksumGeographicBoundaryFixture} from '../../packages/contracts/src/geographic-boundary-provenance'
import {startAccessHarness,testEmail} from '../support/access'

const workspaceId='fixture-office'
const subject='fixture-owner'
const mandateId='fixture-owner-mandate'
const reviewer='fixture-pa'
const reviewMandate='fixture-pa-mandate'
const proof='1'.repeat(64)
const expiresAt=Math.floor(Date.now()/1000)+3600
const identity={subject,email:testEmail(subject),expiresAt}
const actor={identity,mandateId,workspaceId,idHash:createHash('sha256').update(proof).digest('hex')}
const otherActor={identity:{subject:reviewer,email:testEmail(reviewer),expiresAt},mandateId:reviewMandate,workspaceId,
  idHash:createHash('sha256').update('2'.repeat(64)).digest('hex')}
const datasetId='fixture-dapil'
const period={from:'2027-01-01',toExclusive:'2027-02-01'}
const firstCutoff='2027-02-02T00:10:00.000Z'
const lateCutoff='2027-02-03T00:20:00.000Z'
const origin='http://127.0.0.1:4173'
const env={APP_MODE:'development',ACCESS_TEAM_DOMAIN:'ayn-fixture.cloudflareaccess.com',ACCESS_AUDIENCE:'a'.repeat(64)}
const verify=async(jwt?:string)=>jwt===subject?identity:undefined

async function seed(db:PGlite) {
  for(const name of ['0001_iam_foundation','0003_iam_lifecycle','0004_pora_events','0005_agenda',
    '0009_staging_iam_agenda_role','0022_staging_request_scope'])
    await db.exec(await readFile(new URL('../../database/postgres/'+name+'.sql',import.meta.url),'utf8'))
  for(const name of ['gis-location-ledger','gis-boundary-registry','gis-geographic-replay-snapshot','gis-area-aggregate-release'])
    await db.exec(await readFile(new URL('../fixtures/'+name+'.sql',import.meta.url),'utf8'))
  await db.query('INSERT INTO ayn_office.workspaces VALUES ($1,$2)',[workspaceId,'Synthetic office'])
  for(const a of [actor,otherActor]){
    await db.query('INSERT INTO ayn_office.identities VALUES ($1,$2,1)',[a.identity.subject,a.identity.email])
    await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES ($1,$2,1,$3)',
      [a.idHash,a.identity.subject,expiresAt])
  }
  await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at)
    VALUES ($1,$2,$3,'owner',NULL,1,$4),($5,$6,$3,'assistant',$1,1,$4)`,
  [mandateId,subject,workspaceId,expiresAt,reviewMandate,reviewer])
  await db.exec('SET ROLE ayn_gis_fixture_registrar')
  const registry=fixtureBoundaryRegistry(db)
  const releases=fixtureAreaAggregateReleases(db)
  for(const versionId of ['fixture-v1','fixture-v2']){
    const data={
      boundary:{synthetic:true as const,workspaceId,datasetId,boundaryVersion:versionId,
        status:'temporary' as const,crs:'EPSG:4326' as const,validFrom:'2027-01-01',validUntil:null,
        areas:[
          {id:'fixture-east',rectangles:[[[versionId==='fixture-v1'?0:0.5,0],[1,1]]]},
          {id:'fixture-west',rectangles:[[[1,0],[2,1]]]},
          {id:'fixture-north',rectangles:[[[0,1],[1,2]]]},
        ]},
      release:{origin:'synthetic_fixture' as const,releaseId:versionId,releasedOn:'2027-01-01',
        attribution:'Synthetic local evidence',usage:'fixture_only' as const},
    }
    const checksumSha256=await checksumGeographicBoundaryFixture(data)
    const version={datasetId,versionId}
    expect(await registry.propose(actor,{...data,checksumSha256})).toMatchObject({status:'recorded'})
    expect(await registry.transition(otherActor,{version,step:'reviewed',decisionRef:'fixture-review'})).toMatchObject({status:'recorded'})
    expect(await registry.transition(actor,{version,step:'published',decisionRef:'fixture-publish'})).toMatchObject({status:'recorded'})
    for(const layer of ['registered_electors','polling_places']){
      expect(await releases.append(actor,{synthetic:true,layer,releaseId:'fixture-r-'+versionId,
        period:versionId==='fixture-v1'?period:{from:'2027-02-01',toExclusive:'2027-03-01'},
        source:{origin:'synthetic_fixture',usage:'fixture_only',dataset:'fixture-synthetic',edition:versionId,
          publishedOn:'2027-01-01',attribution:'fixture-attribution'},
        boundary:{...version,checksumSha256},cells:[{areaId:'fixture-east',count:12},{areaId:'fixture-west',count:7}],
      })).toMatchObject({status:'recorded'})
    }
  }
  await db.exec('SET ROLE ayn_gis_fixture_writer')
  const ledger=fixtureLocationLedger(db)
  const fact={workspaceId,revision:1,sourceRef:'fixture-operator-intake',precisionM:5,
    recordedAt:'2027-02-02T00:00:00.000Z',activity:{source:'campaign' as const,id:'fixture-private-activity-id',
      occurredAt:'2026-12-31T17:00:00.000Z',location:{kind:'recorded' as const,
        coordinates:[0.25,0.25] as [number,number],administrativeCode:'fixture-admin'}}}
  expect(await ledger.append(fact)).toMatchObject({status:'recorded'})
  await db.exec('SET ROLE ayn_gis_fixture_registrar')
  const operator=geographicReplayOperatorFixtureRoutes(verify,db)
  async function run(asOf:string,status:number) {
    const response=await operator.request(origin+geographicReplayOperatorPath(mandateId,workspaceId),{
      method:'POST',headers:{Origin:origin,'Content-Type':'application/json','Cf-Access-Jwt-Assertion':subject,
        Cookie:sessionCookie+'='+proof},
      body:JSON.stringify({...period,asOf,before:{datasetId,versionId:'fixture-v1'},after:{datasetId,versionId:'fixture-v2'}}),
    },env)
    expect(response.status).toBe(status)
    return geographicReplayRecorded.parse(await response.json()).requestId
  }
  const initialReplay=await run(firstCutoff,201)
  await db.exec('SET ROLE ayn_gis_fixture_writer')
  expect(await ledger.append({...fact,revision:2,correctionReason:'coordinate',recordedAt:'2027-02-03T00:00:00.000Z',
    activity:{...fact.activity,location:{...fact.activity.location,coordinates:[1.25,0.25]}}})).toMatchObject({status:'recorded'})
  await db.exec('SET ROLE ayn_gis_fixture_registrar')
  expect(await run(firstCutoff,200)).toBe(initialReplay)
  const amendedReplay=await run(lateCutoff,201)
  expect(amendedReplay).not.toBe(initialReplay)
  await db.exec('RESET ROLE')
  const beforeRows=(await db.query('SELECT * FROM ayn_gis_fixture.geographic_replay_snapshots ORDER BY request_id')).rows
  expect(beforeRows).toHaveLength(2)
  await db.exec(await readFile(new URL('../fixtures/gis-versioned-runtime-reader.sql',import.meta.url),'utf8'))
  await db.exec('SET ROLE ayn_staging_iam_agenda')
  return {initialReplay,amendedReplay,beforeRows}
}

test('opens independent GIS layers and immutable operator replay history from the map',async({page},info)=>{
  test.slow()
  const harness=await startAccessHarness()
  const postgres=new PGlite()
  let gisCalls=0
  try {
    const {initialReplay,amendedReplay,beforeRows}=await seed(postgres)
    const connect=()=>({query:postgres.query.bind(postgres),transaction:postgres.transaction.bind(postgres),close:async()=>{}})
    const local=createPostgresGisLocal(createPostgresStaging(async jwt=>jwt===subject?identity:undefined,
      connect,undefined,undefined,'development',{gisFixtureReads:true}))
    const db=harness.database
    await db.batch([
      db.prepare('INSERT INTO workspaces VALUES (?,?)').bind(workspaceId,'Ayn GIS synthetic'),
      db.prepare('INSERT INTO identities VALUES (?,?,unixepoch())').bind(subject,identity.email),
      db.prepare(`INSERT INTO mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at)
        VALUES (?,?,?,'owner',NULL,unixepoch()-86400,unixepoch()+2592000)`).bind(mandateId,subject,workspaceId),
    ])
    const access=await harness.assertion(subject)
    await page.route('**/api/v1/**',async route=>{
      const req=route.request()
      const headers=new Headers(await req.allHeaders())
      headers.set('Cf-Access-Jwt-Assertion',access)
      const body=req.postDataBuffer()
      const isGis=new URL(req.url()).pathname.includes('/gis/fixture/')
      let response:Response
      if(isGis){
        expect(req.method()).toBe('GET')
        gisCalls++
        headers.set('Cf-Access-Jwt-Assertion',subject)
        headers.set('Cookie',sessionCookie+'='+proof)
        response=await local.fetch(new Request(req.url(),{headers}),{
          APP_MODE:'development',ACCESS_TEAM_DOMAIN:harness.bindings.ACCESS_TEAM_DOMAIN,
          ACCESS_AUDIENCE:harness.bindings.ACCESS_AUDIENCE,AYN_HYPERDRIVE:{connectionString:'isolated-fixture'},
        })
      } else {
        response=await harness.app.request(req.url(),{method:req.method(),headers,body:body?new Uint8Array(body):undefined},harness.bindings)
      }
      await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),
        body:Buffer.from(await response.arrayBuffer())})
    })
    if(info.project.name==='mobile'){
      await page.setViewportSize({width:320,height:720})
      await page.emulateMedia({colorScheme:'dark'})
    }
    await page.goto('/#gis-title')
    await page.getByRole('button',{name:'Masuk',exact:true}).click()
    const open=page.getByRole('button',{name:'Buka lapisan agregat sintetis'})
    await expect(open).toBeVisible()
    expect(gisCalls).toBe(0)
    await open.click()
    const panel=page.getByRole('region',{name:'Lapisan agregat sintetis'})
    const release=panel.getByLabel('Periode dan rilis')
    await expect(release.getByRole('option')).toHaveCount(3)
    await panel.getByLabel('Versi batas').selectOption('fixture-dapil/fixture-v2')
    await expect(release.getByRole('option')).toHaveCount(2)
    await release.selectOption('fixture-r-fixture-v2')
    const dpt=panel.getByRole('table',{name:'DPT sintetis per wilayah'})
    await expect(dpt).toBeVisible()
    await expect(dpt.getByRole('row',{name:/fixture-west/})).toContainText('Tidak ditampilkan')
    await expect(dpt.getByRole('row',{name:/fixture-north/})).toContainText('Tidak tersedia')
    await expect(dpt.getByRole('row',{name:/fixture-east/})).toContainText('12')
    await expect(panel.getByText('Sumber fixture-synthetic', {exact:false})).toContainText('edisi fixture-v2')
    await expect(panel.getByText('2027-02-01 sampai sebelum 2027-03-01 WIB · Cakupan sebagian wilayah.',{exact:true})).toBeVisible()
    await panel.getByLabel('Wilayah pada rilis').selectOption('fixture-east')
    await expect(dpt.getByRole('row',{name:/fixture-west/})).toHaveCount(0)
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1)
    await panel.getByLabel('Lapisan statistik').selectOption('polling_places')
    await expect(dpt).toHaveCount(0)
    await release.selectOption('fixture-r-fixture-v1')
    await expect(panel.getByRole('columnheader',{name:'Jumlah (lokasi TPS)'})).toBeVisible()
    await panel.getByLabel('Lapisan statistik').selectOption('population')
    await expect(panel.getByRole('status')).toHaveText('Belum ada rilis untuk lapisan ini.')
    await page.getByRole('button',{name:'Tutup lapisan agregat sintetis'}).click()
    await expect(panel).toHaveCount(0)
    const callsBeforeHistory=gisCalls
    await page.getByRole('button',{name:'Buka histori penghitungan sintetis'}).click()
    const history=page.getByRole('region',{name:'Histori penghitungan sintetis'})
    const saved=history.getByLabel('Periode dan waktu penghitungan')
    await expect(saved.getByRole('option')).toHaveCount(3)
    expect(gisCalls-callsBeforeHistory).toBe(1)
    await saved.selectOption(initialReplay)
    const details=history.getByRole('article',{name:'Hasil penghitungan tersimpan'})
    await expect(details).toContainText(/Sumber fixture-location-ledger.*fixture-activity-boundary-replay-v1/)
    await expect(details).not.toContainText('fixture-private-activity-id')
    const beforeRegion=details.getByRole('region',{name:'Sebelum perubahan batas'})
    const afterRegion=details.getByRole('region',{name:'Sesudah perubahan batas'})
    await expect(beforeRegion.getByRole('row',{name:/fixture-east/}).getByRole('cell')).toHaveText(['0','0','1'])
    await expect(afterRegion).toContainText('0 dari 1 kegiatan terpetakan')
    await expect(afterRegion).toContainText('di luar 1')
    await saved.selectOption(amendedReplay)
    await expect(afterRegion).toContainText('1 dari 1 kegiatan terpetakan')
    await expect(afterRegion.getByRole('row',{name:/fixture-west/}).getByRole('cell')).toHaveText(['0','0','1'])
    await afterRegion.getByText('Rilis dan checksum sesudah',{exact:true}).click()
    await expect(afterRegion.getByText('atribusi Synthetic local evidence',{exact:false})).toBeVisible()
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1)
    await postgres.exec('RESET ROLE')
    expect((await postgres.query('SELECT * FROM ayn_gis_fixture.geographic_replay_snapshots ORDER BY request_id')).rows)
      .toEqual(beforeRows)
  } finally {
    await postgres.close()
    await harness.runtime.dispose()
  }
})
