import {readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {PGlite} from '@electric-sql/pglite'
import {afterAll,beforeAll,expect,it} from 'vitest'
import {fixtureBoundaryRegistry} from '../../apps/api/src/gis/fixture-boundary-registry'
import {fixtureLocationLedger} from '../../apps/api/src/gis/fixture-location-ledger'
import {persistFixtureGeographicReplay} from '../../apps/api/src/gis/fixture-geographic-replay-snapshot'
import {checksumGeographicBoundaryFixture} from '../../packages/contracts/src/geographic-boundary-provenance'

import {sessionCookie} from '../../apps/api/src/access/auth'
import {fixtureAreaAggregateReleases} from '../../apps/api/src/gis/fixture-area-aggregate-release'
import {createPostgresGisLocal} from '../../apps/api/src/postgres-gis-local'
import {createPostgresStaging} from '../../apps/api/src/postgres-staging'
import {versionedGisFixtureRoutes} from '../../apps/api/src/gis/versioned-gis-fixture-routes'
import {versionedGisAggregateIndex,versionedGisAggregateResponse,versionedGisFixtureIndex,versionedGisPairResponse,versionedGisPath,versionedGisReplayRequestId,versionedGisReplayResponse} from '../../packages/contracts/src/versioned-gis-fixture'

let db:PGlite
let requestId:string
let app:ReturnType<typeof versionedGisFixtureRoutes>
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
const split={datasetId:'fixture-dapil',versionId:'fixture-v4'}
const cutoff='2027-01-02T18:00:00.000Z'
const input={from:'2027-01-01',toExclusive:'2027-01-02',asOf:cutoff,before,after}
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
  const splitBase=geometry(split,'fixture-east')
  const splitData={...splitBase,boundary:{...splitBase.boundary,areas:[
    {id:'fixture-east-1',rectangles:[[[0,0],[0.5,1]]]},
    {id:'fixture-east-2',rectangles:[[[0.5,0],[1,1]]]},
  ]}}
  expect(await r.propose(actor(),{...splitData,checksumSha256:await checksumGeographicBoundaryFixture(splitData)}))
    .toMatchObject({status:'recorded'})
  expect(await r.transition(actor(pa),{version:split,step:'reviewed',decisionRef:'fixture-review-split'}))
    .toMatchObject({status:'recorded'})
  expect(await r.transition(actor(),{version:split,step:'published',decisionRef:'fixture-publish-split'}))
    .toMatchObject({status:'recorded'})
  const capture=await persistFixtureGeographicReplay(db,actor(),input)
  if(capture.status!=='recorded')throw new Error('Cannot seed replay fixture')
  requestId=capture.snapshot.requestId
  const boundaryData=geometry(after,'fixture-east')
  expect(await fixtureAreaAggregateReleases(db).append(actor(),{
    synthetic:true,layer:'registered_electors',releaseId:'fixture-aggregate',
    period:{from:input.from,toExclusive:input.toExclusive},
    source:{origin:'synthetic_fixture',usage:'fixture_only',dataset:'fixture-dpt',edition:'fixture-jan',
      publishedOn:'2027-01-02',attribution:'fixture-attribution'},
    boundary:{...after,checksumSha256:await checksumGeographicBoundaryFixture(boundaryData)},
    cells:[{areaId:'fixture-east',count:7}],
  })).toEqual({status:'recorded'})
  const verify=async(subject?:string)=>subject&&Object.hasOwn(tokens,subject)?actor(subject).identity:undefined
  app=versionedGisFixtureRoutes(verify,db)
},45000)
afterAll(async()=>{await db?.close()})

