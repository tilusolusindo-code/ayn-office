import { Buffer } from 'node:buffer'
import { readdir, readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'
import { expect, it, vi } from 'vitest'
import type { QueryClient, TransactionClient } from '../../apps/api/src/access/postgres-delegation'
import { POSTGRES_STAGING_ORIGIN } from '../../apps/api/src/postgres-staging-origin'
import { scopePostgres } from '../../apps/api/src/postgres/request-scope'
import { postgresPushRepository } from '../../apps/api/src/push/postgres-repository'
import { runPostgresPushSimulation } from '../../apps/api/src/push/postgres-service'

const b64 = (bytes:ArrayBuffer) => Buffer.from(bytes).toString('base64url')
const utc = (ms:number) => new Date(ms).toISOString().replace(/\.\d+Z$/, 'Z')
const endpoint = (id:string) => 'https://fcm.googleapis.com/fcm/send/fixture-' + id
const queue = 'ayn_office.push_demo_deliveries'

it('settles only the expected browser subscription if it rotates during a PostgreSQL one-shot send', async()=>{
  const db=new PGlite({ extensions: { pgcrypto } })
  try {
    const migrations=new URL('../../database/postgres/',import.meta.url)
    for (const name of (await readdir(migrations)).filter(name=>/^\d{4}_.+\.sql$/.test(name)&&!name.startsWith('0002_')).sort()) {
      await db.exec(await readFile(new URL(name,migrations),'utf8'))
    }
    const start=Math.floor(Date.now()/1000)
    const utcStart=start*1000
    const bind:QueryClient&TransactionClient={query:(sql,args)=>db.query(sql,args),transaction:op=>db.transaction(op)}
    const key=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify'])
    const client=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits'])
    const p256dh=b64(await crypto.subtle.exportKey('raw',client.publicKey))
    const auth=b64(crypto.getRandomValues(new Uint8Array(16)).buffer)
    const token='a'.repeat(64)
    const env={
      APP_MODE:'development',ENABLE_DEMO:'true',ENABLE_PUSH_SIMULATION:'true',ENABLE_WEB_PUSH_TRANSPORT:'true',
      AYN_PUSH_UAT_ORIGIN:POSTGRES_STAGING_ORIGIN,AYN_PUSH_UAT_START_AT:utc(utcStart-60_000),AYN_PUSH_UAT_END_AT:utc(utcStart+900_000),
      WEB_PUSH_VAPID_SUBJECT:'mailto:fixture@example.invalid',WEB_PUSH_VAPID_PUBLIC_KEY:b64(await crypto.subtle.exportKey('raw',key.publicKey)),
      WEB_PUSH_VAPID_PRIVATE_KEY:(await crypto.subtle.exportKey('jwk',key.privateKey)).d,
    }
    await db.exec(`SET search_path=ayn_office,pg_catalog;
      INSERT INTO workspaces(id,name) VALUES('office','Synthetic');
      INSERT INTO identities(subject,email,created_at) VALUES('owner','owner@example.invalid',${start});
      INSERT INTO mandates(id,subject,workspace_id,role,starts_at,expires_at)
        VALUES('mandate','owner','office','owner',${start-1000},${start+3600});
      INSERT INTO sessions(id_hash,subject,started_at,expires_at)
        VALUES(encode(sha256(convert_to('${token}','UTF8')),'hex'),'owner',${start-1000},${start+3600});
      INSERT INTO push_demo_devices(id,subject,session_id_hash,enabled_at)
        SELECT 'device','owner',id_hash,${start-1000} FROM sessions;
      INSERT INTO push_demo_preferences(subject,access,tasks,approvals,agenda,offset_minutes)
        VALUES('owner',0,0,0,1,0);`)
    const setClock=(s:number)=>db.exec(`CREATE OR REPLACE FUNCTION ayn_office.epoch_seconds() RETURNS BIGINT
      LANGUAGE sql STABLE SET search_path=pg_catalog AS $$ SELECT ${s}::bigint $$;`)
    async function agenda(id:string,startsAt:number) {
      await db.query(`INSERT INTO ayn_office.agenda_entries(workspace_id,id,owner_subject,visibility,title,location,notes,
        starts_at,ends_at,status,version,created_at,updated_at,updated_by)
        VALUES('office',$1,'owner','office','Synthetic','','',$2,$3,'scheduled',1,$4,$4,'owner')`,
      [id,startsAt*1000,(startsAt+60)*1000,start])
    }
    async function subscribe(id:string) {
      await db.exec('SET ROLE ayn_staging_iam_agenda')
      try {
        const repo=postgresPushRepository(scopePostgres(bind,'owner',token))
        expect(await repo.browserSubscribe({deviceId:'device',endpoint:endpoint(id),expirationTime:null,keys:{p256dh,auth}})).toBe(true)
      } finally { await db.exec('RESET ROLE') }
    }
    await setClock(start-120)
    await subscribe('old')
    await setClock(start)
    await agenda('before-rotation',start+870)
    const fixture=vi.fn(async()=>202)
    const mockNetwork=vi.fn<typeof fetch>()
      .mockImplementationOnce(async()=>{
        await db.exec('RESET ROLE')
        try { await subscribe('new') } finally { await db.exec('SET ROLE ayn_staging_push_runner') }
        return new Response(null,{status:410})
      })
      .mockImplementationOnce(async()=>{
        await db.exec('RESET ROLE')
        try { await subscribe('third') } finally { await db.exec('SET ROLE ayn_staging_push_runner') }
        return new Response(null,{status:201})
      })
      .mockResolvedValueOnce(new Response(null,{status:410}))
    async function tick() {
      await db.exec('SET ROLE ayn_staging_push_runner')
      try { await runPostgresPushSimulation(bind,env,fixture,mockNetwork) }
      finally { await db.exec('RESET ROLE') }
    }
    const assertCurrent=async (id:string)=>expect((await db.query('SELECT endpoint FROM ayn_office.push_browser_subscriptions')).rows)
      .toEqual([{endpoint:endpoint(id)}])
    const assertCancelled=async (count:number)=>expect((await db.query(`SELECT state,receiver FROM ${queue} ORDER BY event_id`)).rows)
      .toEqual(Array.from({length:count},()=>({state:'cancelled',receiver:null})))

    await tick()
    await assertCurrent('new')
    await assertCancelled(1)
    await setClock(start+61)
    await agenda('after-rotation',start+960)
    await tick()
    await assertCurrent('third')
    await assertCancelled(2)
    await setClock(start+122)
    await agenda('unchanged-target',start+1020)
    await tick()
    expect(mockNetwork.mock.calls.map(([url])=>url)).toEqual(['old','new','third'].map(endpoint))
    expect(fixture).not.toHaveBeenCalled()
    expect((await db.query('SELECT id FROM ayn_office.push_demo_devices')).rows).toEqual([])
  } finally { await db.close() }
}, 25_000)
