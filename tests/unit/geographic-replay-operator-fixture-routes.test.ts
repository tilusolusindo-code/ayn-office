import {readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {PGlite} from '@electric-sql/pglite'
import {afterAll,beforeAll,expect,it} from 'vitest'
import {fixtureBoundaryRegistry} from '../../apps/api/src/gis/fixture-boundary-registry'
import {fixtureLocationLedger} from '../../apps/api/src/gis/fixture-location-ledger'
import {checksumGeographicBoundaryFixture} from '../../packages/contracts/src/geographic-boundary-provenance'

import {sessionCookie} from '../../apps/api/src/access/auth'
import {createPostgresGisLocal} from '../../apps/api/src/postgres-gis-local'
import {createPostgresStaging} from '../../apps/api/src/postgres-staging'
import {geographicReplayOperatorPath,geographicReplayRecorded} from '../../packages/contracts/src/geographic-replay-operator'
import {geographicReplayOperatorFixtureRoutes} from '../../apps/api/src/gis/geographic-replay-operator-fixture-routes'
import {versionedGisFixtureIndex,versionedGisPath,versionedGisReplayResponse} from '../../packages/contracts/src/versioned-gis-fixture'

let db:PGlite
let app:ReturnType<typeof geographicReplayOperatorFixtureRoutes>
const workspaceId='fixture-office'
const owner='fixture-owner'
const pa='fixture-pa'
const other='fixture-other-owner'
const tokens:Record<string,string>={[owner]:'1',[pa]:'2',[other]:'3'}
const token=(person:string)=>tokens[person]!.repeat(64)
const expiry=Math.floor(Date.now()/1000)+3600
const actor=(subject=owner)=>({
  workspaceId:subject===other?'fixture-other':workspaceId,identity:{subject,email:subject+'@example.invalid',expiresAt:expiry},
  mandateId:subject+'-mandate',idHash:createHash('sha256').update(token(subject)).digest('hex'),
})
const before={datasetId:'fixture-dapil',versionId:'fixture-v1'}
const after={datasetId:'fixture-dapil',versionId:'fixture-v2'}
const future={datasetId:'fixture-dapil',versionId:'fixture-v3'}
const cutoff='2028-01-02T18:00:00.000Z'
const laterCutoff='2028-01-03T18:00:00.000Z'
const input={from:'2027-01-01',toExclusive:'2028-01-01',asOf:cutoff,before,after}
const earlier={...input,from:'2026-01-01',toExclusive:input.from}
const occurredAt='2026-12-31T17:00:00.000Z'
const geometry=(key:typeof before,area:string)=>({
  boundary:{synthetic:true,workspaceId,datasetId:key.datasetId,boundaryVersion:key.versionId,
    status:'temporary',crs:'EPSG:4326',validFrom:'2027-01-01',validUntil:null,
    areas:[{id:area,rectangles:[[[0,0],[1,1]]]}]},
  release:{origin:'synthetic_fixture',releaseId:'fixture-release',releasedOn:'2026-12-31',
    attribution:'Synthetic local evidence',usage:'fixture_only'},
})
const activity={
  source:'pora' as const,id:'fixture-activity',occurredAt,
  location:{kind:'recorded' as const,coordinates:[0.5,0.5] as [number,number],administrativeCode:'fixture-code'},
}
const initial={workspaceId,revision:1,sourceRef:'fixture-ingest',precisionM:6,recordedAt:'2027-01-02T17:00:00.000Z',activity}
const previous={...initial,activity:{...activity,source:'office_agenda' as const,id:'fixture-previous-december',
  occurredAt:'2026-12-31T16:59:59.999Z'}}

beforeAll(async()=>{
  db=new PGlite()
  for(const name of ['0001_iam_foundation','0003_iam_lifecycle','0004_pora_events','0005_agenda',
    '0009_staging_iam_agenda_role','0022_staging_request_scope'])
    await db.exec(await readFile(new URL('../../database/postgres/'+name+'.sql',import.meta.url),'utf8'))
  for(const name of ['gis-location-ledger','gis-boundary-registry','gis-geographic-replay-snapshot','gis-area-aggregate-release'])
    await db.exec(await readFile(new URL('../fixtures/'+name+'.sql',import.meta.url),'utf8'))
  await db.exec("INSERT INTO ayn_office.workspaces VALUES ('fixture-office','Synthetic office'),('fixture-other','Separate office')")
  for(const subject of [owner,pa,other]){
    const current=actor(subject)
    await db.query('INSERT INTO ayn_office.identities VALUES ($1,$2,1)',[subject,current.identity.email])
    await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES ($1,$2,1,$3)',
      [current.idHash,subject,expiry])
  }
  await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at)
    VALUES ('fixture-owner-mandate','fixture-owner','fixture-office','owner',NULL,1,$1),
      ('fixture-pa-mandate','fixture-pa','fixture-office','assistant','fixture-owner-mandate',1,$1),
      ('fixture-other-owner-mandate','fixture-other-owner','fixture-other','owner',NULL,1,$1)`,[expiry])
  expect(await fixtureLocationLedger(db).append(initial)).toMatchObject({status:'recorded'})
  expect(await fixtureLocationLedger(db).append(previous)).toMatchObject({status:'recorded'})
  await db.exec('SET ROLE ayn_gis_fixture_registrar')
  const r=fixtureBoundaryRegistry(db)
  for(const [version,area] of [[before,'fixture-west'],[after,'fixture-east'],[future,'fixture-future']] as const){
    const data=geometry(version,area)
    expect(await r.propose(actor(),{...data,checksumSha256:await checksumGeographicBoundaryFixture(data)}))
      .toMatchObject({status:'recorded'})
    if(version===future)continue
    expect(await r.transition(actor(pa),{version,step:'reviewed',decisionRef:'fixture-review'}))
      .toMatchObject({status:'recorded'})
    expect(await r.transition(actor(),{version,step:'published',decisionRef:'fixture-publish'}))
      .toMatchObject({status:'recorded'})
  }
  expect(await r.transition(actor(),{version:before,step:'archived',decisionRef:'fixture-archive'}))
    .toMatchObject({status:'recorded'})
  app=geographicReplayOperatorFixtureRoutes(verify,db)
},45000)
afterAll(async()=>{await db?.close()})

const verify=async(subject?:string)=>subject&&Object.hasOwn(tokens,subject)?actor(subject).identity:undefined
const origin='https://ayn-gis-operator.example.invalid'
const env={APP_MODE:'development',ACCESS_TEAM_DOMAIN:'ayn-fixture.cloudflareaccess.com',ACCESS_AUDIENCE:'a'.repeat(64)}
const base=geographicReplayOperatorPath(owner+'-mandate',workspaceId)
type RequestOptions={subject?:string|null;path?:string;origin?:string|null;mode?:string;contentType?:string;
  raw?:string;length?:string}
function headersFor(subject:string|null){
  const headers=new Headers()
  if(subject){headers.set('Cf-Access-Jwt-Assertion',subject);headers.set('Cookie',sessionCookie+'='+token(subject))}
  return headers
}
function request(opts:RequestOptions={},body:unknown=input){
  const headers=headersFor(opts.subject===undefined?owner:opts.subject)
  if(opts.origin!==null)headers.set('Origin',opts.origin??origin)
  headers.set('Content-Type',opts.contentType??'application/json')
  if(opts.length)headers.set('Content-Length',opts.length)
  const url=new URL(opts.path??base,origin)
  if(url.origin!==origin)throw new Error('Expected same synthetic origin URL')
  return app.fetch(new Request(url,{method:'POST',headers,body:opts.raw??JSON.stringify(body)}),
    {...env,APP_MODE:opts.mode??env.APP_MODE})
}

it('does not write for unauthorized actors, undeclared mounts, unrelated origin or invalid inputs',async()=>{
  for(const [opts,body,status] of [
    [{subject:null},input,401],
    [{subject:pa},input,404],
    [{subject:other,path:geographicReplayOperatorPath(other+'-mandate','fixture-other')},input,404],
    [{origin:'https://another-fixture.example.invalid'},input,403],
    [{origin:null},input,403],
    [{mode:'production'},input,404],
    [{mode:'staging'},input,404],
    [{contentType:'text/plain'},input,415],
    [{path:base+'?test=1'},input,400],
    [{raw:'{"from":'},input,400],
    [{}, {...input,after:before}, 400],
    [{}, {...input,after:future}, 404],
    [{}, {...input,asOf:'2027-01-02T18:00:00+07:00'}, 400],
    [{}, {...input,toExclusive:'2035-01-01'}, 400],
    [{}, {...input,force:true}, 400],
    [{raw:JSON.stringify({...input,from:'x'.repeat(2500)}),length:'100'},input,413],
  ] as const){
    const response=await request(opts,body)
    expect(response.status).toBe(status)
    expect(response.headers.get('cache-control')).toBe('no-store')
  }
  expect((await db.query('SELECT count(*)::int AS n FROM ayn_gis_fixture.geographic_replay_snapshots')).rows)
    .toEqual([{n:0}])
})

it('publishes separate synthetic WIB years, preserving both and the corrected parallel replay through the local read Worker',async()=>{
  const first=await request()
  expect(first.status).toBe(201)
  const output=geographicReplayRecorded.parse(await first.json())
  expect(output).toMatchObject({synthetic:true,status:'recorded'})
  const retry=await request()
  expect(retry.status).toBe(200)
  expect(geographicReplayRecorded.parse(await retry.json())).toEqual({...output,status:'replayed'})
  const earlierResponse=await request({},earlier)
  expect(earlierResponse.status).toBe(201)
  const earlierOutput=geographicReplayRecorded.parse(await earlierResponse.json())
  expect(earlierOutput.requestId).not.toBe(output.requestId)
  const storedSql='SELECT request_id,fact_hash,payload,processed_at FROM ayn_gis_fixture.geographic_replay_snapshots ORDER BY request_id'
  const original=(await db.query<{request_id:string;fact_hash:string}>(storedSql)).rows
  expect(original).toHaveLength(2)

  await db.exec('SET ROLE ayn_gis_fixture_writer')
  const correction={...initial,revision:2,recordedAt:'2028-01-03T17:00:00.000Z',sourceRef:'fixture-correction',precisionM:null,
    correctionReason:'withheld',activity:{...activity,location:{kind:'missing',reason:'withheld'}}} as const
  const ledger=fixtureLocationLedger(db)
  expect(await ledger.append(correction)).toMatchObject({status:'recorded'})
  expect(await ledger.append(correction)).toEqual({status:'replayed',revision:2})
  const [priorFacts,currentFacts,correctedFacts]=await Promise.all([
    ledger.asOf({workspaceId,...earlier}),ledger.asOf({workspaceId,...input}),
    ledger.asOf({workspaceId,...input,asOf:laterCutoff}),
  ])
  expect(priorFacts.facts.map(({id,revision})=>({id,revision}))).toEqual([{id:previous.activity.id,revision:1}])
  expect(currentFacts.facts.map(({id,revision})=>({id,revision}))).toEqual([{id:activity.id,revision:1}])
  expect(correctedFacts.facts.map(({id,revision})=>({id,revision}))).toEqual([{id:activity.id,revision:2}])
  await db.exec('SET ROLE ayn_gis_fixture_registrar')
  const retryAfterCorrection=await request()
  expect(retryAfterCorrection.status).toBe(200)
  expect(geographicReplayRecorded.parse(await retryAfterCorrection.json())).toEqual({...output,status:'replayed'})
  const retryEarlier=await request({},earlier)
  expect(retryEarlier.status).toBe(200)
  expect(geographicReplayRecorded.parse(await retryEarlier.json())).toEqual({...earlierOutput,status:'replayed'})
  expect((await db.query(storedSql)).rows).toEqual(original)

  const newInput={...input,asOf:laterCutoff}
  const later=await request({},newInput)
  expect(later.status).toBe(201)
  const laterOutput=geographicReplayRecorded.parse(await later.json())
  expect(laterOutput.requestId).not.toBe(output.requestId)
  const laterRetry=await request({},newInput)
  expect(laterRetry.status).toBe(200)
  expect(geographicReplayRecorded.parse(await laterRetry.json())).toEqual({...laterOutput,status:'replayed'})
  const parallel=(await db.query<{request_id:string;fact_hash:string}>(storedSql)).rows
  expect(parallel).toHaveLength(3)
  expect(parallel.filter(row=>row.request_id!==laterOutput.requestId)).toEqual(original)
  expect(parallel.find(row=>row.request_id===laterOutput.requestId)?.fact_hash)
    .not.toBe(original.find(row=>row.request_id===output.requestId)?.fact_hash)

  await db.exec('SET ROLE ayn_gis_fixture_writer')
  expect(await fixtureLocationLedger(db).append({...initial,activity:{...activity,id:'fixture-backdated-source'}}))
    .toMatchObject({status:'recorded'})
  await db.exec('SET ROLE ayn_gis_fixture_registrar')
  const conflict=await request()
  expect(conflict.status).toBe(409)
  expect(await conflict.json()).toEqual({error:{code:'source_conflict'}})
  expect((await db.query(storedSql)).rows).toEqual(parallel)

  await db.exec('RESET ROLE')
  const sourceSql='SELECT * FROM ayn_gis_fixture.location_facts ORDER BY workspace_id,source,activity_id,revision'
  const source=(await db.query(sourceSql)).rows
  await db.exec(await readFile(new URL('../fixtures/gis-versioned-runtime-reader.sql',import.meta.url),'utf8'))
  await db.exec('SET ROLE ayn_staging_iam_agenda')
  const connect=()=>({query:db.query.bind(db),transaction:db.transaction.bind(db),close:async()=>{}})
  const reader=createPostgresGisLocal(createPostgresStaging(verify,connect,undefined,undefined,'development',{gisFixtureReads:true}))
  const fetchRead=(requestId:string,method='GET')=>reader.fetch(new Request('http://127.0.0.1:4173'+base+'/'+requestId,{
    headers:headersFor(owner),method,
  }),{...env,AYN_HYPERDRIVE:{connectionString:'isolated-fixture'}})
  const indexResponse=await reader.fetch(new Request('http://127.0.0.1:4173'+versionedGisPath(owner+'-mandate',workspaceId),{
    headers:headersFor(owner),
  }),{...env,AYN_HYPERDRIVE:{connectionString:'isolated-fixture'}})
  expect(indexResponse.status).toBe(200)
  const index=versionedGisFixtureIndex.parse(await indexResponse.json())
  expect(index.replays.map(({period})=>period)).toHaveLength(3)
  expect(index.replays).toEqual(expect.arrayContaining([
    expect.objectContaining({requestId:earlierOutput.requestId,period:{from:earlier.from,toExclusive:earlier.toExclusive}}),
    expect.objectContaining({requestId:output.requestId,period:{from:input.from,toExclusive:input.toExclusive}}),
    expect.objectContaining({requestId:laterOutput.requestId,period:{from:input.from,toExclusive:input.toExclusive}}),
  ]))
  const priorResponse=await fetchRead(earlierOutput.requestId)
  expect(priorResponse.status).toBe(200)
  const priorSnapshot=versionedGisReplayResponse.parse(await priorResponse.json())
  expect(priorSnapshot.payload).toMatchObject({period:{from:earlier.from,toExclusive:earlier.toExclusive},factsCutoff:cutoff,
    before:{total:1,mapped:1,byArea:[{counts:{office_agenda:1,pora:0,campaign:0}}]},
    after:{total:1,mapped:1,byArea:[{counts:{office_agenda:1,pora:0,campaign:0}}]},
    changed:{movedBetweenAreas:1,gainedArea:0,lostArea:0},
  })
  const oldResponse=await fetchRead(output.requestId)
  expect(oldResponse.status).toBe(200)
  const oldSnapshot=versionedGisReplayResponse.parse(await oldResponse.json())
  expect(oldSnapshot).toMatchObject({requestId:output.requestId,payload:{
    factsCutoff:cutoff,before:{total:1,mapped:1,byArea:[{counts:{pora:1,office_agenda:0,campaign:0}}]},
    after:{total:1,mapped:1,byArea:[{counts:{pora:1,office_agenda:0,campaign:0}}]},
  }})
  const newResponse=await fetchRead(laterOutput.requestId)
  expect(newResponse.status).toBe(200)
  const newSnapshot=versionedGisReplayResponse.parse(await newResponse.json())
  expect(newSnapshot).toMatchObject({requestId:laterOutput.requestId,payload:{
    factsCutoff:laterCutoff,before:{total:1,mapped:0,unmatched:{missing:1}},
    after:{total:1,mapped:0,unmatched:{missing:1}},
  }})
  for(const [receipt,period] of [[priorSnapshot,earlier],[oldSnapshot,input],[newSnapshot,input]] as const){
    expect(receipt.processedAt).toMatch(/^20[0-9]{2}-/)
    expect(receipt.payload).toMatchObject({
      definition:'fixture-activity-boundary-replay-v1',timezone:'Asia/Jakarta',
      period:{from:period.from,toExclusive:period.toExclusive},source:{datasetId:'fixture-location-ledger'},
      before:{boundary:{datasetId:before.datasetId,boundaryVersion:before.versionId}},
      after:{boundary:{datasetId:after.datasetId,boundaryVersion:after.versionId}},
    })
    expect(receipt).not.toHaveProperty('factHash')
    expect(JSON.stringify(receipt)).not.toMatch(/"fixture-previous-december"|"fixture-activity"|fixture-ingest|fixture-correction|"revision"|"coordinates"/)
  }
  expect(oldSnapshot.payload.source.datasetVersion).not.toBe(newSnapshot.payload.source.datasetVersion)
  expect(oldSnapshot.payload.provenance).toEqual(newSnapshot.payload.provenance)
  expect((await fetchRead(output.requestId,'POST')).status).toBe(404)
  await db.exec('RESET ROLE')
  expect((await db.query(storedSql)).rows).toEqual(parallel)
  expect((await db.query(sourceSql)).rows).toEqual(source)
},20_000)