const origin='https://ayn-gis-fixture.example.invalid'
const env={APP_MODE:'development',ACCESS_TEAM_DOMAIN:'ayn-fixture.cloudflareaccess.com',ACCESS_AUDIENCE:'a'.repeat(64)}
const base=versionedGisPath(owner+'-mandate',workspaceId)
const ownerReplay=()=>base+'/replays/'+requestId
const aggregatePath=base+'/area-aggregates/registered_electors/fixture-aggregate'
const pair=(a=after)=>base+'/boundary-pair?'+new URLSearchParams({
  beforeDataset:before.datasetId,beforeVersion:before.versionId,afterDataset:a.datasetId,afterVersion:a.versionId,
})
function request(path:string,subject:string|null=owner,method='GET',mode='development'){
  const url=new URL(path,origin)
  if(url.origin!==origin||!path.startsWith('/')||path.startsWith('//'))throw new Error('Only synthetic relative paths')
  const headers=new Headers()
  if(subject){headers.set('Cf-Access-Jwt-Assertion',subject);headers.set('Cookie',sessionCookie+'='+token(subject))}
  return app.fetch(new Request(url,{method,headers}),{...env,APP_MODE:mode})
}

it('reads the explicitly selected archived/published pair and frozen cutoff, without recalculating or exposing facts',async()=>{
  const pairResponse=await request(pair())
  expect(pairResponse.headers.get('cache-control')).toBe('no-store')
  expect(versionedGisPairResponse.parse(await pairResponse.json())).toMatchObject({
    synthetic:true,before:{step:'archived',areaIds:['fixture-west']},after:{step:'published',areaIds:['fixture-east']},
  })
  expect((await request(pair(future))).status).toBe(404)
  expect((await request(pair()+'&afterVersion=fixture-v3')).status).toBe(400)
  const first=await request(ownerReplay())
  expect(first.status).toBe(200)
  const data=versionedGisReplayResponse.parse(await first.json())
  expect(data).toMatchObject({requestId,payload:{
    timezone:'Asia/Jakarta',factsCutoff:cutoff,before:{mapped:1},after:{mapped:1},changed:{movedBetweenAreas:1},
  }})
  expect(JSON.stringify(data)).not.toContain(JSON.stringify(activity.id))
  expect(data).not.toHaveProperty('factHash')
  await db.exec('RESET ROLE')
  expect(await fixtureLocationLedger(db).append({...initial,revision:2,recordedAt:'2027-01-04T17:00:00.000Z',
    precisionM:null,correctionReason:'withheld',activity:{...activity,location:{kind:'missing',reason:'withheld'}}}))
    .toMatchObject({status:'recorded'})
  await db.exec('SET ROLE ayn_gis_fixture_registrar')
  expect(await (await request(ownerReplay())).json()).toEqual(data)
  expect((await db.query('SELECT count(*)::int AS n FROM ayn_gis_fixture.geographic_replay_snapshots')).rows)
    .toEqual([{n:1}])
})

it('keeps screened aggregate layers separate and denies paths outside the authenticated fixture scope',async()=>{
  const response=await request(aggregatePath)
  const aggregate=versionedGisAggregateResponse.parse(await response.json())
  expect(aggregate).toMatchObject({kind:'separate_area_aggregate',official:false,unit:'people_count',
    cells:[{areaId:'fixture-east',state:'suppressed',count:null}]})
  expect((await request(aggregatePath.replace('registered_electors','candidate_results'))).status).toBe(404)
  expect((await request(ownerReplay(),null)).status).toBe(401)
  expect((await request(ownerReplay(),other)).status).toBe(404)
  expect((await request(ownerReplay(),pa)).status).toBe(404)
  const otherReplay=versionedGisPath(other+'-mandate','fixture-other')+'/replays/'+requestId
  expect((await request(otherReplay,other)).status).toBe(404)
  expect((await request(ownerReplay()+'?asOf=2027-01-02T18:00:00.000Z')).status).toBe(400)
  expect((await request(ownerReplay(),owner,'POST')).status).toBe(404)
  expect((await request(ownerReplay(),owner,'GET','production')).status).toBe(404)
  await db.exec('RESET ROLE')
  await db.query('UPDATE ayn_office.sessions SET revoked_at=2 WHERE subject=$1',[owner])
  await db.exec('SET ROLE ayn_gis_fixture_registrar')
  expect((await request(ownerReplay())).status).toBe(404)
  expect((await request(aggregatePath)).status).toBe(404)
})


