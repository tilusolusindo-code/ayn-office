import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {afterAll,beforeAll,expect,it} from 'vitest'
import {fixtureBoundaryRegistry} from '../../apps/api/src/gis/fixture-boundary-registry'
import {fixtureLocationLedger} from '../../apps/api/src/gis/fixture-location-ledger'
import {persistFixtureGeographicReplay} from '../../apps/api/src/gis/fixture-geographic-replay-snapshot'
import {checksumGeographicBoundaryFixture} from '../../packages/contracts/src/geographic-boundary-provenance'

let db:PGlite
const workspaceId='fixture-office'
const owner='fixture-owner'
const pa='fixture-pa'
const expiry=Math.floor(Date.now()/1000)+3600
const actor=(subject=owner)=>({
  workspaceId,identity:{subject,email:subject+'@example.invalid',expiresAt:expiry},
  mandateId:subject+'-mandate',idHash:(subject===owner?'1':'2').repeat(64),
})
const before={datasetId:'fixture-dapil',versionId:'fixture-v1'}
const after={datasetId:'fixture-dapil',versionId:'fixture-v2'}
const future={datasetId:'fixture-dapil',versionId:'fixture-v3'}
const cutoff='2027-01-02T18:00:00.000Z'
const later='2027-01-05T17:00:00.000Z'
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
  for(const name of ['0001_iam_foundation','0003_iam_lifecycle'])
    await db.exec(await readFile(new URL('../../database/postgres/'+name+'.sql',import.meta.url),'utf8'))
  for(const name of ['gis-location-ledger','gis-boundary-registry','gis-geographic-replay-snapshot'])
    await db.exec(await readFile(new URL('../fixtures/'+name+'.sql',import.meta.url),'utf8'))
  await db.exec("INSERT INTO ayn_office.workspaces VALUES ('fixture-office','Synthetic office')")
  for(const subject of [owner,pa]){
    const current=actor(subject)
    await db.query('INSERT INTO ayn_office.identities VALUES ($1,$2,1)',[subject,current.identity.email])
    await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES ($1,$2,1,$3)',
      [current.idHash,subject,expiry])
  }
  await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at)
    VALUES ('fixture-owner-mandate','fixture-owner','fixture-office','owner',NULL,1,$1),
      ('fixture-pa-mandate','fixture-pa','fixture-office','assistant','fixture-owner-mandate',1,$1)`,[expiry])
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
},20000)
afterAll(async()=>{await db?.close()})

it('keeps a cutoff-bound derived snapshot when later corrections create a parallel result',async()=>{
  const first=await persistFixtureGeographicReplay(db,actor(),input)
  expect(first).toMatchObject({status:'recorded',snapshot:{
    factHash:expect.stringMatching(/^[a-f0-9]{64}$/),
    payload:{kind:'recorded_activity',before:{total:1,mapped:1},after:{total:1,mapped:1},
      changed:{movedBetweenAreas:1},factsCutoff:cutoff},
  }})
  if(first.status!=='recorded')throw new Error('Expected first replay snapshot')
  expect(JSON.stringify(first)).not.toContain(JSON.stringify(activity.id))
  expect(await persistFixtureGeographicReplay(db,actor(pa),input)).toEqual({status:'replayed',snapshot:first.snapshot})
  await db.exec('RESET ROLE')
  expect(await fixtureLocationLedger(db).append({...initial,revision:2,correctionReason:'withheld',
    recordedAt:'2027-01-04T17:00:00.000Z',precisionM:null,
    activity:{...activity,location:{kind:'missing',reason:'withheld'}}})).toMatchObject({status:'recorded'})
  await db.exec('SET ROLE ayn_gis_fixture_registrar')
  const amended=await persistFixtureGeographicReplay(db,actor(),{...input,asOf:later})
  expect(amended).toMatchObject({status:'recorded',snapshot:{payload:{
    factsCutoff:later,before:{mapped:0,unmatched:{missing:1}},after:{mapped:0,unmatched:{missing:1}},
  }}})
  if(amended.status!=='recorded')throw new Error('Expected parallel correction snapshot')
  expect(amended.snapshot.requestId).not.toBe(first.snapshot.requestId)
  expect(amended.snapshot.factHash).not.toBe(first.snapshot.factHash)
  expect(await persistFixtureGeographicReplay(db,actor(),input)).toEqual({status:'replayed',snapshot:first.snapshot})
  await expect(db.exec('UPDATE ayn_gis_fixture.geographic_replay_snapshots SET payload=payload'))
    .rejects.toThrow('permission denied')
})

it('does not replace a frozen result when an out-of-band backdated source alters the same cutoff',async()=>{
  const reverse={...input,before:after,after:before}
  const baseline=await persistFixtureGeographicReplay(db,actor(),reverse)
  if(baseline.status!=='recorded')throw new Error('Expected separate reverse baseline')
  await db.exec('RESET ROLE')
  expect(await fixtureLocationLedger(db).append({...initial,activity:{...activity,id:'fixture-backdated'}}))
    .toMatchObject({status:'recorded'})
  await db.exec('SET ROLE ayn_gis_fixture_registrar')
  expect(await persistFixtureGeographicReplay(db,actor(),reverse)).toEqual({
    status:'source_conflict',requestId:baseline.snapshot.requestId,
  })
  const {rows}=await db.query('SELECT fact_hash,payload FROM ayn_gis_fixture.geographic_replay_snapshots WHERE request_id=$1',
    [baseline.snapshot.requestId])
  expect(rows).toEqual([{fact_hash:baseline.snapshot.factHash,payload:baseline.snapshot.payload}])
})

it('rejects draft versions, excessive windows, unrelated mandate and unknown/foreign requests',async()=>{
  for(const q of [{...input,after:future},{...input,after:{...after,versionId:'fixture-missing'}}])
    expect(await persistFixtureGeographicReplay(db,actor(),q)).toEqual({status:'not_available'})
  for(const q of [{...input,toExclusive:'2033-01-01'},{...input,before:after},{...input,asOf:'2027-01-02T18:00:00+07:00'}])
    expect(await persistFixtureGeographicReplay(db,actor(),q)).toEqual({status:'invalid_request'})
  expect(await persistFixtureGeographicReplay(db,{...actor(),workspaceId:'fixture-other'},input))
    .toEqual({status:'not_available'})
  expect(await persistFixtureGeographicReplay(db,{...actor(),mandateId:actor(pa).mandateId},input))
    .toEqual({status:'not_available'})
})
