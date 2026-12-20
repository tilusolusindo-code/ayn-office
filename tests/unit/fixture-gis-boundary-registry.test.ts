import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {afterAll,beforeAll,expect,it} from 'vitest'
import {fixtureBoundaryRegistry} from '../../apps/api/src/gis/fixture-boundary-registry'
import {checksumGeographicBoundaryFixture} from '../../packages/contracts/src/geographic-boundary-provenance'

let db:PGlite
const workspaceId='fixture-office'
const otherWorkspace='fixture-other'
const owner='fixture-owner'
const assistant='fixture-assistant'
const other='fixture-other-owner'
const eventLead='fixture-event-lead'
const hashes:{[id:string]:string}={[owner]:'1',[assistant]:'2',[other]:'3',[eventLead]:'4'}
const expiresAt=Math.floor(Date.now()/1000)+3600
const actor=(subject:string,workspace=workspaceId)=>({
  identity:{subject,email:subject+'@example.invalid',expiresAt},
  idHash:hashes[subject]!.repeat(64),mandateId:subject+'-mandate',workspaceId:workspace,
})
const first={datasetId:'fixture-dapil-a',versionId:'fixture-v1'}
const second={datasetId:'fixture-dapil-b',versionId:'fixture-v2'}
const draft=(version=first,workspace=workspaceId,status='temporary')=>({
  boundary:{
    synthetic:true,workspaceId:workspace,datasetId:version.datasetId,boundaryVersion:version.versionId,
    status,crs:'EPSG:4326',validFrom:'2027-01-01',validUntil:'2028-01-01',
    areas:[{id:'fixture-sector',rectangles:[[[0,0],[1,1]]]}],
  },
  release:{origin:'synthetic_fixture',releaseId:'fixture-release',releasedOn:'2026-12-31',
    attribution:'Synthetic GIS rehearsal',usage:'fixture_only'},
})
const sign=async(content:ReturnType<typeof draft>)=>({...content,checksumSha256:await checksumGeographicBoundaryFixture(content)})
const transition=(step:string,version=first)=>({version,step,decisionRef:'fixture-'+step})

