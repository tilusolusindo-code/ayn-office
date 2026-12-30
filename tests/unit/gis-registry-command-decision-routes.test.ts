import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {expect,it} from 'vitest'
import {sessionCookie} from '../../apps/api/src/access/auth'
import {hashToken} from '../../apps/api/src/access/repository'
import {postgresSessions} from '../../apps/api/src/access/postgres-sessions'
import {gisRegistryCommandRoutes} from '../../apps/api/src/gis/registry-command-routes'
import {gisDecideVersionRequest} from '../../packages/contracts/src/gis-registry'

const root=new URL('../../',import.meta.url)
const read=(path:string)=>readFile(new URL(path,root),'utf8')
const uid=(n:number)=>`${String(n).padStart(8,'0')}-2222-4333-8444-555555555555`
const kinds=['license','permission','attribution','checksum','crs','topology','feature_codes','source_metadata'] as const
const refs=Object.fromEntries(kinds.map(kind=>[kind,'e-'+kind]))
const dataset={
  datasetId:uid(1),datasetKind:'administrative_boundary',producerName:'Produsen sintetis',
  stewardName:'Pengelola sintetis',sourcePortal:'Portal sintetis',sourceItemId:'item-sintetis-1',
  title:'Batas sintetis',sourceUrl:'https://example.test/sintetis',
}
const version=(n:number,reuseStatus:string,operations:string[])=>({
  requestId:uid(100+n),versionId:uid(200+n),sourceRelease:'Rilis sintetis '+n,sourcePublishedAt:'2026-06-01',
  sourceArtifactUrl:'https://example.test/artefak.geojson',sourceMetadataUrl:'https://example.test/metadata',
  sourceItemIdSnapshot:dataset.sourceItemId,producerNameSnapshot:dataset.producerName,
  stewardNameSnapshot:dataset.stewardName,sourcePortalSnapshot:dataset.sourcePortal,
  retrievedAt:'2026-12-31T00:00:00Z',metadataCheckedAt:'2026-12-31T00:05:00Z',
  licenseIdentifier:'sintetis',licenseUrl:'https://example.test/lisensi',reuseStatus,
  permittedOperations:operations,intendedOperations:operations,attributionText:'Data sintetis uji',
  validFrom:'2026-06-01',validUntil:null,crs:'EPSG:4326',geometryFormat:'GeoJSON',featureCount:10,
  artifactSha256:'a'.repeat(64),normalizedSha256:null,electionYear:null,electoralLevel:null,reasonCode:'uji',
})
const evidenceFor=(n:number,kind:(typeof kinds)[number])=>({
  requestId:uid(300+n*10+kinds.indexOf(kind)),evidenceId:'e-'+kind,evidenceKind:kind,
  evidenceUri:kind==='license'?'https://example.test/lisensi':kind==='source_metadata'?'https://example.test/metadata':'https://example.test/bukti/'+kind,
  evidenceSha256:kind==='checksum'?'a'.repeat(64):kind==='permission'?'b'.repeat(64):null,notes:null,
})

it('validates the decision contract strictly',()=>{
  const ok=(value:unknown)=>gisDecideVersionRequest.safeParse(value).success
  expect(ok({requestId:uid(1),action:'rejected',reasonCode:'uji'})).toBe(true)
  expect(ok({requestId:uid(1),action:'rejected',reasonCode:'uji',evidenceRefs:{license:'x'}})).toBe(false)
  expect(ok({requestId:uid(1),action:'approved_for_uat',reasonCode:'uji'})).toBe(false)
  expect(ok({requestId:uid(1),action:'approved_for_uat',reasonCode:'uji',evidenceRefs:{license:'x'}})).toBe(false)
  expect(ok({requestId:uid(1),action:'approved_for_uat',reasonCode:'uji',evidenceRefs:refs})).toBe(true)
  expect(ok({requestId:uid(1),action:'resmi',reasonCode:'uji'})).toBe(false)
  expect(ok({requestId:uid(1),action:'returned',reasonCode:'uji',extra:1})).toBe(false)
})

