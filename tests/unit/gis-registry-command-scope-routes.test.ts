import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {expect,it} from 'vitest'
import {sessionCookie} from '../../apps/api/src/access/auth'
import {hashToken} from '../../apps/api/src/access/repository'
import {postgresSessions} from '../../apps/api/src/access/postgres-sessions'
import {gisRegistryCommandRoutes} from '../../apps/api/src/gis/registry-command-routes'
import {scopePostgres} from '../../apps/api/src/postgres/request-scope'
import {gisGrantScopeRequest,gisRevokeScopeRequest} from '../../packages/contracts/src/gis-registry'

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

it('validates the scope contracts strictly',()=>{
  const grant={eventId:uid(1),requestId:uid(2),targetMandateId:'dec-child',reasonCode:'uji'}
  expect(gisGrantScopeRequest.safeParse(grant).success).toBe(true)
  expect(gisGrantScopeRequest.safeParse({...grant,featureCodes:['A']}).success).toBe(false)
  expect(gisGrantScopeRequest.safeParse({...grant,targetMandateId:'bad id!'}).success).toBe(false)
  expect(gisRevokeScopeRequest.safeParse({eventId:uid(1),requestId:uid(2),reasonCode:'uji'}).success).toBe(true)
  expect(gisRevokeScopeRequest.safeParse({eventId:uid(1),requestId:uid(2)}).success).toBe(false)
})

it('grants and revokes all-features scope for an approved version only, idempotently, with a real read effect',async()=>{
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
      INSERT INTO ayn_office.workspaces VALUES ('dec-workspace','Scope fixture');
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
    const vPath=(n:number)=>`${base}/${dataset.datasetId}/versions/${uid(200+n)}`
    const canRead=async(n:number)=>{
      const scoped=scopePostgres(pg as never,'dec-assistant',assistantCookie,'dec-child')
      return (await scoped.query<{ok:boolean}>(
        'SELECT ayn_office.gis_can_read_dataset_version($1,$2,$3,$4) AS ok',['dec-workspace','dec-child',dataset.datasetId,uid(200+n)])).rows[0]?.ok
    }
    const scopeEvents=async()=>{
      await pg.exec('RESET ROLE')
      try {return (await pg.query<{action:string;n:number}>(
        'SELECT action,count(*)::int AS n FROM ayn_office.gis_mandate_dataset_scope_events GROUP BY action ORDER BY action')).rows}
      finally {await pg.exec('SET ROLE ayn_staging_iam_agenda')}
    }

    expect((await post(base,dataset)).status).toBe(201)
    // Version 1 is only submitted: it is not eligible for any scope grant.
    expect((await post(`${base}/${dataset.datasetId}/versions`,version(1,'permission_granted',['view_service']))).status).toBe(201)
    const grant1={eventId:uid(501),requestId:uid(601),targetMandateId:'dec-child',reasonCode:'uji'}
    expect((await post(vPath(1)+'/scope',grant1)).status).toBe(409)
    for(const kind of kinds)expect((await post(vPath(1)+'/evidence',evidenceFor(1,kind))).status).toBe(201)
    expect((await post(vPath(1)+'/decision',{requestId:uid(701),action:'approved_for_uat',reasonCode:'uji',evidenceRefs:refs})).status).toBe(201)

    // Owner-only, valid ids and unknown targets.
    expect((await post('/api/v1/workspaces/dec-workspace/gis/dec-child/registry/datasets/'+dataset.datasetId+'/versions/'+uid(201)+'/scope',
      grant1,assistantHeaders)).status).toBe(403)
    expect((await post(base+'/not-a-uuid/versions/'+uid(201)+'/scope',grant1)).status).toBe(404)
    expect((await post(vPath(1)+'/scope',{...grant1,featureCodes:['A']})).status).toBe(400)
    expect((await post(vPath(1)+'/scope',{...grant1,eventId:uid(502),requestId:uid(602),targetMandateId:'tidak-ada'})).status).toBeGreaterThanOrEqual(400)
    expect(await scopeEvents()).toEqual([])
    expect(await canRead(1)).toBe(false)

    const granted=await post(vPath(1)+'/scope',grant1)
    expect(granted.status).toBe(201)
    expect(await granted.json()).toEqual({result:'granted',eventId:grant1.eventId})
    const replay=await post(vPath(1)+'/scope',grant1)
    expect(replay.status).toBe(200)
    expect(await replay.json()).toEqual({result:'replayed',eventId:grant1.eventId})
    expect((await post(vPath(1)+'/scope',{...grant1,reasonCode:'lain'})).status).toBe(409)
    expect(await canRead(1)).toBe(true)

    // Revoke: unknown grant 404, success 201, replay 200, second revoke 409, read access gone.
    const revokePath=vPath(1)+'/scope/'+grant1.eventId+'/revoke'
    expect((await post(vPath(1)+'/scope/'+uid(999)+'/revoke',{eventId:uid(503),requestId:uid(603),reasonCode:'uji'})).status).toBe(404)
    const revokeBody={eventId:uid(504),requestId:uid(604),reasonCode:'selesai'}
    const revoked=await post(revokePath,revokeBody)
    expect(revoked.status).toBe(201)
    expect(await revoked.json()).toEqual({result:'revoked',eventId:uid(504)})
    const revokeReplay=await post(revokePath,revokeBody)
    expect(revokeReplay.status).toBe(200)
    expect(await revokeReplay.json()).toEqual({result:'replayed',eventId:uid(504)})
    expect((await post(revokePath,{eventId:uid(505),requestId:uid(605),reasonCode:'lagi'})).status).toBe(409)
    expect(await canRead(1)).toBe(false)
    expect(await scopeEvents()).toEqual([{action:'granted',n:1},{action:'revoked',n:1}])
  } finally {
    await pg.close()
  }
},90000)
