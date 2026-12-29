// Worker HTTP integration for registered GIS geometry.
// Drives the real createPostgresStaging() Worker handler (Access verifier seam ->
// session cookie -> scopePostgres() -> repository -> PostgreSQL) against a
// disposable PostgreSQL with the GIS V3 proposals applied. Skipped unless
// AYN_GIS_HTTP_ADMIN_URL points at such a database (see gis-registry-v3.yml).
// All identities and geometry are synthetic.
import {afterAll,beforeAll,describe,expect,it} from 'vitest'
import {createPostgresStaging} from '../../apps/api/src/postgres-staging'
import {openHyperdrivePostgres} from '../../apps/api/src/postgres/client'
import {createAccessVerifier} from '../../apps/api/src/access/identity'
import {createLocalJWKSet,exportJWK,generateKeyPair,SignJWT} from 'jose'
import {canonicalJson,sha256Hex} from '../../apps/api/src/gis/geometry-validation'

const adminUrl=process.env.AYN_GIS_HTTP_ADMIN_URL
const origin='https://office-preview.example.invalid'
const issuer='https://ayn-test.cloudflareaccess.com'
const audience='a'.repeat(64)
const run=Math.floor(Math.random()*0xffffff).toString(16).padStart(6,'0') // unique per run: history tables are append-only
const tok=(n:string)=>(n+run.repeat(11)).slice(0,64)
const tokens={owner:tok('1'),grantee:tok('2'),outsider:tok('3'),revokedSession:tok('4'),unknown:tok('9')}
const ws=`gis-http-ws-${run}`, otherWs=`gis-http-other-ws-${run}`
const sub={owner:`gis-http-owner-${run}`,grantee:`gis-http-grantee-${run}`,outsider:`gis-http-outsider-${run}`}
const subjects:Record<string,string>={owner:sub.owner,grantee:sub.grantee,outsider:sub.outsider,revokedSession:sub.grantee}
const id=(n:number)=>`dddddddd-dddd-4ddd-8ddd-${run}${n.toString(16).padStart(6,'0')}`
const D={ok:id(0x101),revokeMandate:id(0x102),revokeScope:id(0x103),archived:id(0x104),empty:id(0x105),tamper:id(0x106),oversize:id(0x107),large:id(0x108)}
const V={ok:id(0x201),revokeMandate:id(0x202),revokeScope:id(0x203),archived:id(0x204),empty:id(0x205),tamper:id(0x206),oversize:id(0x207),large:id(0x208)}
const M={owner:`gis-http-owner-${run}-m`,ok:`gis-http-g1-${run}-m`,revokeMandate:`gis-http-g2-${run}-m`,revokeScope:`gis-http-g3-${run}-m`,
  archived:`gis-http-g4-${run}-m`,ungranted:`gis-http-g5-${run}-m`,outsider:`gis-http-outsider-${run}-m`}

const square=(name:string,pad=0)=>({type:'FeatureCollection',features:[{type:'Feature',id:name,
  properties:pad?{synthetic:true,pad:'x'.repeat(pad)}:{synthetic:true},
  geometry:{type:'Polygon',coordinates:[[[106.8,-6.2],[106.9,-6.2],[106.9,-6.1],[106.8,-6.1],[106.8,-6.2]]]}}]})