it('serves the persisted index, pair, replay and screened release through the local-only Worker fetch',async()=>{
  await db.exec('RESET ROLE')
  await db.query('UPDATE ayn_office.sessions SET revoked_at=NULL WHERE subject=$1',[owner])
  await db.exec('SET ROLE ayn_gis_fixture_registrar')
  const releases=fixtureAreaAggregateReleases(db)
  const oldLookup={layer:'registered_electors',releaseId:'fixture-aggregate'}
  const oldRelease=await releases.read(actor(),oldLookup)
  if(oldRelease.status!=='ok')throw new Error('Missing baseline aggregate evidence')
  const lookup={layer:'registered_electors',releaseId:'fixture-aggregate-split'}
  const splitDefinition=await fixtureBoundaryRegistry(db).inspect(actor(),[split])
  if(splitDefinition.status!=='ok')throw new Error('Missing split definition')
  const splitChecksum=splitDefinition.versions[0]?.envelope.checksumSha256
  expect(await releases.append(actor(),{
    synthetic:true,...lookup,period:{from:input.from,toExclusive:input.toExclusive},
    source:{origin:'synthetic_fixture',usage:'fixture_only',dataset:'fixture-dpt',edition:'fixture-feb',
      publishedOn:'2027-02-02',attribution:'fixture-attribution'},
    boundary:{...split,checksumSha256:splitChecksum},cells:[{areaId:'fixture-east-1',count:12}],
  })).toMatchObject({status:'recorded'})
  const splitRelease=await releases.read(actor(),lookup)
  if(splitRelease.status!=='ok')throw new Error('Missing separate split aggregate')
  const readAggregateRows=()=>db.query('SELECT * FROM ayn_gis_fixture.area_aggregate_releases ORDER BY release_id')
  const beforeTransforms=await readAggregateRows()
  const forwardReceipt=await persistFixtureGeographicReplay(db,actor(),{...input,before:after,after:split})
  const reverseReceipt=await persistFixtureGeographicReplay(db,actor(),{...input,before:split,after})
  if(forwardReceipt.status!=='recorded'||reverseReceipt.status!=='recorded')throw new Error('Missing split/merge replay')
  await db.exec('RESET ROLE')
  const savedFacts=await db.query('SELECT * FROM ayn_gis_fixture.location_facts ORDER BY workspace_id,revision')
  const savedReplays=await db.query('SELECT * FROM ayn_gis_fixture.geographic_replay_snapshots ORDER BY request_id')
  await db.exec(await readFile(new URL('../fixtures/gis-versioned-runtime-reader.sql',import.meta.url),'utf8'))
  await db.exec('SET ROLE ayn_staging_iam_agenda')
  expect((await db.query('SELECT request_id FROM ayn_gis_fixture.geographic_replay_snapshots')).rows).toEqual([])
  await expect(db.query('SELECT * FROM ayn_gis_fixture.location_facts')).rejects.toMatchObject({code:'42501'})
  await expect(db.query('DELETE FROM ayn_gis_fixture.geographic_replay_snapshots')).rejects.toMatchObject({code:'42501'})

  const verify=async(subject?:string)=>subject&&Object.hasOwn(tokens,subject)?actor(subject).identity:undefined
  let connections=0
  const connect=()=>{
    connections++
    return {query:db.query.bind(db),transaction:db.transaction.bind(db),close:async()=>{}}
  }
  const regular=createPostgresStaging(verify,connect)
  const rehearsal=createPostgresGisLocal(createPostgresStaging(verify,connect,undefined,undefined,'development',{gisFixtureReads:true}))
  const bindings={...env,AYN_HYPERDRIVE:{connectionString:'isolated-fixture'}}
  const local='http://127.0.0.1:4173'
  function fetchFrom(path:string,options:{subject?:string|null; host?:string; method?:string; worker?:typeof regular}={}){
    const {subject=owner,host=local,method='GET',worker=rehearsal}=options
    const headers=new Headers({'X-Forwarded-Host':'localhost'})
    if(subject){headers.set('Cf-Access-Jwt-Assertion',subject);headers.set('Cookie',sessionCookie+'='+token(subject))}
    return worker.fetch(new Request(host+path,{method,headers}),bindings)
  }
  const indexResponse=await fetchFrom(base)
  expect(indexResponse.status).toBe(200)
  expect(indexResponse.headers.get('Cache-Control')).toBe('no-store')
  expect(indexResponse.headers.get('X-Robots-Tag')).toBe('noindex, nofollow')
  expect(versionedGisFixtureIndex.parse(await indexResponse.json())).toMatchObject({
    synthetic:true,official:false,moreBoundaries:false,moreReplays:false,
    boundaries:[{...before,step:'archived'},{...after,step:'published'},{...split,step:'published'}],
    replays:expect.arrayContaining([requestId,forwardReceipt.snapshot.requestId,reverseReceipt.snapshot.requestId]
      .map(id=>expect.objectContaining({requestId:id,period:{from:input.from,toExclusive:input.toExclusive}}))),
  })
  const previousPair=await (await fetchFrom(pair())).json()
  expect(previousPair).not.toHaveProperty('areaDelta')
  expect(versionedGisPairResponse.parse(previousPair)).toMatchObject({
    before:{official:false,areaIds:['fixture-west']},after:{official:false,areaIds:['fixture-east']},
  })
  const compare=(source:typeof after,target:typeof after)=>base+'/boundary-pair?'+new URLSearchParams({
    beforeDataset:source.datasetId,beforeVersion:source.versionId,afterDataset:target.datasetId,afterVersion:target.versionId,includeAreaDelta:'yes',
  })
  const splitResponse=await fetchFrom(compare(after,split))
  expect(splitResponse.status).toBe(200)
  const splitComparison=versionedGisPairResponse.parse(await splitResponse.json())
  expect(splitComparison.areaDelta).toEqual({addedAreaIds:['fixture-east-1','fixture-east-2'],removedAreaIds:['fixture-east']})
  expect(versionedGisPairResponse.safeParse({...splitComparison,areaDelta:{addedAreaIds:['fixture-east'],removedAreaIds:[]}}).success)
    .toBe(false)
  const mergeResponse=await fetchFrom(compare(split,after))
  expect(mergeResponse.status).toBe(200)
  expect(versionedGisPairResponse.parse(await mergeResponse.json()).areaDelta)
    .toEqual({addedAreaIds:['fixture-east'],removedAreaIds:['fixture-east-1','fixture-east-2']})
  expect((await fetchFrom(compare(after,{...split,datasetId:'fixture-unrelated'}))).status).toBe(400)
  expect((await fetchFrom(compare(after,future))).status).toBe(404)
  const forwardReplay=await fetchFrom(base+'/replays/'+forwardReceipt.snapshot.requestId)
  expect(forwardReplay.status).toBe(200)
  expect(versionedGisReplayResponse.parse(await forwardReplay.json()).payload).toMatchObject({
    ...splitComparison.areaDelta,before:{mapped:1},after:{mapped:0,unmatched:{edge:1}},changed:{lostArea:1},
  })
  const reverseReplay=await fetchFrom(base+'/replays/'+reverseReceipt.snapshot.requestId)
  expect(reverseReplay.status).toBe(200)
  expect(versionedGisReplayResponse.parse(await reverseReplay.json()).payload).toMatchObject({
    addedAreaIds:['fixture-east'],removedAreaIds:['fixture-east-1','fixture-east-2'],
    before:{mapped:0,unmatched:{edge:1}},after:{mapped:1},changed:{gainedArea:1},
  })
  expect(versionedGisReplayResponse.parse(await (await fetchFrom(ownerReplay())).json())).toMatchObject({
    requestId,payload:{factsCutoff:cutoff,before:{mapped:1},after:{mapped:1},changed:{movedBetweenAreas:1}},
  })
  const releasesPath=base+'/area-aggregates/registered_electors'
  const response=await fetchFrom(releasesPath)
  expect(response.status).toBe(200)
  expect(response.headers.get('Cache-Control')).toBe('no-store')
  const listed=versionedGisAggregateIndex.parse(await response.json())
  expect(listed).toMatchObject({synthetic:true,official:false,layer:'registered_electors',more:false,
    releases:[{releaseId:'fixture-aggregate',boundary:{versionId:after.versionId}},
      {releaseId:lookup.releaseId,boundary:{versionId:split.versionId}}]})
  expect(JSON.stringify(listed)).not.toContain('"cells"')
  expect((await (await fetchFrom(releasesPath.replace('registered_electors','polling_places'))).json()).releases)
    .toEqual([])
  expect((await fetchFrom(releasesPath,{subject:null})).status).toBe(401)
  expect((await fetchFrom(releasesPath,{subject:other})).status).toBe(404)
  expect((await fetchFrom(releasesPath,{subject:pa})).status).toBe(404)
  expect((await fetchFrom(releasesPath,{host:origin})).status).toBe(404)
  expect((await fetchFrom(releasesPath+'?period=2027')).status).toBe(400)
  const oldApi=versionedGisAggregateResponse.parse(await (await fetchFrom(aggregatePath)).json())
  const newApi=versionedGisAggregateResponse.parse(await (await fetchFrom(base+'/area-aggregates/registered_electors/'+lookup.releaseId)).json())
  expect(oldApi).toEqual(oldRelease.aggregate)
  expect(newApi).toEqual(splitRelease.aggregate)
  expect(oldApi).toMatchObject({official:false,synthetic:true,
    cells:[{areaId:'fixture-east',state:'suppressed',count:null}]})
  expect(newApi).toMatchObject({official:false,synthetic:true,kind:'separate_area_aggregate',
    boundary:{versionId:split.versionId},source:{edition:'fixture-feb'},
    cells:[{areaId:'fixture-east-1',state:'provided',count:12},{areaId:'fixture-east-2',state:'not_supplied',count:null}]})
  expect((await fetchFrom(aggregatePath+'?boundaryVersion='+split.versionId)).status).toBe(400)
  const previousConnections=connections
  for(const response of [
    await fetchFrom('/api/v1/access/session',{method:'POST'}),
    await fetchFrom('/api/v1/access/session'),
    await fetchFrom(base+'/replays',{method:'POST'}),
    await fetchFrom(base,{host:origin}),
  ])expect(response.status).toBe(404)
  expect(connections).toBe(previousConnections)
  for(const [label,response,status] of [
    ['standard Worker fallback',await fetchFrom(base,{worker:regular}),503],
    ['no Access identity',await fetchFrom(base,{subject:null}),401],
    ['cross-workspace',await fetchFrom(base,{subject:other}),404],
    ['wrong selected mandate',await fetchFrom(base,{subject:pa}),404],
    ['unknown query',await fetchFrom(base+'?unknown=1'),400],
  ] as const)expect(response.status,label).toBe(status)
  await db.exec('RESET ROLE')
  expect((await db.query('SELECT * FROM ayn_gis_fixture.location_facts ORDER BY workspace_id,revision')).rows).toEqual(savedFacts.rows)
  expect((await db.query('SELECT * FROM ayn_gis_fixture.geographic_replay_snapshots ORDER BY request_id')).rows).toEqual(savedReplays.rows)
  expect((await readAggregateRows()).rows).toEqual(beforeTransforms.rows)
},20_000)

