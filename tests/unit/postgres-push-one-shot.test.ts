import { Buffer } from 'node:buffer'
import { readdir, readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'
import { expect, it, vi } from 'vitest'
import type { QueryClient, TransactionClient } from '../../apps/api/src/access/postgres-delegation'
import { POSTGRES_STAGING_ORIGIN } from '../../apps/api/src/postgres-staging-origin'
import { runPostgresPushSimulation } from '../../apps/api/src/push/postgres-service'

const b64 = (bytes: ArrayBuffer) => Buffer.from(bytes).toString('base64url')
const utc = (ms: number) => new Date(ms).toISOString().replace(/\.\d+Z$/, 'Z')
const envBase = { APP_MODE: 'development', ENABLE_DEMO: 'true', ENABLE_PUSH_SIMULATION: 'true', ENABLE_WEB_PUSH_TRANSPORT: 'true' }
const queue = 'ayn_office.push_demo_deliveries'
const endpoint = 'https://fcm.googleapis.com/fcm/send/fixture-active'

it('rehearses one-shot PostgreSQL Push delivery without Cron; transport, opt-in, quiet hours, revoke and retry are scoped', async () => {
  const db = new PGlite({ extensions: { pgcrypto } })
  try {
    const migrationRoot = new URL('../../database/postgres/', import.meta.url)
    for (const name of (await readdir(migrationRoot)).filter(name => /^\d{4}_.+\.sql$/.test(name) && !name.startsWith('0002_')).sort()) {
      await db.exec(await readFile(new URL(name, migrationRoot), 'utf8'))
    }
    const seconds = Math.floor(Date.now() / 1000)
    const minute = Math.floor(seconds / 60) % 1440
    const beforeQuiet = (minute + 1430) % 1440
    const afterQuiet = (minute + 10) % 1440
    const now = seconds * 1000
    const server = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
    const browser = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])
    const env = {
      ...envBase,
      AYN_PUSH_UAT_ORIGIN: POSTGRES_STAGING_ORIGIN,
      AYN_PUSH_UAT_START_AT: utc(now - 60_000),
      AYN_PUSH_UAT_END_AT: utc(now + 900_000),
      WEB_PUSH_VAPID_SUBJECT: 'mailto:fixture@example.invalid',
      WEB_PUSH_VAPID_PUBLIC_KEY: b64(await crypto.subtle.exportKey('raw', server.publicKey)),
      WEB_PUSH_VAPID_PRIVATE_KEY: (await crypto.subtle.exportKey('jwk', server.privateKey)).d,
    }
    const p256dh = b64(await crypto.subtle.exportKey('raw', browser.publicKey))
    const auth = b64(crypto.getRandomValues(new Uint8Array(16)).buffer)

    await db.exec('SET search_path=ayn_office,pg_catalog')
    for (const [name, hash] of [['active', 'a'], ['quiet', 'b'], ['revoked', 'c']] as const) {
      await db.query('INSERT INTO workspaces(id,name) VALUES ($1,$2)', [name, 'Synthetic ' + name])
      await db.query('INSERT INTO identities(subject,email,created_at) VALUES ($1,$2,$3)', [name, name + '@example.invalid', seconds])
      await db.query(`INSERT INTO mandates(id,subject,workspace_id,role,starts_at,expires_at)
        VALUES ($1,$2,$2,'owner',$3,$4)`, [name + '-mandate', name, seconds - 1800, seconds + 3600])
      await db.query(`INSERT INTO sessions(id_hash,subject,started_at,expires_at,revoked_at) VALUES ($1,$2,$3,$4,$5)`,
        [hash.repeat(64), name, seconds - 1800, seconds + 3600, name === 'revoked' ? seconds - 1 : null])
      await db.query(`INSERT INTO push_demo_devices(id,subject,session_id_hash,enabled_at) VALUES ($1,$2,$3,$4)`,
        ['fixture-' + name, name, hash.repeat(64), seconds - 1800])
      await db.query(`INSERT INTO push_demo_preferences(subject,access,tasks,approvals,agenda,offset_minutes,quiet_start,quiet_end)
        VALUES ($1,0,0,0,1,0,$2,$3)`, [name, name === 'quiet' ? beforeQuiet : null, name === 'quiet' ? afterQuiet : null])
      await db.query(`INSERT INTO agenda_entries(workspace_id,id,owner_subject,visibility,title,location,notes,starts_at,ends_at,status,
         version,created_at,updated_at,updated_by) VALUES ($1,'meeting',$1,'office','Never send this fixture title','','',$2,$3,
         'scheduled',1,$4,$4,$1)`, [name, now + 540_000, now + 600_000, seconds])
    }
    await db.query(`INSERT INTO push_demo_devices(id,subject,session_id_hash,enabled_at)
      VALUES ('fixture-late','active',$1,$2)`, ['a'.repeat(64), seconds - 1800])
    for (const [name, optedInAt] of [['active', seconds - 600], ['late', seconds - 10], ['quiet', seconds - 600], ['revoked', seconds - 600]] as const) {
      await db.query(`INSERT INTO push_browser_subscriptions(device_id,endpoint,p256dh,auth_key,opted_in_at) VALUES ($1,$2,$3,$4,$5)`,
        ['fixture-' + name, 'https://fcm.googleapis.com/fcm/send/fixture-' + name, p256dh, auth, optedInAt])
    }
    await db.exec('SET ROLE ayn_staging_push_runner')

    const dbRunner: QueryClient & TransactionClient = {
      query: (sql, args) => db.query(sql, args),
      transaction: op => db.transaction(tx => op(tx)),
    }
    const fixture = vi.fn(async () => 202)
    const mockNetwork = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(new Response(null, { status: 201 }))

    await runPostgresPushSimulation(dbRunner, { ...env, AYN_PUSH_UAT_END_AT: utc(now - 1000) }, fixture, mockNetwork)
    expect((await db.query(`SELECT device_id FROM ${queue}`)).rows).toEqual([])
    expect(mockNetwork).not.toHaveBeenCalled()
    await runPostgresPushSimulation(dbRunner, { ...env, WEB_PUSH_VAPID_PRIVATE_KEY: undefined }, fixture, mockNetwork)
    expect((await db.query(`SELECT device_id FROM ${queue}`)).rows).toEqual([])
    expect(mockNetwork).not.toHaveBeenCalled()
    expect(fixture).not.toHaveBeenCalled()
    const tick = () => runPostgresPushSimulation(dbRunner, env, fixture, mockNetwork)
    await tick()
    const status = () => db.query<{ device_id: string; state: string; attempts: number; receiver: string | null; tag: string }>(
      `SELECT device_id,state,attempts,receiver,tag FROM ${queue} ORDER BY device_id`)
    const first = (await status()).rows
    expect(first).toMatchObject([
      { device_id: 'fixture-active', state: 'pending', attempts: 1, receiver: null },
      { device_id: 'fixture-late', state: 'cancelled', attempts: 1, receiver: null },
      { device_id: 'fixture-quiet', state: 'pending', attempts: 0, receiver: null },
    ])
    expect(first[0]?.tag).toMatch(/^[a-f0-9]{32}$/)
    await tick()
    expect(mockNetwork).toHaveBeenCalledOnce()
    await db.query(`UPDATE ${queue} SET available_at=ayn_office.epoch_seconds() WHERE device_id='fixture-active'`)
    await runPostgresPushSimulation(dbRunner, { ...env, ENABLE_WEB_PUSH_TRANSPORT: 'false' }, fixture, mockNetwork)
    expect((await status()).rows).toEqual(first)
    expect(mockNetwork).toHaveBeenCalledOnce()
    await tick()
    await tick()
    expect(mockNetwork.mock.calls.map(([url]) => url)).toEqual([endpoint, endpoint])
    for (const [, options] of mockNetwork.mock.calls) {
      expect(options).toMatchObject({ credentials: 'omit', redirect: 'error' })
      expect(new Headers(options?.headers).get('topic')).toBe(first[0]?.tag)
    }
    expect(fixture).not.toHaveBeenCalled()
    expect((await status()).rows[0]).toMatchObject({ state: 'accepted', attempts: 2, receiver: 'push_service', tag: first[0]?.tag })
    expect((await db.query("SELECT id FROM ayn_office.push_demo_devices WHERE id='fixture-revoked'")).rows).toEqual([])
  } finally { await db.close() }
}, 25_000)