describe.skipIf(!adminUrl)('GIS geometry Worker HTTP integration (real handler, real PostgreSQL)',()=>{
  const admin=adminUrl?openHyperdrivePostgres({connectionString:adminUrl}):undefined as never
  const workerUrl=(()=>{
    if(!adminUrl)return ''
    const u=new URL(adminUrl);u.username='ayn_http_worker';u.password='synthetic-http-worker';return u.toString()
  })()
  let privateKey:Awaited<ReturnType<typeof generateKeyPair>>['privateKey']
  let localJwks:ReturnType<typeof createLocalJWKSet>
  const verify=createAccessVerifier(()=>localJwks)
  const worker=createPostgresStaging(verify,binding=>openHyperdrivePostgres(binding))
  async function jwtFor(who:keyof typeof tokens) {
    const subject=subjects[who]??`gis-http-unknown-${run}`
    return new SignJWT({email:`${subject}@example.invalid`}).setProtectedHeader({alg:'RS256',kid:'ayn-test-key'})
      .setIssuer(issuer).setAudience(audience).setSubject(subject).setIssuedAt().setExpirationTime('5m').sign(privateKey)
  }
  const env={APP_MODE:'development',ACCESS_TEAM_DOMAIN:'ayn-test.cloudflareaccess.com',ACCESS_AUDIENCE:audience,
    ENABLE_POSTGRES_STAGING_V33:'true',ENABLE_POSTGRES_STAGING_GIS_GEOMETRY:'true',ENABLE_POSTGRES_STAGING_GIS_GEOMETRY_INGEST:'true',AYN_HYPERDRIVE:{connectionString:workerUrl}}
  const path=(w:string,m:string,d:string,v:string)=>`/api/v1/workspaces/${w}/gis/${m}/datasets/${d}/versions/${v}/geometry`
  async function call(who:keyof typeof tokens|'none',url:string,init:RequestInit={},e:Record<string,unknown>=env) {
    const headers=new Headers(init.headers)
    if(who!=='none'){
      headers.set('Cookie',`__Host-ayn_session=${tokens[who]}`)
      if(!headers.has('Cf-Access-Jwt-Assertion'))headers.set('Cf-Access-Jwt-Assertion',await jwtFor(who))
    }
    return worker.fetch(new Request(origin+url,{...init,headers}),e as never)
  }
  const get=(who:keyof typeof tokens|'none',w:string,m:string,d:string,v:string,e?:Record<string,unknown>)=>call(who,path(w,m,d,v),{},e)
  const post=(who:keyof typeof tokens,d:string,v:string,body:unknown,extra:Record<string,string>={})=>
    call(who,path(ws,M.owner,d,v),{method:'POST',body:typeof body==='string'?body:JSON.stringify(body),
      headers:{'Content-Type':'application/json',Origin:origin,...extra}})
  const noLeak=async(response:Response)=>{
    const text=await response.text()
    expect(text).not.toContain('coordinates');expect(text).not.toContain('FeatureCollection')
    expect(text).not.toContain('106.8');expect(text).not.toContain('sourceRelease')
    return text
  }
  const as=<T,>(subject:string,token:string,mandate:string,fn:(tx:{query:<R>(s:string,p?:(string|number|null)[])=>Promise<{rows:R[]}>})=>Promise<T>)=>
    admin.transaction(async tx=>{
      await tx.query("SELECT set_config('ayn.subject',$1,true),set_config('ayn.session_token',$2,true),set_config('ayn.mandate',$3,true)",[subject,token,mandate])
      await tx.query('SET LOCAL ROLE ayn_staging_iam_agenda')
      return fn(tx as never)
    })
  const kinds=['license','permission','attribution','checksum','crs','topology','feature_codes','source_metadata']
  let seq=0x1000
  const next=()=>id(seq++)

  async function registerVersion(key:keyof typeof D,approve:boolean,beforeApprove?:()=>Promise<void>) {
    const d=D[key],v=V[key],label=`http-${key}`
    await as(sub.owner,tokens.owner,M.owner,async tx=>{
      const created=await tx.query<{result:string}>(`SELECT result FROM ayn_office.gis_create_dataset($1,$2::uuid,'administrative_boundary',
        'Synthetic producer','Synthetic steward','Synthetic portal',$3,'Synthetic http dataset','https://example.invalid/http')`,[ws,d,label])
      const createdRow=created.rows[0]
      if(!createdRow)throw new Error('GIS dataset creation returned no result row')
      expect(createdRow.result).toBe('created')
      const submitted=await tx.query<{result:string}>(`SELECT result FROM ayn_office.gis_submit_dataset_version($1,$2::uuid,$3::uuid,$4::uuid,
        $5,DATE '2026-01-01','https://example.invalid/a.geojson','https://example.invalid/m.json',$6,'Synthetic producer','Synthetic steward','Synthetic portal',
        statement_timestamp(),statement_timestamp(),'Synthetic permission record','https://example.invalid/license','permission_granted',
        ARRAY['view_service']::text[],ARRAY['view_service']::text[],'Synthetic attribution',DATE '2026-01-01',NULL,'EPSG:4326','GeoJSON',1,
        repeat('a',64),NULL,NULL,NULL,'http_submission')`,[ws,d,v,next(),'release-'+label,label])
      expect(submitted.rows[0]!.result).toBe('submitted')
      for(const kind of kinds) await tx.query(`SELECT * FROM ayn_office.gis_record_dataset_version_evidence($1,$2::uuid,$3::uuid,$4,$5::uuid,$6,
        $7,$8,'Synthetic evidence')`,[ws,d,v,`${label}-${kind}`,next(),kind,
        kind==='license'?'https://example.invalid/license':kind==='source_metadata'?'https://example.invalid/m.json':'urn:synthetic:'+kind,
        kind==='checksum'?'a'.repeat(64):kind==='permission'?'b'.repeat(64):null])
    })
    if(beforeApprove)await beforeApprove()
    if(!approve)return
    const refs=Object.fromEntries(kinds.map(k=>[k,`${label}-${k}`]))
    await as(sub.owner,tokens.owner,M.owner,async tx=>{
      const r=await tx.query<{result:string}>('SELECT result FROM ayn_office.gis_decide_dataset_version($1,$2::uuid,$3::uuid,$4::uuid,$5,$6,$7::text::jsonb)',
        [ws,d,v,next(),'approved_for_uat','http_approved',JSON.stringify(refs)])
      expect(r.rows[0]!.result).toBe('approved_for_uat')
    })
  }
  async function grant(mandate:string,key:keyof typeof D) {
    const event=next()
    await as(sub.owner,tokens.owner,M.owner,async tx=>{
      const r=await tx.query<{result:string}>('SELECT result FROM ayn_office.gis_grant_dataset_scope($1,$2::uuid,$3::uuid,$4,$5::uuid,$6::uuid,$7)',
        [ws,event,next(),mandate,D[key],V[key],'http_grant'])
      const grantRow=r.rows[0]
      if(!grantRow)throw new Error('GIS scope grant returned no result row')
      expect(grantRow.result).toBe('granted')
    })
    return event
  }
  let scopeGrantEvent='',archivedGrantEvent=''

  beforeAll(async()=>{
    const pair=await generateKeyPair('RS256')
    privateKey=pair.privateKey
    const publicJwk=await exportJWK(pair.publicKey)
    localJwks=createLocalJWKSet({keys:[{...publicJwk,kid:'ayn-test-key',alg:'RS256',use:'sig'}]})
    await admin.query(`DO $gis_role$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='ayn_http_worker') THEN
      CREATE ROLE ayn_http_worker LOGIN PASSWORD 'synthetic-http-worker' IN ROLE ayn_staging_iam_agenda; END IF; END $gis_role$;`)
    const now='ayn_office.epoch_seconds()'
    await admin.query(`INSERT INTO ayn_office.workspaces(id,name) VALUES ('${ws}','GIS http'),('${otherWs}','GIS http other')`)
    await admin.query(`INSERT INTO ayn_office.identities(subject,email,created_at) VALUES
      ('${sub.owner}','${sub.owner}@example.invalid',${now}),('${sub.grantee}','${sub.grantee}@example.invalid',${now}),
      ('${sub.outsider}','${sub.outsider}@example.invalid',${now})`)
    await admin.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,event_id,division_id,role,parent_id,starts_at,expires_at) VALUES
      ('${M.owner}','${sub.owner}','${ws}',NULL,NULL,'owner',NULL,${now}-60,${now}+3600),
      ${(['ok','revokeMandate','revokeScope','archived','ungranted'] as const).map(k=>
        `('${M[k]}','${sub.grantee}','${ws}',NULL,NULL,'assistant','${M.owner}',${now}-60,${now}+1800)`).join(',')},
      ('${M.outsider}','${sub.outsider}','${otherWs}',NULL,NULL,'owner',NULL,${now}-60,${now}+3600)`)
    for(const [name,subject] of [['owner',sub.owner],['grantee',sub.grantee],['outsider',sub.outsider]] as const)
      await admin.query(`INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES (encode(sha256(convert_to($1,'UTF8')),'hex'),$2,${now},${now}+1800)`,[tokens[name],subject])
    await admin.query(`INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at,revoked_at) VALUES
      (encode(sha256(convert_to($1,'UTF8')),'hex'),'${sub.grantee}',${now},${now}+1800,${now})`,[tokens.revokedSession])

    // Ingestion goes through the real POST route, after submission and before approval.
    const ingest=async(key:keyof typeof D,payload:unknown)=>{const r=await post('owner',D[key],V[key],payload);const t=await r.clone().text();expect(r.status,t).toBe(201)}
    await registerVersion('ok',true,()=>ingest('ok',square('ok')))
    await registerVersion('revokeMandate',true,()=>ingest('revokeMandate',square('m')))
    await registerVersion('revokeScope',true,()=>ingest('revokeScope',square('s')))
    await registerVersion('archived',true,()=>ingest('archived',square('a')))
    await registerVersion('empty',true)
    await registerVersion('tamper',true,()=>ingest('tamper',square('t')))
    // Canonical payload just under 5 MiB: ingestion accepts it, the larger HTTP envelope must not be served.
    await registerVersion('oversize',true,()=>ingest('oversize',square('o',5*1024*1024-700)))
    await registerVersion('large',true,()=>ingest('large',square('l',4*1024*1024)))
    await grant(M.ok,'large')
    await grant(M.ok,'ok'); await grant(M.revokeMandate,'revokeMandate')
    scopeGrantEvent=await grant(M.revokeScope,'revokeScope')
    archivedGrantEvent=await grant(M.archived,'archived')
    await grant(M.ok,'empty'); await grant(M.ok,'tamper'); await grant(M.ok,'oversize')
    // Tamper after storage: payload no longer matches its persisted checksum.
    await admin.query('ALTER TABLE ayn_office.gis_dataset_geometry_payloads DISABLE TRIGGER USER')
    await admin.query(`UPDATE ayn_office.gis_dataset_geometry_payloads SET payload=jsonb_set(payload,'{features,0,id}','"tampered"')
      WHERE dataset_id='${D.tamper}' AND version_id='${V.tamper}'`)
    await admin.query('ALTER TABLE ayn_office.gis_dataset_geometry_payloads ENABLE TRIGGER USER')
  },120_000)
  afterAll(async()=>{await admin?.close()})

  it('serves the exact verified payload to the authorized mandate through the real Worker path',async()=>{
    const r=await get('grantee',ws,M.ok,D.ok,V.ok)
    expect(r.status).toBe(200)
    expect(r.headers.get('Cache-Control')).toBe('no-store')
    const body=await r.json() as {payload:unknown;integrity:{sha256:string;verified:boolean};provenance:{attribution:string}}
    expect(body.payload).toEqual(square('ok'))
    expect(body.integrity.verified).toBe(true)
    expect(body.integrity.sha256).toBe(await sha256Hex(canonicalJson(square('ok'))))
    expect(body.provenance.attribution).toBe('Synthetic attribution')
  })

  it('keeps geometry reads enabled while denying ingestion without the separate ingest flag',async()=>{
    const readOnly={...env,ENABLE_POSTGRES_STAGING_GIS_GEOMETRY_INGEST:'false'}
    expect((await get('grantee',ws,M.ok,D.ok,V.ok,readOnly)).status).toBe(200)
    const payload=square('ingest-disabled')
    const denied=await call('owner',path(ws,M.owner,D.ok,V.ok),{
      method:'POST',body:JSON.stringify(payload),
      headers:{'Content-Type':'application/json',Origin:origin},
    },readOnly)
    expect(denied.status).toBe(404);await noLeak(denied)

    const {ENABLE_POSTGRES_STAGING_GIS_GEOMETRY_INGEST:_ingest,...withoutIngest}=env;void _ingest
    const deniedByDefault=await call('owner',path(ws,M.owner,D.ok,V.ok),{
      method:'POST',body:JSON.stringify(payload),
      headers:{'Content-Type':'application/json',Origin:origin},
    },withoutIngest)
    expect(deniedByDefault.status).toBe(404);await noLeak(deniedByDefault)
  })

  it('verifies a signed RS256 Access JWT through the configured JWKS and rejects malformed assertions',async()=>{
    const valid=await get('grantee',ws,M.ok,D.ok,V.ok)
    expect(valid.status).toBe(200)
    const invalid=await call('grantee',path(ws,M.ok,D.ok,V.ok),{headers:{'Cf-Access-Jwt-Assertion':'not.a.valid.jwt'}})
    expect(invalid.status).toBe(401);await noLeak(invalid)
  })

  it('denies missing, unknown and revoked sessions without leaking payload',async()=>{
    expect((await get('none',ws,M.ok,D.ok,V.ok)).status).toBe(401)
    const noAccess=await worker.fetch(new Request(origin+path(ws,M.ok,D.ok,V.ok),{headers:{Cookie:`__Host-ayn_session=${tokens.grantee}`}}),env as never)
    expect(noAccess.status).toBe(401);await noLeak(noAccess)
    for(const who of ['unknown','revokedSession'] as const) {
      const r=await call(who==='unknown'?'unknown':who,path(ws,M.ok,D.ok,V.ok),{headers:{'Cf-Access-Jwt-Assertion':'grantee'}})
      expect([401,404]).toContain(r.status);await noLeak(r)
    }
  })

  it('denies workspace, mandate, dataset and version mismatches uniformly',async()=>{
    const cases:[string,Response][]=[
      ['wrong workspace',await get('grantee',otherWs,M.ok,D.ok,V.ok)],
      ['unknown workspace',await get('grantee',`gis-http-missing-${run}`,M.ok,D.ok,V.ok)],
      ['owner mandate presented by grantee',await get('grantee',ws,M.owner,D.ok,V.ok)],
      ['mandate without grant',await get('grantee',ws,M.ungranted,D.ok,V.ok)],
      ["another subject's mandate",await get('outsider',ws,M.ok,D.ok,V.ok)],
      ['outsider own workspace mandate on foreign workspace data',await get('outsider',ws,M.outsider,D.ok,V.ok)],
      ['unknown mandate',await get('grantee',ws,`gis-http-nope-${run}-m`,D.ok,V.ok)],
      ['unknown dataset',await get('grantee',ws,M.ok,id(0x9999),V.ok)],
      ['unknown version',await get('grantee',ws,M.ok,D.ok,id(0x9998))],
      ['dataset/version swapped',await get('grantee',ws,M.ok,V.ok,D.ok)],
      ["other dataset's version",await get('grantee',ws,M.ok,D.ok,V.revokeScope)],
      ['malformed dataset id',await get('grantee',ws,M.ok,'not-a-uuid',V.ok)],
    ]
    for(const [name,r] of cases){expect(r.status,name).toBe(404);expect(await noLeak(r),name).toContain('not_found')}
  })

  it('stops serving immediately after mandate revoke',async()=>{
    expect((await get('grantee',ws,M.revokeMandate,D.revokeMandate,V.revokeMandate)).status).toBe(200)
    const revoked=await call('owner',`/api/v1/access/delegation/${M.owner}/mandates/${M.revokeMandate}`,{
      method:'DELETE',headers:{Origin:origin},
    })
    expect(revoked.status).toBe(204)
    const r=await get('grantee',ws,M.revokeMandate,D.revokeMandate,V.revokeMandate)
    expect(r.status).toBe(404);await noLeak(r)
    // A new grant to the revoked target must fail closed (exact-target chain validation).
    await expect(as(sub.owner,tokens.owner,M.owner,tx=>tx.query(
      'SELECT * FROM ayn_office.gis_grant_dataset_scope($1,$2::uuid,$3::uuid,$4,$5::uuid,$6::uuid,$7)',
      [ws,next(),next(),M.revokeMandate,D.ok,V.ok,'grant_after_revoke']))).rejects.toMatchObject({code:'42501'})
  })

  it('stops serving immediately after scope revoke',async()=>{
    expect((await get('grantee',ws,M.revokeScope,D.revokeScope,V.revokeScope)).status).toBe(200)
    await as(sub.owner,tokens.owner,M.owner,async tx=>{
      const r=await tx.query<{result:string}>('SELECT result FROM ayn_office.gis_revoke_dataset_scope($1,$2::uuid,$3::uuid,$4::uuid,$5)',
        [ws,next(),next(),scopeGrantEvent,'http_revoke'])
      const revokeRow=r.rows[0]
      if(!revokeRow)throw new Error('GIS scope revoke returned no result row')
      expect(revokeRow.result).toBe('revoked')
    })
    const r=await get('grantee',ws,M.revokeScope,D.revokeScope,V.revokeScope)
    expect(r.status).toBe(404);await noLeak(r)
  })

  it('stops serving an archived dataset',async()=>{
    expect(archivedGrantEvent).not.toBe('')
    expect((await get('grantee',ws,M.archived,D.archived,V.archived)).status).toBe(200)
    await as(sub.owner,tokens.owner,M.owner,async tx=>{
      const r=await tx.query<{result:string}>('SELECT result FROM ayn_office.gis_archive_dataset($1,$2::uuid,$3::uuid,$4)',[ws,D.archived,next(),'http_archive'])
      const archiveRow=r.rows[0]
      if(!archiveRow)throw new Error('GIS dataset archive returned no result row')
      expect(archiveRow.result).toBe('archived')
    })
    const r=await get('grantee',ws,M.archived,D.archived,V.archived)
    expect(r.status).toBe(404);await noLeak(r)
  })

  it('reports an approved version without payload as not found',async()=>{
    const r=await get('grantee',ws,M.ok,D.empty,V.empty)
    expect(r.status).toBe(404);await noLeak(r)
  })

  it('fails closed with a generic 503 on checksum mismatch and never returns the payload',async()=>{
    const r=await get('grantee',ws,M.ok,D.tamper,V.tamper)
    expect(r.status).toBe(503)
    expect(JSON.parse(await noLeak(r))).toEqual({error:{code:'unavailable'}})
  })

  it('still serves a large payload that fits inside the 5 MiB response budget',async()=>{
    const r=await get('grantee',ws,M.ok,D.large,V.large)
    expect(r.status).toBe(200)
    const text=await r.text()
    expect(text.length).toBeGreaterThan(4*1024*1024);expect(text.length).toBeLessThan(5*1024*1024)
  })

  it('refuses to return a response larger than 5 MiB',async()=>{
    const r=await get('grantee',ws,M.ok,D.oversize,V.oversize)
    expect(r.status).toBe(503)
    const text=await r.text()
    expect(text.length).toBeLessThan(200);expect(text).not.toContain('FeatureCollection')
  })

  it('keeps ingestion owner-only, same-origin, JSON-only, bounded and idempotent',async()=>{
    const fresh=square('replay')
    expect((await post('grantee',D.ok,V.ok,fresh)).status).toBe(404)
    expect((await post('outsider',D.ok,V.ok,fresh)).status).toBe(404)
    expect((await call('owner',path(ws,M.owner,D.ok,V.ok),{method:'POST',body:JSON.stringify(fresh),
      headers:{'Content-Type':'application/json',Origin:'https://evil.example.invalid'}})).status).toBe(403)
    expect((await call('owner',path(ws,M.owner,D.ok,V.ok),{method:'POST',body:JSON.stringify(fresh),
      headers:{'Content-Type':'text/plain',Origin:origin}})).status).toBe(400)
    expect((await post('owner',D.ok,V.ok,'x'.repeat(5*1024*1024+1))).status).toBe(413)
    expect((await post('owner',D.ok,V.ok,{type:'FeatureCollection',features:[]})).status).toBe(422)
    const conflict=await post('owner',D.ok,V.ok,square('different'))
    expect([409,404]).toContain(conflict.status)
    expect((await get('grantee',ws,M.ok,D.ok,V.ok).then(r=>r.json()) as {payload:unknown}).payload).toEqual(square('ok'))
  })

  it('exposes nothing outside development with the explicit release flag',async()=>{
    expect((await get('grantee',ws,M.ok,D.ok,V.ok,{...env,ENABLE_POSTGRES_STAGING_GIS_GEOMETRY:'false'})).status).toBe(404)
    const {ENABLE_POSTGRES_STAGING_GIS_GEOMETRY:_flag,...withoutFlag}=env;void _flag
    expect((await get('grantee',ws,M.ok,D.ok,V.ok,withoutFlag)).status).toBe(404)
    expect((await get('grantee',ws,M.ok,D.ok,V.ok,{...env,ENABLE_POSTGRES_STAGING_V33:'false'})).status).toBe(404)
    const production=createPostgresStaging(verify as never,b=>openHyperdrivePostgres(b),fetch,undefined,'production')
    for(const mode of ['production','development']) {
      const r=await production.fetch(new Request(origin+path(ws,M.ok,D.ok,V.ok),{headers:{Cookie:`__Host-ayn_session=${tokens.grantee}`,'Cf-Access-Jwt-Assertion':'grantee'}}),
        {...env,APP_MODE:mode} as never)
      expect(r.status).toBe(503);await noLeak(r)
    }
    const post1=await production.fetch(new Request(origin+path(ws,M.owner,D.ok,V.ok),{method:'POST',body:JSON.stringify(square('p')),
      headers:{Cookie:`__Host-ayn_session=${tokens.owner}`,'Cf-Access-Jwt-Assertion':'owner','Content-Type':'application/json',Origin:origin}}),
      {...env,APP_MODE:'production'} as never)
    expect(post1.status).toBe(503)
  })
})