it('decides versions over HTTP: returns, approves for UAT only with a complete matching evidence set, rejects, and closes the ledger',async()=>{
  const pg=new PGlite()
  const expiresAt=Math.floor(Date.now()/1000)+3600
  const ownerCookie='7'.repeat(64),assistantCookie='8'.repeat(64)
  const owner={subject:'dec-owner',email:'dec-owner@example.invalid',expiresAt}
  const assistant={subject:'dec-assistant',email:'dec-assistant@example.invalid',expiresAt}
  try {
    for(const migration of ['0001_iam_foundation','0003_iam_lifecycle','0004_pora_events','0005_agenda',
      '0009_staging_iam_agenda_role','0011_staging_delegation_role','0022_staging_request_scope',
      '0053_mandate_role_change','0054_staging_mandate_role_change_role',
      '0055_mandate_lifecycle_audit_definer','0058_g09_access_hardening','0059_g09_mandate_transition_locking',
      '0060_gis_registry_v3_registry','0061_gis_registry_v3_read_authorization',
      '0062_gis_registry_v3_geometry_storage','0063_gis_registry_v3_security_owners'])
      await pg.exec(await read('database/postgres/'+migration+'.sql'))
    await pg.exec(await read('tests/postgres/gis-registry-v3-definer-role.sql'))
    await pg.exec(`
      INSERT INTO ayn_office.workspaces VALUES ('dec-workspace','Decision fixture');
      INSERT INTO ayn_office.identities VALUES
        ('dec-owner','dec-owner@example.invalid',1),('dec-assistant','dec-assistant@example.invalid',1);
      INSERT INTO ayn_office.mandates(id,subject,workspace_id,event_id,division_id,role,parent_id,starts_at,expires_at) VALUES
        ('dec-root','dec-owner','dec-workspace',NULL,NULL,'owner',NULL,1,${expiresAt+600}),
        ('dec-child','dec-assistant','dec-workspace',NULL,NULL,'assistant','dec-root',1,${expiresAt+300});
    `)
    expect(await postgresSessions(pg).startSession(owner,await hashToken(ownerCookie),expiresAt)).toBe(true)
    expect(await postgresSessions(pg).startSession(assistant,await hashToken(assistantCookie),expiresAt)).toBe(true)
    await pg.exec('SET ROLE ayn_staging_iam_agenda')

    const identities:Record<string,typeof owner>={[owner.subject]:owner,[assistant.subject]:assistant}
    const router=gisRegistryCommandRoutes(async assertion=>assertion?identities[assertion]:undefined,()=>pg as never,()=>true)
    const env={APP_MODE:'development',ACCESS_TEAM_DOMAIN:'fixture.cloudflareaccess.com',ACCESS_AUDIENCE:'a'.repeat(64)}
    const hdr=(who:typeof owner,cookie:string)=>({
      'Cf-Access-Jwt-Assertion':who.subject,Cookie:sessionCookie+'='+cookie,Origin:'http://localhost','Content-Type':'application/json',
    })
    const ownerHeaders=hdr(owner,ownerCookie),assistantHeaders=hdr(assistant,assistantCookie)
    const base='/api/v1/workspaces/dec-workspace/gis/dec-root/registry/datasets'
    const post=(path:string,body:unknown,headers=ownerHeaders)=>
      router.request(path,{method:'POST',headers,body:JSON.stringify(body)},env)
    const decisionRows=async()=>{
      await pg.exec('RESET ROLE')
      try {return (await pg.query<{action:string;n:number}>(
        'SELECT action,count(*)::int AS n FROM ayn_office.gis_dataset_decisions GROUP BY action ORDER BY action')).rows}
      finally {await pg.exec('SET ROLE ayn_staging_iam_agenda')}
    }
    const vPath=(n:number)=>`${base}/${dataset.datasetId}/versions/${uid(200+n)}`
    const decide=(n:number,body:unknown,headers=ownerHeaders)=>post(vPath(n)+'/decision',body,headers)

    expect((await post(base,dataset)).status).toBe(201)
    // Version 1: permission still required, so approval must be refused by the SQL layer.
    const v1=version(1,'permission_required',['view_service'])
    expect((await post(`${base}/${dataset.datasetId}/versions`,v1)).status).toBe(201)
    for(const kind of kinds)expect((await post(vPath(1)+'/evidence',evidenceFor(1,kind))).status).toBe(201)
    expect((await decide(1,{requestId:uid(401),action:'approved_for_uat',reasonCode:'uji',evidenceRefs:refs})).status).toBe(400)
    // Unknown version, assistant and unknown dataset.
    expect((await post(`${base}/${dataset.datasetId}/versions/${uid(299)}/decision`,{requestId:uid(402),action:'returned',reasonCode:'uji'})).status).toBe(404)
    expect((await post('/api/v1/workspaces/dec-workspace/gis/dec-child/registry/datasets/'+dataset.datasetId+'/versions/'+uid(201)+'/decision',
      {requestId:uid(403),action:'returned',reasonCode:'uji'},assistantHeaders)).status).toBe(403)
    // Return it: a terminal state, replay is idempotent, a different payload under the same request id conflicts.
    const returned=await decide(1,{requestId:uid(404),action:'returned',reasonCode:'lisensi-belum-jelas'})
    expect(returned.status).toBe(201)
    const returnedBody=await returned.json() as {result:string;decisionId:string}
    expect(returnedBody.result).toBe('returned')
    const replay=await decide(1,{requestId:uid(404),action:'returned',reasonCode:'lisensi-belum-jelas'})
    expect(replay.status).toBe(200)
    expect(await replay.json()).toEqual({result:'replayed',decisionId:returnedBody.decisionId})
    expect((await decide(1,{requestId:uid(404),action:'rejected',reasonCode:'lisensi-belum-jelas'})).status).toBe(409)
    // A decided version accepts neither a second decision nor new evidence.
    expect((await decide(1,{requestId:uid(405),action:'rejected',reasonCode:'uji'})).status).toBe(409)
    expect((await post(vPath(1)+'/evidence',{...evidenceFor(1,'crs'),requestId:uid(499),evidenceId:'e-crs-2'})).status).toBe(409)

    // Version 2: permission granted. Approval needs the full, matching evidence set.
    const v2=version(2,'permission_granted',['view_service'])
    expect((await post(`${base}/${dataset.datasetId}/versions`,v2)).status).toBe(201)
    for(const kind of kinds.slice(0,7))expect((await post(vPath(2)+'/evidence',evidenceFor(2,kind))).status).toBe(201)
    expect((await decide(2,{requestId:uid(406),action:'approved_for_uat',reasonCode:'uji',evidenceRefs:refs})).status).toBe(400)
    expect((await post(vPath(2)+'/evidence',evidenceFor(2,'source_metadata'))).status).toBe(201)
    const approved=await decide(2,{requestId:uid(407),action:'approved_for_uat',reasonCode:'uji-sintetis',evidenceRefs:refs})
    expect(approved.status).toBe(201)
    expect((await approved.json() as {result:string}).result).toBe('approved_for_uat')

    // Dataset 2: a rejection.
    const other={...dataset,datasetId:uid(2),sourceItemId:'item-sintetis-2'}
    const v3={...version(3,'unknown',['view_service']),sourceItemIdSnapshot:'item-sintetis-2'}
    expect((await post(base,other)).status).toBe(201)
    expect((await post(`${base}/${other.datasetId}/versions`,v3)).status).toBe(201)
    const rejected=await post(`${base}/${other.datasetId}/versions/${v3.versionId}/decision`,{requestId:uid(408),action:'rejected',reasonCode:'tidak-sah'})
    expect(rejected.status).toBe(201)

    expect(await decisionRows()).toEqual([
      {action:'approved_for_uat',n:1},{action:'rejected',n:1},{action:'returned',n:1},{action:'submitted',n:3},
    ])
  } finally {
    await pg.close()
  }
},90000)
