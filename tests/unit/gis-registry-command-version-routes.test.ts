import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {expect,it} from 'vitest'
import {sessionCookie} from '../../apps/api/src/access/auth'
import {hashToken} from '../../apps/api/src/access/repository'
import {postgresSessions} from '../../apps/api/src/access/postgres-sessions'
import {gisRegistryCommandRoutes} from '../../apps/api/src/gis/registry-command-routes'
import {gisRecordEvidenceRequest,gisSubmitVersionRequest} from '../../packages/contracts/src/gis-registry'

const root=new URL('../../',import.meta.url)
const read=(path:string)=>readFile(new URL(path,root),'utf8')
const dataset={
  datasetId:'11111111-2222-4333-8444-555555555555',datasetKind:'administrative_boundary',
  producerName:'Produsen sintetis',stewardName:'Pengelola sintetis',sourcePortal:'Portal sintetis',
  sourceItemId:'item-sintetis-1',title:'Batas sintetis',sourceUrl:'https://example.test/sintetis',
}
const version={
  requestId:'aaaaaaaa-2222-4333-8444-555555555555',versionId:'bbbbbbbb-2222-4333-8444-555555555555',
  sourceRelease:'Rilis sintetis 2026',sourcePublishedAt:'2026-06-01',
  sourceArtifactUrl:'https://example.test/artefak.geojson',sourceMetadataUrl:'https://example.test/metadata',
  sourceItemIdSnapshot:dataset.sourceItemId,producerNameSnapshot:dataset.producerName,
  stewardNameSnapshot:dataset.stewardName,sourcePortalSnapshot:dataset.sourcePortal,
  retrievedAt:'2026-12-31T00:00:00Z',metadataCheckedAt:'2026-12-31T00:05:00Z',
  licenseIdentifier:'tidak-dinyatakan',licenseUrl:'https://example.test/lisensi',reuseStatus:'permission_required',
  permittedOperations:['view_service'],intendedOperations:['view_service','store_copy'],
  attributionText:'Data sintetis uji',validFrom:'2026-06-01',validUntil:null,crs:'EPSG:4326',
  geometryFormat:'GeoJSON',featureCount:10,artifactSha256:'a'.repeat(64),normalizedSha256:null,
  electionYear:null,electoralLevel:null,reasonCode:'uji',
}
const evidence={
  requestId:'cccccccc-2222-4333-8444-555555555555',evidenceId:'bukti-1',evidenceKind:'license',
  evidenceUri:'https://example.test/bukti',evidenceSha256:null,notes:null,
}

it('validates submit-version and evidence contracts strictly',()=>{
  expect(gisSubmitVersionRequest.safeParse(version).success).toBe(true)
  const bad=(patch:Record<string,unknown>)=>gisSubmitVersionRequest.safeParse({...version,...patch}).success
  expect(bad({extra:1})).toBe(false)
  expect(bad({electionYear:2024})).toBe(false)
  expect(bad({electionYear:2024,electoralLevel:'DPRD_PROVINSI'})).toBe(true)
  expect(bad({validUntil:'2026-06-01'})).toBe(false)
  expect(bad({permittedOperations:['view_service','view_service']})).toBe(false)
  expect(bad({intendedOperations:[]})).toBe(false)
  expect(bad({artifactSha256:'xyz'})).toBe(false)
  expect(bad({licenseUrl:'http://x.test'})).toBe(false)
  expect(bad({sourcePublishedAt:'2026-13-45'})).toBe(false)
  expect(gisRecordEvidenceRequest.safeParse(evidence).success).toBe(true)
  expect(gisRecordEvidenceRequest.safeParse({...evidence,evidenceUri:'urn:izin:bpn-1'}).success).toBe(true)
  expect(gisRecordEvidenceRequest.safeParse({...evidence,evidenceUri:'http://x.test'}).success).toBe(false)
  expect(gisRecordEvidenceRequest.safeParse({...evidence,evidenceKind:'lain'}).success).toBe(false)
})

