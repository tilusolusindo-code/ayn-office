import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {afterAll,beforeAll,expect,it} from 'vitest'
import {fixtureAreaAggregateReleases} from '../../apps/api/src/gis/fixture-area-aggregate-release'
import {fixtureBoundaryRegistry} from '../../apps/api/src/gis/fixture-boundary-registry'
import {checksumGeographicBoundaryFixture} from '../../packages/contracts/src/geographic-boundary-provenance'

let db:PGlite
let checksum:string
const workspaceId='fixture-office'
const version={datasetId:'fixture-dapil',versionId:'fixture-v1'}
const lookup={layer:'registered_electors',releaseId:'fixture-counts'}
const expiry=Math.floor(Date.now()/1000)+3600
const owner='fixture-owner'
const pa='fixture-pa'
const other='fixture-other-owner'
const workspaceOther='fixture-other'
const lead='fixture-event-lead'
const hashes:Record<string,string>={[owner]:'1',[pa]:'2',[other]:'3',[lead]:'4'}
const actor=(subject=owner,workspace=workspaceId)=>({
  workspaceId:workspace,identity:{subject,email:subject+'@example.invalid',expiresAt:expiry},
  mandateId:subject+'-mandate',idHash:hashes[subject]!.repeat(64),
})
const input=()=>({...lookup,synthetic:true,period:{from:'2027-01-01',toExclusive:'2027-02-01'},
  source:{origin:'synthetic_fixture',usage:'fixture_only',dataset:'fixture-roster',edition:'fixture-jan',
    publishedOn:'2027-02-01',attribution:'fixture-generated-source'},
  boundary:{...version,checksumSha256:checksum},
  cells:[{areaId:'fixture-low',count:7},{areaId:'fixture-known',count:12}],
})

