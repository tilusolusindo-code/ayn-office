import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {describe,expect,it} from 'vitest'
import {sessionCookie} from '../../apps/api/src/access/auth'
import {hashToken} from '../../apps/api/src/access/repository'
import {postgresSessions} from '../../apps/api/src/access/postgres-sessions'
import {gisRegistryCommandRoutes} from '../../apps/api/src/gis/registry-command-routes'
import {gisArchiveDatasetRequest,gisCreateDatasetRequest} from '../../packages/contracts/src/gis-registry'

const root=new URL('../../',import.meta.url)
const read=(path:string)=>readFile(new URL(path,root),'utf8')
const dataset={
  datasetId:'11111111-2222-4333-8444-555555555555',datasetKind:'administrative_boundary',
  producerName:'Produsen sintetis',stewardName:'Pengelola sintetis',sourcePortal:'Portal sintetis',
  sourceItemId:'item-sintetis-1',title:'Batas sintetis',sourceUrl:'https://example.test/sintetis',
}

describe('GIS Registry command contracts and boundary',()=>{
  it('rejects unknown fields, non-https sources and blank text',()=>{
    expect(gisCreateDatasetRequest.safeParse(dataset).success).toBe(true)
    expect(gisCreateDatasetRequest.safeParse({...dataset,extra:1}).success).toBe(false)
    expect(gisCreateDatasetRequest.safeParse({...dataset,sourceUrl:'http://example.test/x'}).success).toBe(false)
    expect(gisCreateDatasetRequest.safeParse({...dataset,title:'   '}).success).toBe(false)
    expect(gisArchiveDatasetRequest.safeParse({requestId:'aaaaaaaa-2222-4333-8444-555555555555',reasonCode:'x'}).success).toBe(true)
    expect(gisArchiveDatasetRequest.safeParse({requestId:'bad',reasonCode:'x'}).success).toBe(false)
  })

  it('stays off by default behind its own gate, calls only definer commands and has no delete',async()=>{
    const route=await read('apps/api/src/gis/registry-command-routes.ts')
    const mount=await read('apps/api/src/postgres-staging.ts')
    const config=await read('apps/postgres-staging/worker-config.ts')
    expect(route).toContain('writeEnabled:(env:WorkerBindings)=>boolean=()=>false')
    expect(route).toContain("c.env.APP_MODE!=='development'||!writeEnabled(c.env)")
    expect(route).toContain("actor.role!=='owner'||actor.event_id!==null||actor.division_id!==null")
    expect(route).toContain('ayn_office.gis_create_dataset(')
    expect(route).toContain('ayn_office.gis_archive_dataset(')
    expect(route).not.toMatch(/INSERT INTO|UPDATE ayn_office|DELETE FROM/i)
    expect(route).not.toContain('app.delete')
    expect(mount).toContain("ENABLE_POSTGRES_STAGING_GIS_REGISTRY_WRITE==='true'")
    expect(config).toContain("AYN_STAGING_GIS_REGISTRY_WRITE === 'true'")
    expect(config).toContain('gisRegistryWrite&&(!gisGeometry||!v33)')
  })
})