it('submits versions and records evidence over HTTP for the owner only, idempotently and without echoing evidence',async()=>{
  const pg=new PGlite()
  const expiresAt=Math.floor(Date.now()/1000)+3600
  const ownerCookie='7'.repeat(64),assistantCookie='8'.repeat(64)
  const owner={subject:'ver-owner',email:'ver-owner@example.invalid',expiresAt}
  const assistant={subject:'ver-assistant',email:'ver-assistant@example.invalid',expiresAt}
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
      INSERT INTO ayn_office.workspaces VALUES ('ver-workspace','Version fixture');
      INSERT INTO ayn_office.identities VALUES
        ('ver-owner','ver-owner@example.invalid',1),('ver-assistant','ver-assistant@example.invalid',1);
      INSERT INTO ayn_office.mandates(id,subject,workspace_id,event_id,division_id,role,parent_id,starts_at,expires_at) VALUES
        ('ver-root','ver-owner','ver-workspace',NULL,NULL,'owner',NULL,1,${expiresAt+600}),
        ('ver-child','ver-assistant','ver-workspace',NULL,NULL,'assistant','ver-root',1,${expiresAt+300});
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
    const base=(mandate:string)=>`/api/v1/workspaces/ver-workspace/gis/${mandate}/registry/datasets`
    const post=(path:string,body:unknown,headers:Record<string,string>)=>
      router.request(path,{method:'POST',headers,body:JSON.stringify(body)},env)
    const rows=async(sql:string)=>{
      await pg.exec('RESET ROLE')
      try {return (await pg.query<Record<string,number>>(sql)).rows[0]}
      finally {await pg.exec('SET ROLE ayn_staging_iam_agenda')}
    }
    const counts=()=>rows("SELECT (SELECT count(*) FROM ayn_office.gis_dataset_versions)::int AS v,(SELECT count(*) FROM ayn_office.gis_dataset_version_evidence)::int AS e")
    const versionsPath=base('ver-root')+'/'+dataset.datasetId+'/versions'
    const evidencePath=versionsPath+'/'+version.versionId+'/evidence'

    expect((await post(base('ver-root'),dataset,ownerHeaders)).status).toBe(201)
    // Unknown dataset, malformed ids, invalid payloads and non-owner callers change nothing.
    expect((await post(base('ver-root')+'/99999999-2222-4333-8444-555555555555/versions',version,ownerHeaders)).status).toBe(404)
    expect((await post(base('ver-root')+'/not-a-uuid/versions',version,ownerHeaders)).status).toBe(404)
    expect((await post(versionsPath,{...version,electionYear:2024},ownerHeaders)).status).toBe(400)
    expect((await post(base('ver-child')+'/'+dataset.datasetId+'/versions',version,assistantHeaders)).status).toBe(403)
    // Provenance that disagrees with the immutable dataset identity is refused by the SQL layer.
    expect((await post(versionsPath,{...version,producerNameSnapshot:'Produsen lain'},ownerHeaders)).status).toBe(400)
    expect(await counts()).toEqual({v:0,e:0})

    const submitted=await post(versionsPath,version,ownerHeaders)
    expect(submitted.status).toBe(201)
    const submittedBody=await submitted.json() as {result:string;decisionId:string}
    expect(submittedBody.result).toBe('submitted')
    const replay=await post(versionsPath,version,ownerHeaders)
    expect(replay.status).toBe(200)
    expect(await replay.json()).toEqual({result:'replayed',decisionId:submittedBody.decisionId})
    expect((await post(versionsPath,{...version,sourceRelease:'Rilis lain'},ownerHeaders)).status).toBe(409)
    // Only one unresolved submission per dataset.
    expect((await post(versionsPath,{...version,requestId:'dddddddd-2222-4333-8444-555555555555',
      versionId:'eeeeeeee-2222-4333-8444-555555555555'},ownerHeaders)).status).toBe(409)
    expect(await counts()).toEqual({v:1,e:0})

    // Evidence: owner only, unknown version 404, invalid 400, replay idempotent, URI never echoed.
    expect((await post(base('ver-child')+'/'+dataset.datasetId+'/versions/'+version.versionId+'/evidence',evidence,assistantHeaders)).status).toBe(403)
    expect((await post(versionsPath+'/99999999-2222-4333-8444-555555555555/evidence',evidence,ownerHeaders)).status).toBe(404)
    expect((await post(evidencePath,{...evidence,evidenceUri:'http://x.test'},ownerHeaders)).status).toBe(400)
    const recorded=await post(evidencePath,evidence,ownerHeaders)
    expect(recorded.status).toBe(201)
    const recordedText=await recorded.text()
    expect(JSON.parse(recordedText)).toEqual({result:'recorded',evidenceId:'bukti-1'})
    expect(recordedText).not.toContain('example.test')
    const evidenceReplay=await post(evidencePath,evidence,ownerHeaders)
    expect(evidenceReplay.status).toBe(200)
    expect(await evidenceReplay.json()).toEqual({result:'replayed',evidenceId:'bukti-1'})
    expect((await post(evidencePath,{...evidence,notes:'beda'},ownerHeaders)).status).toBe(409)
    expect(await counts()).toEqual({v:1,e:1})
  } finally {
    await pg.close()
  }
},60000)
