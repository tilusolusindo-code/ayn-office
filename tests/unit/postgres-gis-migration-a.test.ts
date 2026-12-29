import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { expect,it } from 'vitest'
import { hashToken } from '../../apps/api/src/access/repository'
import { scopePostgres } from '../../apps/api/src/postgres/request-scope'

const sqlFile=(path:string)=>readFile(new URL('../../'+path,import.meta.url),'utf8')

function splitSqlStatements(sql:string) {
  const statements:string[]=[]
  let start=0
  let i=0
  let single=false
  let lineComment=false
  let blockComment=false
  let dollarTag:string|null=null
  while(i<sql.length) {
    const ch=sql[i], next=sql[i+1]
    if(lineComment) { if(ch==='\n') lineComment=false; i++; continue }
    if(blockComment) { if(ch==='*'&&next==='/') { blockComment=false; i+=2; continue } i++; continue }
    if(dollarTag) { if(sql.startsWith(dollarTag,i)) { i+=dollarTag.length; dollarTag=null; continue } i++; continue }
    if(single) { if(ch==="'"&&next==="'") { i+=2; continue } if(ch==="'") single=false; i++; continue }
    if(ch==='-'&&next==='-') { lineComment=true; i+=2; continue }
    if(ch==='/'&&next==='*') { blockComment=true; i+=2; continue }
    if(ch==="'") { single=true; i++; continue }
    if(ch==='$') {
      const match=sql.slice(i).match(/^\$\$|^\$[A-Za-z_][A-Za-z_0-9]*\$/)
      if(match) { dollarTag=match[0]; i+=dollarTag.length; continue }
    }
    if(ch===';') { const statement=sql.slice(start,i+1).trim(); if(statement) statements.push(statement); start=i+1 }
    i++
  }
  const tail=sql.slice(start).trim()
  if(tail) statements.push(tail)
  return statements
}


it('splits SQL statements without breaking quoted strings or dollar-quoted functions',()=>{
  const sql="SELECT 'a;b'; DO $$ BEGIN PERFORM ';'; END $$; -- ; comment\nSELECT 2;"
  expect(splitSqlStatements(sql)).toEqual([
    "SELECT 'a;b';",
    "DO $$ BEGIN PERFORM ';'; END $$;",
    "-- ; comment\nSELECT 2;"
  ])
})