it('creates and archives datasets over HTTP for the owner only, idempotently and with audit rows',async()=>{
  const pg=new PGlite()
  const expiresAt=Math.floor(Date.now()/1000)+3600
  const ownerCookie='7'.repeat(64),assistantCookie='8'.repeat(64)
  const owner={subject:'cmd-owner',email:'cmd-owner@example.invalid',expiresAt}
  const assistant={subject:'cmd-assistant',email:'cmd-assistant@example.invalid',expiresAt}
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
      INSERT INTO ayn_office.workspaces VALUES ('cmd-workspace','Command fixture');
      INSERT INTO ayn_office.identities VALUES
        ('cmd-owner','cmd-owner@example.invalid',1),('cmd-assistant','cmd-assistant@example.invalid',1);
      INSERT INTO ayn_office.mandates(id,subject,workspace_id,event_id,division_id,role,parent_id,starts_at,expires_at) VALUES
        ('cmd-root','cmd-owner','cmd-workspace',NULL,NULL,'owner',NULL,1,${expiresAt+600}),
        ('cmd-child','cmd-assistant','cmd-workspace',NULL,NULL,'assistant','cmd-root',1,${expiresAt+300});
    `)
    expect(await postgresSessions(pg).startSession(owner,await hashToken(ownerCookie),expiresAt)).toBe(true)
    expect(await postgresSessions(pg).startSession(assistant,await hashToken(assistantCookie),expiresAt)).toBe(true)
    await pg.exec('SET ROLE ayn_staging_iam_agenda')

    const identities:Record<string,typeof owner>={[owner.subject]:owner,[assistant.subject]:assistant}
    const build=(enabled:boolean)=>gisRegistryCommandRoutes(async assertion=>assertion?identities[assertion]:undefined,()=>pg as never,()=>enabled)
    const router=build(true)
    const env={APP_MODE:'development',ACCESS_TEAM_DOMAIN:'fixture.cloudflareaccess.com',ACCESS_AUDIENCE:'a'.repeat(64)}
    const hdr=(who:typeof owner,cookie:string,extra:Record<string,string>={})=>({
      'Cf-Access-Jwt-Assertion':who.subject,Cookie:sessionCookie+'='+cookie,Origin:'http://localhost',
      'Content-Type':'application/json',...extra,
    })
    const base=(mandate:string)=>`/api/v1/workspaces/cmd-workspace/gis/${mandate}/registry/datasets`
    const post=(path:string,body:unknown,headers:Record<string,string>,app=router,raw?:string)=>
      app.request(path,{method:'POST',headers,body:raw??JSON.stringify(body)},env)
    const ownerHeaders=hdr(owner,ownerCookie)
    // Counts are read as the fixture superuser: the HTTP role cannot see these tables directly.
    const counts=async()=>{
      await pg.exec('RESET ROLE')
      try {
        return (await pg.query<{d:number;a:number}>(
          "SELECT (SELECT count(*) FROM ayn_office.gis_datasets)::int AS d,(SELECT count(*) FROM ayn_office.gis_dataset_decisions WHERE action='archived')::int AS a")).rows[0]
      } finally {await pg.exec('SET ROLE ayn_staging_iam_agenda')}
    }

    // Release gate off by default: the route does not exist.
    expect((await post(base('cmd-root'),dataset,ownerHeaders,build(false))).status).toBe(404)
    // No session, wrong origin, wrong content type, unknown field, non-https URL, oversized body.
    expect((await post(base('cmd-root'),dataset,{'Cf-Access-Jwt-Assertion':owner.subject,'Content-Type':'application/json',Origin:'http://localhost'})).status).toBe(401)
    expect((await post(base('cmd-root'),dataset,hdr(owner,ownerCookie,{Origin:'https://evil.example'}))).status).toBe(403)
    expect((await post(base('cmd-root'),dataset,hdr(owner,ownerCookie,{'Content-Type':'text/plain'}))).status).toBe(400)
    expect((await post(base('cmd-root'),{...dataset,extra:1},ownerHeaders)).status).toBe(400)
    expect((await post(base('cmd-root'),{...dataset,sourceUrl:'http://x.test'},ownerHeaders)).status).toBe(400)
    expect((await post(base('cmd-root'),{...dataset,title:'x'.repeat(17000)},ownerHeaders)).status).toBe(413)
    // An assistant mandate is refused even though the SQL function would admit it.
    expect((await post(base('cmd-child'),dataset,hdr(assistant,assistantCookie))).status).toBe(403)
    expect(await counts()).toEqual({d:0,a:0})

    const created=await post(base('cmd-root'),dataset,ownerHeaders)
    expect(created.status).toBe(201)
    expect(await created.json()).toEqual({result:'created',datasetId:dataset.datasetId})
    const replay=await post(base('cmd-root'),dataset,ownerHeaders)
    expect(replay.status).toBe(200)
    expect(await replay.json()).toEqual({result:'replayed',datasetId:dataset.datasetId})
    expect((await post(base('cmd-root'),{...dataset,title:'Judul lain'},ownerHeaders)).status).toBe(409)
    expect(await counts()).toEqual({d:1,a:0})
    expect(created.headers.get('Cache-Control')).toBe('no-store')

    const archivePath=base('cmd-root')+'/'+dataset.datasetId+'/archive'
    const requestId='aaaaaaaa-2222-4333-8444-555555555555'
    // The assistant's own mandate is refused (403); using the owner's mandate id with the assistant's session is unknown (404).
    expect((await post(base('cmd-child')+'/'+dataset.datasetId+'/archive',{requestId,reasonCode:'uji'},hdr(assistant,assistantCookie))).status).toBe(403)
    expect((await post(archivePath,{requestId,reasonCode:'uji'},hdr(assistant,assistantCookie))).status).toBe(404)
    expect((await post(base('cmd-root')+'/not-a-uuid/archive',{requestId,reasonCode:'uji'},ownerHeaders)).status).toBe(404)
    expect((await post(base('cmd-root')+'/99999999-2222-4333-8444-555555555555/archive',{requestId,reasonCode:'uji'},ownerHeaders)).status).toBe(404)
    const archived=await post(archivePath,{requestId,reasonCode:'uji'},ownerHeaders)
    expect(archived.status).toBe(200)
    const archivedBody=await archived.json() as {result:string;decisionId:string}
    expect(archivedBody.result).toBe('archived')
    const again=await post(archivePath,{requestId,reasonCode:'uji'},ownerHeaders)
    expect(again.status).toBe(200)
    expect(await again.json()).toEqual({result:'replayed',decisionId:archivedBody.decisionId})
    expect((await post(archivePath,{requestId:'bbbbbbbb-2222-4333-8444-555555555555',reasonCode:'uji'},ownerHeaders)).status).toBe(409)
    expect(await counts()).toEqual({d:1,a:1})

    // There is no delete or update route.
    expect((await router.request(base('cmd-root')+'/'+dataset.datasetId,{method:'DELETE',headers:ownerHeaders},env)).status).toBe(404)
  } finally {
    await pg.close()
  }
},60000)