beforeAll(async()=>{
  db=new PGlite()
  for(const name of ['0001_iam_foundation','0003_iam_lifecycle'])
    await db.exec(await readFile(new URL('../../database/postgres/'+name+'.sql',import.meta.url),'utf8'))
  for(const name of ['gis-location-ledger','gis-boundary-registry','gis-geographic-replay-snapshot','gis-area-aggregate-release'])
    await db.exec(await readFile(new URL('../fixtures/'+name+'.sql',import.meta.url),'utf8'))
  await db.exec(`
    INSERT INTO ayn_office.workspaces VALUES ('fixture-office','Synthetic office'),('fixture-other','Other');
    INSERT INTO ayn_office.access_events VALUES ('fixture-office','fixture-event','Event');
    INSERT INTO ayn_gis_fixture.location_facts VALUES
      ('fixture-office','pora','fixture-activity',1,NULL,1000,1001,'fixture-ingest',NULL,
        '{"kind":"missing","reason":"withheld"}',NULL);
  `)
  for(const subject of [owner,pa,other,lead]){
    const a=actor(subject)
    await db.query('INSERT INTO ayn_office.identities VALUES ($1,$2,1)',[subject,a.identity.email])
    await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES ($1,$2,1,$3)',
      [a.idHash,subject,expiry])
  }
  await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,event_id,role,parent_id,starts_at,expires_at)
    VALUES ('fixture-owner-mandate','fixture-owner','fixture-office',NULL,'owner',NULL,1,$1),
      ('fixture-pa-mandate','fixture-pa','fixture-office',NULL,'assistant','fixture-owner-mandate',1,$1),
      ('fixture-other-owner-mandate','fixture-other-owner','fixture-other',NULL,'owner',NULL,1,$1),
      ('fixture-event-lead-mandate','fixture-event-lead','fixture-office','fixture-event','event_lead',
        'fixture-pa-mandate',1,$1)`,[expiry])
  const content={
    boundary:{synthetic:true,workspaceId,datasetId:version.datasetId,boundaryVersion:version.versionId,
      status:'official_fixture',crs:'EPSG:4326',validFrom:'2027-01-01',validUntil:null,
      areas:['fixture-low','fixture-known','fixture-missing'].map((id,i)=>({id,rectangles:[[[i,0],[i+1,1]]]}))},
    release:{origin:'synthetic_fixture',usage:'fixture_only',releaseId:'fixture-boundary-release',
      releasedOn:'2026-12-31',attribution:'Synthetic boundary'},
  }
  checksum=await checksumGeographicBoundaryFixture(content)
  await db.exec('SET ROLE ayn_gis_fixture_registrar')
  const r=fixtureBoundaryRegistry(db)
  expect(await r.propose(actor(),{...content,checksumSha256:checksum})).toMatchObject({status:'recorded'})
  expect(await r.transition(actor(pa),{version,step:'reviewed',decisionRef:'fixture-review'}))
    .toMatchObject({status:'recorded'})
  expect(await r.transition(actor(),{version,step:'published',decisionRef:'fixture-publish'}))
    .toMatchObject({status:'recorded'})
},20000)
afterAll(async()=>{await db?.close()})

it('preserves separate aggregates and provenance without storing raw small cells, totals or source identities',async()=>{
  const r=fixtureAreaAggregateReleases(db)
  expect(await r.append(actor(pa),input())).toEqual({status:'not_available'})
  expect(await r.append(actor(),input())).toEqual({status:'recorded'})
  expect(await r.append(actor(),input())).toEqual({status:'replayed'})
  expect(await r.append(actor(),{...input(),cells:[{areaId:'fixture-known',count:13}]})).toEqual({status:'conflict'})
  expect(await r.append(actor(),{...input(),layer:'polling_places'})).toEqual({status:'recorded'})
  const released=await r.read(actor(pa),lookup)
  expect(released).toMatchObject({status:'ok',aggregate:{
    kind:'separate_area_aggregate',official:false,synthetic:true,coverage:'partial',unit:'people_count',
    boundary:{checksumSha256:checksum},source:input().source,
    cells:[
      {areaId:'fixture-known',state:'provided',count:12},
      {areaId:'fixture-low',state:'suppressed',count:null},
      {areaId:'fixture-missing',state:'not_supplied',count:null},
    ],
  }})
  if(released.status!=='ok')throw new Error('Expected authorized aggregate')
  expect(Object.keys(released.aggregate).sort()).toEqual([
    'boundary','cells','coverage','kind','layer','official','period','policy','releaseId','source','synthetic','timezone','unit',
  ])
  const {rows:[persisted]}=await db.query('SELECT screened FROM ayn_gis_fixture.area_aggregate_releases WHERE layer=$1',
    [lookup.layer])
  expect(persisted).toEqual({screened:released.aggregate})
  expect(await r.read(actor(),{...lookup,layer:'polling_places'})).toMatchObject({aggregate:{unit:'places'}})
  expect((await db.query('SELECT count(*)::int AS n FROM ayn_gis_fixture.location_facts')).rows).toEqual([{n:1}])
  expect((await db.query('SELECT count(*)::int AS n FROM ayn_gis_fixture.geographic_replay_snapshots')).rows).toEqual([{n:0}])
  await expect(db.exec('UPDATE ayn_gis_fixture.area_aggregate_releases SET screened=screened'))
    .rejects.toThrow('permission denied')
})

it('rejects non-fixture or granular data, boundary mismatches and unentitled actors',async()=>{
  const r=fixtureAreaAggregateReleases(db)
  for(const invalid of [
    {...input(),source:{...input().source,origin:'official'}},
    {...input(),summaryScore:0.8},
    {...input(),layer:'candidate_results'},
    {...input(),cells:[{areaId:'fixture-known',count:99,votes:16}]},
    {...input(),cells:[{areaId:'fixture-known',count:99,personId:'fixture-person'}]},
    {...input(),cells:[{areaId:'not-in-boundary',count:99}]},
    {...input(),cells:[{areaId:'fixture-known',count:99},{areaId:'fixture-known',count:99}]},
  ])expect(await r.append(actor(),invalid)).toEqual({status:'invalid_request'})
  expect(await r.append(actor(),{...input(),boundary:{...version,checksumSha256:'0'.repeat(64)}}))
    .toEqual({status:'not_available'})
  expect(await r.append(actor(other,workspaceOther),input())).toEqual({status:'not_available'})
  expect(await r.read(actor(lead),lookup)).toEqual({status:'not_available'})
  expect(await r.read(actor(other,workspaceOther),lookup)).toEqual({status:'not_available'})
  expect(await r.read({...actor(),mandateId:actor(pa).mandateId},lookup)).toEqual({status:'not_available'})
  await db.exec('RESET ROLE')
  await db.query('UPDATE ayn_office.sessions SET revoked_at=2 WHERE subject=$1',[pa])
  await db.exec('SET ROLE ayn_gis_fixture_registrar')
  expect(await r.read(actor(pa),lookup)).toEqual({status:'not_available'})
})