it('executes GIS registry and scope proposals through the staging role with replay-safe lifecycle',async()=>{
  const pg=new PGlite()
  const now=Math.floor(Date.now()/1000)
  const expiry=now+3600
  const cookie='a'.repeat(64) // Match opaqueToken(): 32 random bytes encoded as 64 lowercase hex characters
  const tokenHash=await hashToken(cookie)
  const dataset='10000000-0000-4000-8000-000000000001'
  const version='20000000-0000-4000-8000-000000000001'
  const submitRequest='30000000-0000-4000-8000-000000000001'
  const decideRequest='30000000-0000-4000-8000-000000000002'
  const grantEvent='40000000-0000-4000-8000-000000000001'
  const grantRequest='50000000-0000-4000-8000-000000000001'
  const revokeEvent='40000000-0000-4000-8000-000000000002'
  const revokeRequest='50000000-0000-4000-8000-000000000002'
  try{
    for(const migration of [
      'database/postgres/0001_iam_foundation.sql',
      'database/postgres/0003_iam_lifecycle.sql',
      'database/postgres/0004_pora_events.sql',
      'database/postgres/0005_agenda.sql',
      'database/postgres/0009_staging_iam_agenda_role.sql',
      'database/postgres/0011_staging_delegation_role.sql',
      'database/postgres/0022_staging_request_scope.sql',
    ]) {
      try {
        await pg.exec(await sqlFile(migration))
      } catch (error) {
        throw new Error(`Failed applying fixture migration ${migration}: ${error instanceof Error ? error.message : String(error)}`,{cause:error})
      }
    }

    for(const proposal of [
      'database/postgres/proposals/gis_migration_a_registry_v2.sql',
      'database/postgres/proposals/gis_migration_a_registry_commands_v1.sql',
      'database/postgres/proposals/gis_migration_a_registry_scope_commands_v1.sql',
    ]) {
      const sql=await sqlFile(proposal)
      try {
        // PGlite accepts complete multi-statement scripts; keep PostgreSQL's own
        // parser in control instead of splitting PL/pgSQL bodies in test code.
        await pg.exec(sql)
      } catch(error) {
        const detail=error instanceof Error
          ? {name:error.name,message:error.message,stack:error.stack,...Object.fromEntries(Object.entries(error))}
          : error
        throw new Error(`Failed applying GIS proposal ${proposal}: ${JSON.stringify(detail)}`,{cause:error})
      }
    }

    await pg.exec(
      "INSERT INTO ayn_office.workspaces(id,name) VALUES ('w','GIS synthetic workspace'),('w-cross','GIS cross-workspace fixture');"+
      "INSERT INTO ayn_office.identities(subject,email,created_at) VALUES ('owner','owner@example.invalid',"+now+"),('assistant','assistant@example.invalid',"+now+"),('assistant-active','assistant-active@example.invalid',"+now+"),('cross-target','cross-target@example.invalid',"+now+");"+
      "INSERT INTO ayn_office.mandates(id,subject,workspace_id,event_id,division_id,role,parent_id,starts_at,expires_at) VALUES "+
      "('owner-mandate','owner','w',NULL,NULL,'owner',NULL,"+(now-10)+","+expiry+"),"+
      "('cross-owner-mandate','owner','w-cross',NULL,NULL,'owner',NULL,"+(now-10)+","+expiry+"),"+
      "('assistant-mandate','assistant','w',NULL,NULL,'assistant','owner-mandate',"+(now-10)+","+(expiry-100)+"),"+
      "('assistant-active-mandate','assistant-active','w',NULL,NULL,'assistant','owner-mandate',"+(now-10)+","+(expiry-100)+"),"+
      "('cross-workspace-mandate','cross-target','w-cross',NULL,NULL,'assistant','cross-owner-mandate',"+(now-10)+","+(expiry-100)+");"+
      "INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES ('"+tokenHash+"','owner',"+(now-10)+","+expiry+");"+
      "SET ROLE ayn_staging_iam_agenda;"
    )

    const db=scopePostgres(pg,'owner',cookie,'owner-mandate')
    const call=<Row>(sql:string,params:unknown[])=>db.query<Row>(sql,params as (string|number|null)[]).catch(error=>{
      const code=error && typeof error==='object' && 'code' in error ? error.code : undefined
      throw Object.assign(
        new Error(`GIS test query failed: ${sql} | params=${JSON.stringify(params)} | cause=${error instanceof Error?error.message:String(error)}`,{cause:error}),
        code ? {code} : {},
      )
    })

    const actorProbe=await call<{verified_subject:string|null;mandate_id:string|null;role:string|null;session_subject:string|null;selected_mandate:string|null;token_matches:boolean}>(
      "SELECT ayn_office.verified_staging_subject() AS verified_subject, a.id AS mandate_id, a.role, current_setting('ayn.subject',true) AS session_subject, current_setting('ayn.mandate',true) AS selected_mandate, EXISTS (SELECT 1 FROM ayn_office.sessions s WHERE s.id_hash=encode(sha256(convert_to(current_setting('ayn.session_token',true),'UTF8')),'hex')) AS token_matches FROM (SELECT 1) seed LEFT JOIN ayn_office.staging_actor(true) a ON true",[])
    expect(actorProbe.rows, 'staging session/mandate fixture must resolve to one active owner').toEqual([
      {verified_subject:'owner',mandate_id:'owner-mandate',role:'owner',session_subject:'owner',selected_mandate:'owner-mandate',token_matches:true}
    ])

    const created=await call<{result:string;dataset_id:string}>(
      'SELECT * FROM ayn_office.gis_create_dataset($1,$2,$3,$4,$5,$6)',
      ['w',dataset,'administrative_boundary','BIG','Batas administrasi sintetis','https://example.invalid/boundaries'])
    expect(created.rows).toEqual([{result:'created',dataset_id:dataset}])
    const createdReplay=await call<{result:string;dataset_id:string}>(
      'SELECT * FROM ayn_office.gis_create_dataset($1,$2,$3,$4,$5,$6)',
      ['w',dataset,'administrative_boundary','BIG','Batas administrasi sintetis','https://example.invalid/boundaries'])
    expect(createdReplay.rows).toEqual([{result:'replayed',dataset_id:dataset}])
    await expect(call(
      'SELECT * FROM ayn_office.gis_create_dataset($1,$2,$3,$4,$5,$6)',
      ['w',dataset,'administrative_boundary','BIG','Payload berbeda','https://example.invalid/boundaries']))
      .rejects.toMatchObject({code:'23505'})

    const submitted=await call<{result:string;decision_id:string}>(
      'SELECT * FROM ayn_office.gis_submit_dataset_version($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)',
      ['w',dataset,version,submitRequest,'fixture-release','2026-12-01','2026-01-01',null,'EPSG:4326','GeoJSON',6,
        'a'.repeat(64),'b'.repeat(64),'fixture:license','fixture:attribution','fixture:topology','fixture:feature-codes',null,null,'submitted'])
    expect(submitted.rows).toHaveLength(1)
    expect(submitted.rows[0]?.result).toBe('submitted')
    await expect(call(
      'SELECT * FROM ayn_office.gis_submit_dataset_version($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)',
      ['w',dataset,version,submitRequest,'different-release','2026-12-01','2026-01-01',null,'EPSG:4326','GeoJSON',6,
        'a'.repeat(64),'b'.repeat(64),'fixture:license','fixture:attribution','fixture:topology','fixture:feature-codes',null,null,'submitted']))
      .rejects.toMatchObject({code:'23505'})

    const evidence=JSON.stringify(['license','attribution','checksum','crs','topology','feature_codes'])
    const approved=await call<{result:string;decision_id:string}>(
      'SELECT * FROM ayn_office.gis_decide_dataset_version($1,$2,$3,$4,$5,$6,$7::jsonb)',
      ['w',dataset,version,decideRequest,'approved_for_uat','fixture approval',evidence])
    expect(approved.rows).toHaveLength(1)
    expect(approved.rows[0]?.result).toBe('approved_for_uat')
    await expect(call(
      'SELECT * FROM ayn_office.gis_decide_dataset_version($1,$2,$3,$4,$5,$6,$7::jsonb)',
      ['w',dataset,version,decideRequest,'approved_for_uat','different reason',evidence]))
      .rejects.toMatchObject({code:'23505'})

    const grantParams=['w',grantEvent,grantRequest,'assistant-mandate',dataset,version,'fixture grant']
    const grant=await call<{result:string;event_id:string}>(
      'SELECT * FROM ayn_office.gis_grant_dataset_scope($1,$2,$3,$4,$5,$6,$7)',grantParams)
    expect(grant.rows).toEqual([{result:'granted',event_id:grantEvent}])

    // A target mandate from another workspace cannot receive this workspace's dataset scope.
    await expect(call(
      'SELECT * FROM ayn_office.gis_grant_dataset_scope($1,$2,$3,$4,$5,$6,$7)',
      ['w','40000000-0000-4000-8000-000000000005','50000000-0000-4000-8000-000000000005',
        'cross-workspace-mandate',dataset,version,'cross-workspace grant']))
      .rejects.toMatchObject({code:'42501'})
    const grantReplay=await call<{result:string;event_id:string}>(
      'SELECT * FROM ayn_office.gis_grant_dataset_scope($1,$2,$3,$4,$5,$6,$7)',grantParams)
    expect(grantReplay.rows).toEqual([{result:'replayed',event_id:grantEvent}])
    await expect(call(
      'SELECT * FROM ayn_office.gis_grant_dataset_scope($1,$2,$3,$4,$5,$6,$7)',
      ['w',grantEvent,grantRequest,'assistant-mandate',dataset,version,'different reason']))
      .rejects.toMatchObject({code:'23505'})

    const revoked=await call<{result:string;event_id:string}>(
      'SELECT * FROM ayn_office.gis_revoke_dataset_scope($1,$2,$3,$4,$5)',
      ['w',revokeEvent,revokeRequest,grantEvent,'fixture revoke'])
    expect(revoked.rows).toEqual([{result:'revoked',event_id:revokeEvent}])
    const revokeReplay=await call<{result:string;event_id:string}>(
      'SELECT * FROM ayn_office.gis_revoke_dataset_scope($1,$2,$3,$4,$5)',
      ['w',revokeEvent,revokeRequest,grantEvent,'fixture revoke'])
    expect(revokeReplay.rows).toEqual([{result:'replayed',event_id:revokeEvent}])
    await expect(call(
      'SELECT * FROM ayn_office.gis_revoke_dataset_scope($1,$2,$3,$4,$5)',
      ['w',revokeEvent,revokeRequest,grantEvent,'different reason']))
      .rejects.toMatchObject({code:'23505'})

    // A distinct request/event cannot revoke the same grant twice.
    await expect(call(
      'SELECT * FROM ayn_office.gis_revoke_dataset_scope($1,$2,$3,$4,$5)',
      ['w','40000000-0000-4000-8000-000000000006','50000000-0000-4000-8000-000000000006',grantEvent,'second revoke']))
      .rejects.toMatchObject({code:'55000'})

    // Replays remain idempotent after the target mandate is revoked; a new grant must fail closed.
    await pg.exec("RESET ROLE; UPDATE ayn_office.mandates SET revoked_at=ayn_office.epoch_seconds() WHERE id='assistant-mandate'; SET ROLE ayn_staging_iam_agenda;")
    const grantReplayAfterTargetRevocation=await call<{result:string;event_id:string}>(
      'SELECT * FROM ayn_office.gis_grant_dataset_scope($1,$2,$3,$4,$5,$6,$7)',grantParams)
    expect(grantReplayAfterTargetRevocation.rows).toEqual([{result:'replayed',event_id:grantEvent}])
    const revokeReplayAfterTargetRevocation=await call<{result:string;event_id:string}>(
      'SELECT * FROM ayn_office.gis_revoke_dataset_scope($1,$2,$3,$4,$5)',
      ['w',revokeEvent,revokeRequest,grantEvent,'fixture revoke'])
    expect(revokeReplayAfterTargetRevocation.rows).toEqual([{result:'replayed',event_id:revokeEvent}])
    // A *new* grant to the revoked target is rejected by exact-target chain validation
    // (gis_require_registry_actor_pair under the dedicated target-lookup role). PGlite does
    // not install that definer role, so the rejection is proven on real PostgreSQL instead:
    // tests/postgres/gis-registry-v3-exact-target-lookup-prototype.sql and the 42501 case in
    // tests/unit/gis-worker-http.integration.test.ts (PostgreSQL 17.12 CI).

    const history=await call<{action:string}>(
      'SELECT action FROM ayn_office.gis_mandate_dataset_scope_events WHERE workspace_id=$1 ORDER BY occurred_at,event_id',
      ['w'])
    expect(history.rows.map(row=>row.action).sort()).toEqual(['granted','revoked'])
    await expect(call('INSERT INTO ayn_office.gis_mandate_dataset_scope_events(workspace_id,event_id,request_id,action,target_mandate_id,dataset_id,version_id,scope_kind,feature_codes,actor_mandate_id,actor_subject,reason_code) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)',
      ['w','60000000-0000-4000-8000-000000000001','60000000-0000-4000-8000-000000000002','granted','assistant-mandate',dataset,version,'all_features',[], 'owner-mandate','owner','direct write']))
      .rejects.toMatchObject({code:'42501'})

    // The application role is read-only on every registry table. Lifecycle
    // writes must go through the SECURITY DEFINER command API; direct UPDATE
    // or DELETE must remain unavailable even for otherwise valid rows.
    for (const statement of [
      "UPDATE ayn_office.gis_datasets SET title=title WHERE workspace_id='w'",
      "DELETE FROM ayn_office.gis_datasets WHERE workspace_id='w'",
      "UPDATE ayn_office.gis_dataset_versions SET source_release=source_release WHERE workspace_id='w'",
      "DELETE FROM ayn_office.gis_dataset_versions WHERE workspace_id='w'",
      "UPDATE ayn_office.gis_dataset_decisions SET reason_code=reason_code WHERE workspace_id='w'",
      "DELETE FROM ayn_office.gis_dataset_decisions WHERE workspace_id='w'",
      "UPDATE ayn_office.gis_mandate_dataset_scope_events SET reason_code=reason_code WHERE workspace_id='w'",
      "DELETE FROM ayn_office.gis_mandate_dataset_scope_events WHERE workspace_id='w'",
    ]) {
      await expect(call(statement,[])).rejects.toMatchObject({code:'42501'})
    }

    const archiveRequest='30000000-0000-4000-8000-000000000003'
    const archived=await call<{result:string;decision_id:string}>(
      'SELECT * FROM ayn_office.gis_archive_dataset($1,$2,$3,$4)',
      ['w',dataset,archiveRequest,'fixture archive'])
    expect(archived.rows[0]?.result).toBe('archived')
    const archiveReplay=await call<{result:string;decision_id:string}>(
      'SELECT * FROM ayn_office.gis_archive_dataset($1,$2,$3,$4)',
      ['w',dataset,archiveRequest,'fixture archive'])
    expect(archiveReplay.rows).toEqual([{result:'replayed',decision_id:archived.rows[0]?.decision_id}])
    await expect(call(
      'SELECT * FROM ayn_office.gis_archive_dataset($1,$2,$3,$4)',
      ['w',dataset,archiveRequest,'different reason']))
      .rejects.toMatchObject({code:'23505'})

    // Archived datasets are terminal: no new version, review decision, or scope grant.
    await expect(call(
      'SELECT * FROM ayn_office.gis_submit_dataset_version($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)',
      ['w',dataset,'20000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000004',
        'post-archive-release','2026-12-01','2026-01-01',null,'EPSG:4326','GeoJSON',1,
        'c'.repeat(64),'d'.repeat(64),'fixture:license','fixture:attribution','fixture:topology','fixture:feature-codes',null,null,'post archive']))
      .rejects.toMatchObject({code:'55000'})
    await expect(call(
      'SELECT * FROM ayn_office.gis_decide_dataset_version($1,$2,$3,$4,$5,$6,$7::jsonb)',
      ['w',dataset,version,'30000000-0000-4000-8000-000000000005','returned','post archive decision','[]']))
      .rejects.toMatchObject({code:'55000'})
    await expect(call(
      'SELECT * FROM ayn_office.gis_grant_dataset_scope($1,$2,$3,$4,$5,$6,$7)',
      ['w','40000000-0000-4000-8000-000000000004','50000000-0000-4000-8000-000000000004',
        'assistant-active-mandate',dataset,version,'post archive grant']))
      // This target mandate remains active, so 55000 isolates the archived-state guard.
      .rejects.toMatchObject({code:'55000'})

    // A replay must not bypass revocation of the calling actor itself.
    await pg.exec("RESET ROLE; UPDATE ayn_office.mandates SET revoked_at=ayn_office.epoch_seconds() WHERE id='owner-mandate'; SET ROLE ayn_staging_iam_agenda;")
    await expect(call(
      'SELECT * FROM ayn_office.gis_grant_dataset_scope($1,$2,$3,$4,$5,$6,$7)',grantParams))
      .rejects.toMatchObject({code:'42501'})
    await expect(call(
      'SELECT * FROM ayn_office.gis_revoke_dataset_scope($1,$2,$3,$4,$5)',
      ['w',revokeEvent,revokeRequest,grantEvent,'fixture revoke']))
      .rejects.toMatchObject({code:'42501'})

    await expect(call(
      'SELECT * FROM ayn_office.gis_create_dataset($1,$2,$3,$4,$5,$6)',
      ['w',dataset,'administrative_boundary','BIG','Batas administrasi sintetis','https://example.invalid/boundaries']))
      .rejects.toMatchObject({code:'42501'})
    await expect(call(
      'SELECT * FROM ayn_office.gis_submit_dataset_version($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)',
      ['w',dataset,version,submitRequest,'fixture-release','2026-12-01','2026-01-01',null,'EPSG:4326','GeoJSON',6,
        'a'.repeat(64),'b'.repeat(64),'fixture:license','fixture:attribution','fixture:topology','fixture:feature-codes',null,null,'submitted']))
      .rejects.toMatchObject({code:'42501'})
    await expect(call(
      'SELECT * FROM ayn_office.gis_decide_dataset_version($1,$2,$3,$4,$5,$6,$7::jsonb)',
      ['w',dataset,version,decideRequest,'approved_for_uat','fixture approval',evidence]))
      .rejects.toMatchObject({code:'42501'})
    await expect(call(
      'SELECT * FROM ayn_office.gis_archive_dataset($1,$2,$3,$4)',
      ['w',dataset,archiveRequest,'fixture archive']))
      .rejects.toMatchObject({code:'42501'})

  }finally{
    await pg.close()
  }
},30000)