it('withholds substituted or inconsistent replay receipts at the read-only scoped Worker',async()=>{
  await db.exec('RESET ROLE')
  const {rows:[fixture]}=await db.query<{payload:unknown}>(`
    SELECT payload FROM ayn_gis_fixture.geographic_replay_snapshots WHERE request_id=$1`,[requestId])
  const receipt=versionedGisReplayResponse.parse({
    requestId,processedAt:'2027-01-06T00:00:00.000Z',payload:fixture?.payload,
  })
  const original=receipt.payload
  // Assert backwards compatibility with the original persisted tuple.
  const oldId=createHash('sha256').update(JSON.stringify([
    workspaceId,original.definition,input.from,input.toExclusive,cutoff,
    [before.datasetId,before.versionId,original.provenance.before.checksumSha256],
    [after.datasetId,after.versionId,original.provenance.after.checksumSha256],
  ])).digest('hex')
  expect(requestId).toBe(oldId)
  expect(await versionedGisReplayRequestId(workspaceId,original)).toBe(oldId)

  // An out-of-band fixture row can be malformed even while SQL constraints hold.
  const copied='e'.repeat(64)
  const differentCutoff={...original,factsCutoff:'2027-01-03T18:00:00.000Z'}
  const wrongPeriodId=await versionedGisReplayRequestId(workspaceId,differentCutoff)
  const impossible={...original,before:{...original.before,mapped:0}}
  const impossibleDelta={...original,addedAreaIds:[]}
  const duplicateArea={...original,after:{...original.after,byArea:[
    ...original.after.byArea,{areaId:'fixture-east',counts:{pora:0,office_agenda:0,campaign:0}},
  ]}}
  for(const malformedPayload of [impossible,impossibleDelta,duplicateArea,
    {...original,changed:{...original.changed,lostArea:1}}]){
    expect(versionedGisReplayResponse.safeParse({...receipt,payload:malformedPayload}).success).toBe(false)
  }
  const corrupt='d'.repeat(64)
  for(const [id,from,payload] of [
    [copied,input.from,original],
    [wrongPeriodId,'2026-12-31',differentCutoff],
    [corrupt,input.from,impossible],
  ] as const){
    await db.query(`INSERT INTO ayn_gis_fixture.geographic_replay_snapshots
      (workspace_id,request_id,from_wib,until_wib,facts_cutoff,definition,fact_hash,payload)
      SELECT workspace_id,$2,$3::date,until_wib,$4::timestamptz,definition,fact_hash,$5::jsonb
      FROM ayn_gis_fixture.geographic_replay_snapshots WHERE request_id=$1`,
    [requestId,id,from,payload.factsCutoff,JSON.stringify(payload)])
  }
  await db.exec('SET ROLE ayn_staging_iam_agenda')
  await expect(db.query('SELECT fact_hash FROM ayn_gis_fixture.geographic_replay_snapshots'))
    .rejects.toMatchObject({code:'42501'})
  await expect(db.query('SELECT workspace_id FROM ayn_gis_fixture.location_facts'))
    .rejects.toMatchObject({code:'42501'})
  const verify=async(subject?:string)=>subject===owner?actor(owner).identity:undefined
  const connect=()=>({query:db.query.bind(db),transaction:db.transaction.bind(db),close:async()=>{}})
  const local=createPostgresGisLocal(createPostgresStaging(verify,connect,undefined,undefined,'development',{gisFixtureReads:true}))
  const fetchReplay=(id:string)=>local.fetch(new Request('http://127.0.0.1:4173'+base+'/replays/'+id,{headers:{
    'Cf-Access-Jwt-Assertion':owner,Cookie:sessionCookie+'='+token(owner),
  }}),{...env,AYN_HYPERDRIVE:{connectionString:'isolated-fixture'}})
  for(const id of [copied,wrongPeriodId,corrupt]){
    const response=await fetchReplay(id)
    expect(response.status).toBe(404)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(await response.json()).toEqual({error:{code:'not_found'}})
  }
  const valid=await fetchReplay(requestId)
  expect(valid.status).toBe(200)
  expect(versionedGisReplayResponse.parse(await valid.json()).payload).toEqual(original)
  await db.exec('RESET ROLE')
})
