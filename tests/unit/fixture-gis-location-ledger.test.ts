import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {afterAll,beforeAll,expect,it} from 'vitest'
import {fixtureLocationLedger,replayFixtureLocationLedger} from '../../apps/api/src/gis/fixture-location-ledger'
import {checksumGeographicBoundaryFixture} from '../../packages/contracts/src/geographic-boundary-provenance'

let db:PGlite
let ledger:ReturnType<typeof fixtureLocationLedger>
const observation='2026-12-31T16:59:59.000Z'
const beforeCut='2027-03-31T16:59:59.000Z'
const correctedAt='2027-03-31T17:00:00.000Z'
const fact=(workspaceId:string,id='fixture-visit',occurredAt=observation)=>{
  const location={kind:'recorded',coordinates:[107.56,-6.90],administrativeCode:'fixture-admin'} as const
  return {workspaceId,revision:1,sourceRef:'fixture-register',precisionM:20,recordedAt:'2027-01-01T00:00:00.000Z',
    activity:{source:'pora',id,occurredAt,location:{...location,coordinates:[...location.coordinates] as [number,number]}}} as const
}
const query=(workspaceId:string,asOf:string,from='2026-01-01',toExclusive='2028-01-01')=>({workspaceId,asOf,from,toExclusive})
beforeAll(async()=>{
  db=new PGlite()
  await db.exec(await readFile(new URL('../fixtures/gis-location-ledger.sql',import.meta.url),'utf8'))
  await db.exec('SET ROLE ayn_gis_fixture_writer')
  ledger=fixtureLocationLedger(db)
},20000)
afterAll(()=>db?.close())

it('receives two WIB years and preserves facts and provenance at an earlier cutoff',async()=>{
  const ws='fixture-years',first=fact(ws)
  expect(await ledger.append(first)).toEqual({status:'recorded',revision:1})
  expect(await ledger.append(first)).toEqual({status:'replayed',revision:1})
  await ledger.append(fact(ws,'fixture-next','2026-12-31T17:00:00.000Z'))
  const prior=await ledger.asOf(query(ws,beforeCut,'2026-01-01','2027-01-01'))
  expect(prior.facts).toMatchObject([{revision:1,sourceRef:'fixture-register',id:'fixture-visit',precisionM:20}])
  expect((await ledger.asOf(query(ws,beforeCut,'2027-01-01','2028-01-01'))).facts.map(x=>x.id)).toEqual(['fixture-next'])
  expect(await ledger.append({...first,revision:2,recordedAt:correctedAt,sourceRef:'fixture-correction',precisionM:null,correctionReason:'withheld',
    activity:{...first.activity,location:{kind:'missing',reason:'withheld'}}})).toEqual({status:'recorded',revision:2})
  expect(await ledger.asOf(query(ws,beforeCut,'2026-01-01','2027-01-01'))).toEqual(prior)
  expect((await ledger.asOf(query(ws,correctedAt,'2026-01-01','2027-01-01'))).facts).toMatchObject([
    {id:'fixture-visit',revision:2,sourceRef:'fixture-correction',precisionM:null,location:{kind:'missing',reason:'withheld'}},
  ])
  expect((await ledger.asOf(query('fixture-outside',correctedAt))).facts).toEqual([])
})

it('fails closed on nonfixtures, forked revisions, chronology, and altered replay',async()=>{
  const first=fact('fixture-revision')
  await expect(ledger.append({...first,workspaceId:'live-workspace'})).rejects.toThrow()
  expect(await ledger.append({...first,revision:2,recordedAt:correctedAt,correctionReason:'coordinate'}))
    .toEqual({status:'invalid_previous_revision'})
  await ledger.append(first)
  expect(await ledger.append({...first,precisionM:50})).toEqual({status:'conflict'})
  expect(await ledger.append({...first,revision:2,correctionReason:'coordinate'})).toEqual({status:'invalid_previous_revision'})
  expect(await ledger.append({...first,revision:2,recordedAt:correctedAt,correctionReason:'coordinate',
    activity:{...first.activity,occurredAt:'2026-12-30T19:00:00.000Z'}})).toEqual({status:'invalid_previous_revision'})
  await expect(db.query("DELETE FROM ayn_gis_fixture.location_facts WHERE workspace_id='fixture-revision'")).rejects.toMatchObject({code:'42501'})
})

it('replays the same sealed fact window against two verified boundary packages without any history writes',async()=>{
  const ws='fixture-replay'
  await ledger.append(fact(ws))
  const base=query(ws,beforeCut)
  const prior=await ledger.asOf(base)
  async function area(version:string,id:string) {
    const packet={
      boundary:{synthetic:true,workspaceId:ws,datasetId:'fixture-areas',boundaryVersion:version,status:'official_fixture',crs:'EPSG:4326',
        validFrom:'2026-01-01',validUntil:null,areas:[{id,rectangles:[[[107.55,-6.93],[107.58,-6.87]]]}]},
      release:{origin:'synthetic_fixture',releaseId:version,releasedOn:'2026-01-01',attribution:'Synthetic fixture',usage:'fixture_only'},
    }
    return {...packet,checksumSha256:await checksumGeographicBoundaryFixture(packet)}
  }
  const before=await area('fixture-v1','west'),after=await area('fixture-v2','east')
  const output=await replayFixtureLocationLedger(db,{...base,before,after})
  expect(output.replay).toMatchObject({before:{mapped:1},after:{mapped:1},changed:{movedBetweenAreas:1},removedAreaIds:['west'],addedAreaIds:['east']})
  await expect(replayFixtureLocationLedger(db,{...base,before,after:{...after,checksumSha256:'0'.repeat(64)}})).rejects.toThrow('checksum')
  expect(await ledger.asOf(base)).toEqual(prior)
  expect((await db.query("SELECT count(*)::int AS n FROM ayn_gis_fixture.location_facts WHERE workspace_id='fixture-replay'")).rows).toEqual([{n:1}])
})
