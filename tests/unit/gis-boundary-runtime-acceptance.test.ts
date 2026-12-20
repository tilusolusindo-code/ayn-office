import {createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {expect,it} from 'vitest'
import {sessionCookie} from '../../apps/api/src/access/auth'
import type {QueryClient} from '../../apps/api/src/access/postgres-delegation'
import {fixtureBoundaryRegistry} from '../../apps/api/src/gis/fixture-boundary-registry'
import {persistFixtureGeographicReplay} from '../../apps/api/src/gis/fixture-geographic-replay-snapshot'
import {fixtureLocationLedger} from '../../apps/api/src/gis/fixture-location-ledger'
import {createPostgresGisLocal} from '../../apps/api/src/postgres-gis-local'
import {createPostgresStaging} from '../../apps/api/src/postgres-staging'
import {checksumGeographicBoundaryFixture} from '../../packages/contracts/src/geographic-boundary-provenance'
import {versionedGisPairResponse,versionedGisPath,versionedGisReplayResponse}
  from '../../packages/contracts/src/versioned-gis-fixture'

const workspaceId='fixture-g03'
const before={datasetId:'fixture-g03-dataset',versionId:'fixture-g03-v1'}
const after={datasetId:'fixture-g03-dataset',versionId:'fixture-g03-v2'}
const period={from:'2027-01-01',toExclusive:'2027-01-02'}
const asOf='2027-01-02T00:00:00.000Z'
const request={...period,asOf,before,after}
const expiry=Math.floor(Date.now()/1000)+3600
type ActorName='fixture-owner'|'fixture-pa'
const token=(name:ActorName)=>(name==='fixture-owner'?'1':'2').repeat(64)
const actor=(subject:ActorName)=>({
  workspaceId,identity:{subject,email:subject+'@example.invalid',expiresAt:expiry},mandateId:subject+'-mandate',
  idHash:createHash('sha256').update(token(subject)).digest('hex'),
})
const owner=actor('fixture-owner'),pa=actor('fixture-pa')
const packet=(key:typeof before,newVersion:boolean)=>({
  boundary:{synthetic:true,workspaceId,datasetId:key.datasetId,boundaryVersion:key.versionId,
    status:newVersion?'official_fixture':'temporary',crs:'EPSG:4326',
    validFrom:newVersion?'2027-06-01':'2027-01-01',validUntil:newVersion?null:'2027-06-01',
    areas:newVersion?[
      {id:'fixture-west',rectangles:[[[0,0],[3,4]]]},
      {id:'fixture-overlap',rectangles:[[[2,1],[4,3]]]},
    ]:[{id:'fixture-west',rectangles:[[[0,0],[6,6]]]}]},
  release:{origin:'synthetic_fixture',releaseId:newVersion?'fixture-release-b':'fixture-release-a',
    releasedOn:newVersion?'2027-05-31':'2026-12-31',
    attribution:newVersion?'Geometri sintetis B':'Geometri sintetis A',usage:'fixture_only'},
})
const location=(coordinates:[number,number])=>({kind:'recorded' as const,coordinates,administrativeCode:'fixture-admin'})
const cases=[
  {id:'fixture-mapped',source:'pora',location:location([1,1])},
  {id:'fixture-edge',source:'campaign',location:location([3,1])},
  {id:'fixture-overlap-point',source:'office_agenda',location:location([2.5,2])},
  {id:'fixture-outside',source:'pora',location:location([10,10])},
  {id:'fixture-missing',source:'campaign',location:{kind:'missing',reason:'not_recorded'}},
] as const
const migrations=['0001_iam_foundation','0003_iam_lifecycle','0004_pora_events','0005_agenda',
  '0009_staging_iam_agenda_role','0022_staging_request_scope']
const fixtures=['gis-location-ledger','gis-boundary-registry','gis-geographic-replay-snapshot','gis-area-aggregate-release']

it('proves G03 metadata, exact topology classifications and tamper rejection through persisted synthetic replay',async()=>{
  const db=new PGlite()
  try{
    for(const file of migrations)await db.exec(await readFile(new URL('../../database/postgres/'+file+'.sql',import.meta.url),'utf8'))
    for(const file of fixtures)await db.exec(await readFile(new URL('../fixtures/'+file+'.sql',import.meta.url),'utf8'))
    await db.query('INSERT INTO ayn_office.workspaces VALUES ($1,$2)',[workspaceId,'Synthetic G03 only'])
    for(const identity of [owner,pa]){
      await db.query('INSERT INTO ayn_office.identities VALUES ($1,$2,1)',[identity.identity.subject,identity.identity.email])
      await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES ($1,$2,1,$3)',
        [identity.idHash,identity.identity.subject,expiry])
    }
    await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at)
      VALUES ($1,$2,$3,'owner',NULL,1,$4),($5,$6,$3,'assistant',$1,1,$4)`,
    [owner.mandateId,owner.identity.subject,workspaceId,expiry,pa.mandateId,pa.identity.subject])
    for(const row of cases){
      expect(await fixtureLocationLedger(db).append({workspaceId,revision:1,sourceRef:'fixture-g03-source',
        precisionM:row.location.kind==='recorded'?10:null,recordedAt:'2027-01-01T04:00:00.000Z',
        activity:{...row,occurredAt:'2026-12-31T17:00:00.000Z'}})).toMatchObject({status:'recorded'})
    }
    await db.exec('SET ROLE ayn_gis_fixture_registrar')
    const registry=fixtureBoundaryRegistry(db)
    const prior=packet(before,false),next=packet(after,true)
    const priorDigest=await checksumGeographicBoundaryFixture(prior)
    const nextDigest=await checksumGeographicBoundaryFixture(next)
    const nextEnvelope={...next,checksumSha256:nextDigest}
    for(const [key,envelope] of [[before,{...prior,checksumSha256:priorDigest}],[after,nextEnvelope]] as const){
      expect(await registry.propose(owner,envelope)).toMatchObject({status:'recorded',step:'draft',official:false})
      expect(await registry.transition(pa,{version:key,step:'reviewed',decisionRef:'fixture-review'}))
        .toMatchObject({status:'recorded',step:'reviewed',official:false})
      expect(await registry.transition(owner,{version:key,step:'published',decisionRef:'fixture-publish'}))
        .toMatchObject({status:'recorded',step:'published',official:false})
    }
    const baseline=await persistFixtureGeographicReplay(db,owner,request)
    if(baseline.status!=='recorded')throw new Error('Missing synthetic baseline')
    expect(await persistFixtureGeographicReplay(db,owner,request)).toEqual({status:'replayed',snapshot:baseline.snapshot})
    const saved=await db.query('SELECT request_id,fact_hash,payload,processed_at FROM ayn_gis_fixture.geographic_replay_snapshots')
    expect(saved.rows).toHaveLength(1)

    const guarded:QueryClient={query(sql,params){
      if(/location_facts|geographic_replay_snapshots/.test(sql))throw new Error('Analytics query before boundary verification')
      return db.query(sql,params)
    }}
    const replacePersistedEnvelope=async(envelope:unknown)=>{
      await db.exec('RESET ROLE')
      await db.query(`UPDATE ayn_gis_fixture.boundary_version_events SET envelope=$1::jsonb
        WHERE workspace_id=$2 AND dataset_id=$3 AND version_id=$4 AND seq=1`,
      [JSON.stringify(envelope),workspaceId,after.datasetId,after.versionId])
      await db.exec('SET ROLE ayn_gis_fixture_registrar')
    }
    // Test a valid rectangle with the old digest, then geometry invalid even if a
    // separately supplied digest is present. Never use such updates in runtime.
    for(const rectangle of [[[2,1],[5,3]],[[4,1],[2,3]]]){
      await replacePersistedEnvelope({...nextEnvelope,boundary:{...next.boundary,areas:[
        next.boundary.areas[0],{id:'fixture-overlap',rectangles:[rectangle]},
      ]}})
      expect(await persistFixtureGeographicReplay(guarded,owner,request)).toEqual({status:'not_available'})
      expect((await db.query('SELECT request_id,fact_hash,payload,processed_at FROM ayn_gis_fixture.geographic_replay_snapshots')).rows)
        .toEqual(saved.rows)
    }
    await replacePersistedEnvelope(nextEnvelope)
    await db.exec('RESET ROLE')
    await db.exec(await readFile(new URL('../fixtures/gis-versioned-runtime-reader.sql',import.meta.url),'utf8'))
    await db.exec('SET ROLE ayn_staging_iam_agenda')
    const verifier=async(value?:string)=>value===owner.identity.subject?owner.identity:undefined
    const connect=()=>({query:db.query.bind(db),transaction:db.transaction.bind(db),close:async()=>{}})
    const worker=createPostgresGisLocal(createPostgresStaging(verifier,connect,undefined,undefined,'development',{gisFixtureReads:true}))
    const get=(path:string)=>worker.fetch(new Request('http://127.0.0.1:4173'+path,{headers:{
      'Cf-Access-Jwt-Assertion':owner.identity.subject,Cookie:sessionCookie+'='+token(owner.identity.subject),
    }}),{APP_MODE:'development',AYN_HYPERDRIVE:{connectionString:'isolated-g03-fixture'}})
    const base=versionedGisPath(owner.mandateId,workspaceId)
    const pairPath=base+'/boundary-pair?'+new URLSearchParams({
      beforeDataset:before.datasetId,beforeVersion:before.versionId,afterDataset:after.datasetId,afterVersion:after.versionId,
    })
    const pair=await get(pairPath)
    expect(pair.status).toBe(200)
    expect(versionedGisPairResponse.parse(await pair.json())).toMatchObject({
      synthetic:true,
      before:{boundary:{crs:'EPSG:4326',datasetId:before.datasetId,boundaryVersion:before.versionId,
        validFrom:'2027-01-01',validUntil:'2027-06-01',status:'temporary'},official:false,
        provenance:{checksumSha256:priorDigest,release:prior.release}},
      after:{boundary:{crs:'EPSG:4326',datasetId:after.datasetId,boundaryVersion:after.versionId,
        validFrom:'2027-06-01',validUntil:null,status:'official_fixture'},official:false,
        provenance:{checksumSha256:nextDigest,release:next.release}},
    })
    const receiptPath=base+'/replays/'+baseline.snapshot.requestId
    const fetched=await get(receiptPath)
    expect(fetched.status).toBe(200)
    const receipt=versionedGisReplayResponse.parse(await fetched.json())
    expect(receipt).toEqual({requestId:baseline.snapshot.requestId,processedAt:baseline.snapshot.processedAt,payload:baseline.snapshot.payload})
    expect(receipt.payload).toMatchObject({
      period,timezone:'Asia/Jakarta',factsCutoff:asOf,
      before:{total:5,mapped:3,unmatched:{missing:1,outside:1,edge:0,overlap:0},
        byArea:[{areaId:'fixture-west',counts:{pora:1,office_agenda:1,campaign:1}}]},
      after:{total:5,mapped:1,unmatched:{missing:1,outside:1,edge:1,overlap:1},byArea:[
        {areaId:'fixture-overlap',counts:{pora:0,office_agenda:0,campaign:0}},
        {areaId:'fixture-west',counts:{pora:1,office_agenda:0,campaign:0}},
      ]},
      changed:{lostArea:2,movedBetweenAreas:0,gainedArea:0,unmappedReasonChanged:0},
    })
    const serialized=JSON.stringify(receipt)
    for(const fact of cases)expect(serialized).not.toContain('"'+fact.id+'"')
    expect(serialized).not.toContain('fixture-admin')
    expect(receipt).not.toHaveProperty('factHash')

    await replacePersistedEnvelope({...nextEnvelope,checksumSha256:priorDigest})
    await db.exec('SET ROLE ayn_staging_iam_agenda')
    expect((await get(pairPath)).status).toBe(404)
    expect(await (await get(receiptPath)).json()).toEqual(receipt)
  }finally{
    await db.close()
  }
},55_000)