beforeAll(async()=>{
  db=new PGlite()
  for(const name of ['0001_iam_foundation','0003_iam_lifecycle'])
    await db.exec(await readFile(new URL('../../database/postgres/'+name+'.sql',import.meta.url),'utf8'))
  for(const name of ['gis-location-ledger','gis-boundary-registry'])
    await db.exec(await readFile(new URL('../fixtures/'+name+'.sql',import.meta.url),'utf8'))
  await db.exec(`
    INSERT INTO ayn_office.workspaces VALUES ('fixture-office','Synthetic office'),('fixture-other','Separate');
    INSERT INTO ayn_office.access_events VALUES ('fixture-office','fixture-event','Event');
    INSERT INTO ayn_gis_fixture.location_facts VALUES
      ('fixture-office','pora','fixture-activity',1,NULL,1000,1001,'fixture-ingest',NULL,
        '{"kind":"missing","reason":"withheld"}',NULL);
  `)
  for(const subject of [owner,assistant,other,eventLead]){
    await db.query('INSERT INTO ayn_office.identities VALUES ($1,$2,1)',[subject,subject+'@example.invalid'])
    await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES ($1,$2,1,$3)',
      [hashes[subject]!.repeat(64),subject,expiresAt])
  }
  await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,event_id,role,parent_id,starts_at,expires_at)
    VALUES ('fixture-owner-mandate','fixture-owner','fixture-office',NULL,'owner',NULL,1,$1),
      ('fixture-assistant-mandate','fixture-assistant','fixture-office',NULL,'assistant','fixture-owner-mandate',1,$1),
      ('fixture-other-owner-mandate','fixture-other-owner','fixture-other',NULL,'owner',NULL,1,$1),
      ('fixture-event-lead-mandate','fixture-event-lead','fixture-office','fixture-event','event_lead',
        'fixture-assistant-mandate',1,$1)`,[expiresAt])
  await db.exec('SET ROLE ayn_gis_fixture_registrar')
},20000)
afterAll(async()=>{await db?.close()})

it('retains archived synthetic versions, validates geometry/provenance and does not change source facts',async()=>{
  const r=fixtureBoundaryRegistry(db)
  const proposal=await sign(draft())
  const simulated=await sign(draft(second,workspaceId,'official_fixture'))
  expect(await r.propose(actor(owner),{...proposal,checksumSha256:'0'.repeat(64)})).toEqual({status:'invalid_request'})
  expect(await r.propose(actor(owner),{...proposal,official:true})).toEqual({status:'invalid_request'})
  expect(await r.propose(actor(owner),proposal)).toEqual({status:'recorded',step:'draft',official:false})
  expect(await r.propose(actor(owner),proposal)).toEqual({status:'not_available'})
  expect(await r.transition(actor(owner),transition('published'))).toEqual({status:'not_available'})
  expect(await r.transition(actor(owner),transition('reviewed'))).toEqual({status:'not_available'})
  expect(await r.transition(actor(assistant),transition('reviewed'))).toMatchObject({status:'recorded'})
  expect(await r.transition(actor(assistant),transition('published'))).toEqual({status:'not_available'})
  expect(await r.transition(actor(owner),transition('published'))).toMatchObject({status:'recorded',official:false})
  expect(await r.transition(actor(owner),transition('archived'))).toMatchObject({status:'recorded',official:false})
  expect(await r.transition(actor(owner),transition('archived'))).toEqual({status:'not_available'})
  expect(await r.propose(actor(assistant),simulated)).toMatchObject({status:'recorded',step:'draft',official:false})

  const result=await r.inspect(actor(owner),[second,first])
  expect(result).toMatchObject({status:'ok',synthetic:true,versions:[
    {step:'draft',envelope:{official:false,boundary:{status:'official_fixture'},checksumSha256:simulated.checksumSha256}},
    {step:'archived',envelope:{official:false,boundary:{status:'temporary'},checksumSha256:proposal.checksumSha256},
      history:[
        {step:'draft',mandateId:owner+'-mandate',decisionRef:null},
        {step:'reviewed',mandateId:assistant+'-mandate',decisionRef:'fixture-reviewed'},
        {step:'published',mandateId:owner+'-mandate',decisionRef:'fixture-published'},
        {step:'archived',mandateId:owner+'-mandate',decisionRef:'fixture-archived'},
      ]},
  ]})
  await expect(db.exec('DELETE FROM ayn_gis_fixture.boundary_version_events')).rejects.toThrow('permission denied')
  await expect(db.exec('UPDATE ayn_gis_fixture.location_facts SET location=location')).rejects.toThrow('permission denied')
  const inspect=await r.inspect(actor(owner),[first])
  expect(inspect).toMatchObject({status:'ok',versions:[{step:'archived'}]})
  const {rows}=await db.query('SELECT count(*)::int AS n FROM ayn_gis_fixture.boundary_version_events')
  expect(rows).toEqual([{n:5}])
})

it('fails closed for wrong workspace, office role, session, mandate, or any missing requested version',async()=>{
  const r=fixtureBoundaryRegistry(db)
  const missing={datasetId:first.datasetId,versionId:'fixture-missing'}
  const proposal=await sign(draft(first,otherWorkspace))
  expect(await r.propose(actor(owner),proposal)).toEqual({status:'not_available'})
  expect(await r.propose(actor(other,otherWorkspace),proposal)).toMatchObject({status:'recorded'})
  expect(await r.inspect(actor(other,otherWorkspace),[first])).toMatchObject({status:'ok'})
  expect(await r.inspect(actor(owner),[first,missing])).toEqual({status:'not_available'})
  expect(await r.inspect(actor(owner),[first,first])).toEqual({status:'invalid_request'})
  expect(await r.inspect(actor(other),[first])).toEqual({status:'not_available'})
  expect(await r.inspect(actor(eventLead),[first])).toEqual({status:'not_available'})
  expect(await r.inspect({...actor(owner),mandateId:assistant+'-mandate'},[first])).toEqual({status:'not_available'})
  expect(await r.inspect({...actor(owner),idHash:hashes[assistant]!.repeat(64)},[first])).toEqual({status:'not_available'})
  expect(await r.transition(actor(other),transition('archived'))).toEqual({status:'not_available'})
  await db.exec('RESET ROLE')
  const facts=await db.query('SELECT revision,location FROM ayn_gis_fixture.location_facts')
  expect(facts.rows).toEqual([{revision:1,location:{kind:'missing',reason:'withheld'}}])
  await db.query('UPDATE ayn_office.sessions SET revoked_at=2 WHERE subject=$1',[owner])
  await db.exec('SET ROLE ayn_gis_fixture_registrar')
  expect(await r.inspect(actor(owner),[first])).toEqual({status:'not_available'})
})
