import { readFile, readdir } from 'node:fs/promises'
import { fileURLToPath, URL } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'
import { expect, it, vi } from 'vitest'
import type { QueryClient, TransactionClient } from '../../apps/api/src/access/postgres-delegation'
import { runPostgresPushSimulation } from '../../apps/api/src/push/postgres-service'

it('does not send with a stale claim and retries once with a real PostgreSQL runner lease', async()=>{
  const db=new PGlite({ extensions: { pgcrypto } })
  try {
    const migrationRoot=new URL('../../database/postgres/',import.meta.url)
    const files=(await readdir(fileURLToPath(migrationRoot))).filter(name=>/^\d{4}_.+\.sql$/.test(name)&&!name.startsWith('0002_')).sort()
    for (const file of files) await db.exec(await readFile(new URL(file,migrationRoot),'utf8'))
    const now=Math.floor(Date.now()/1000)
    await db.exec(`SET search_path=ayn_office,pg_catalog;
      INSERT INTO workspaces(id,name) VALUES ('w','Synthetic workspace');
      INSERT INTO identities(subject,email,created_at) VALUES ('owner','owner@example.invalid',${now});
      INSERT INTO mandates(id,subject,workspace_id,role,starts_at,expires_at)
        VALUES ('mandate','owner','w','owner',${now-120},${now+3600});
      INSERT INTO sessions(id_hash,subject,started_at,expires_at) VALUES (repeat('a',64),'owner',${now-1200},${now+3600});
      INSERT INTO push_demo_devices(id,subject,session_id_hash,enabled_at)
        VALUES ('device','owner',repeat('a',64),${now-1200});
      INSERT INTO push_demo_preferences(subject,access,tasks,approvals,agenda,offset_minutes)
        VALUES ('owner',0,0,0,1,0);
      INSERT INTO agenda_entries(workspace_id,id,owner_subject,visibility,title,location,notes,starts_at,ends_at,status,
        version,created_at,updated_at,updated_by) VALUES ('w','meeting','owner','office','Synthetic agenda','','',
        ${now*1000+540000},${now*1000+600000},'scheduled',1,${now},${now},'owner');
      SET ROLE ayn_staging_push_runner;`)
    const queue='ayn_office.push_demo_deliveries'
    // Model a paused/stalled runner. If the claim has just been leased, the
    // same row and lease token remain eligible, but the deadline has elapsed.
    let staleRemaining:number|undefined=-1
    const runner:QueryClient&TransactionClient={
      async query<Row>(sql:string,params?:(string|number|null)[]) {
        const result=await db.query<Row>(sql,params)
        if (staleRemaining!==undefined&&sql.startsWith('WITH due AS')&&result.rows.length) {
          await db.query(`UPDATE ${queue} SET available_at=ayn_office.epoch_seconds()+$1 WHERE state='leased'`,[staleRemaining])
        }
        return result
      },
      transaction:op=>db.transaction(tx=>op(tx)),
    }
    const fixture=vi.fn(async ()=>202)
    const network=vi.fn<typeof fetch>()
    const env={APP_MODE:'development',ENABLE_DEMO:'true',ENABLE_PUSH_SIMULATION:'true'}
    async function state() {
      return (await db.query<{tag:string}>(`SELECT tag,state,attempts,receiver,lease_id FROM ${queue}`)).rows
    }
    async function makeDue() {
      await db.query(`UPDATE ${queue} SET available_at=ayn_office.epoch_seconds()`)
    }
    await runPostgresPushSimulation(runner,env,fixture,network)
    expect(fixture).not.toHaveBeenCalled()
    const tag=(await state())[0]?.tag
    expect(tag).toMatch(/^[a-f0-9]{32}$/)
    const pending={tag,state:'pending',attempts:0,receiver:null,lease_id:null}
    expect(await state()).toEqual([pending])

    // Two seconds would not leave enough room for the provider request.
    staleRemaining=2
    await makeDue()
    await runPostgresPushSimulation(runner,env,fixture,network)
    expect(fixture).not.toHaveBeenCalled()
    expect(await state()).toEqual([pending])

    staleRemaining=undefined
    await makeDue()
    await runPostgresPushSimulation(runner,env,fixture,network)
    await runPostgresPushSimulation(runner,env,fixture,network)
    expect(fixture).toHaveBeenCalledExactlyOnceWith('device',{id:tag})
    expect(await state()).toEqual([{tag,state:'accepted',attempts:1,receiver:'fixture',lease_id:null}])
    expect(network).not.toHaveBeenCalled()
  } finally {await db.close()}
},20_000)
