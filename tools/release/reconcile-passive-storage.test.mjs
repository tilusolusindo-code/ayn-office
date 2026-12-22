import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { reconcile, supabaseReader } from './reconcile-passive-storage.mjs'

const id = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`
const body = new globalThis.TextEncoder().encode('synthetic text')
const sha256 = createHash('sha256').update(body).digest('hex')
const row = (n, state = 'sealed') => ({ state, bytes: body.length, sha256, quarantineKey: `gate-quarantine/${id(n)}`, sealedKey: `gate-sealed/${id(n + 100)}` })
const fake = (objects) => ({
  list: async () => [...objects].map(([key, v]) => ({ key, size: v.length })),
  read: async (key) => objects.get(key) ?? null,
})

test('healthy manifest reconciles and counts superseded objects as orphans', async () => {
  const r = row(1)
  const objects = new Map([[r.quarantineKey, body], [r.sealedKey, body], [`gate-sealed/${id(999)}`, body]])
  const report = await reconcile([r], fake(objects))
  assert.equal(report.ok, true)
  assert.equal(report.orphans, 1)
})

test('missing, resized and altered copies are each reported by row without keys', async () => {
  const rows = [row(1), row(2), row(3), row(4, 'blocked')]
  const objects = new Map([
    [rows[0].quarantineKey, body], // sealed copy missing
    [rows[1].quarantineKey, body], [rows[1].sealedKey, body.slice(1)], // size
    [rows[2].quarantineKey, body], [rows[2].sealedKey, Uint8Array.from(body, (b, i) => (i ? b : 65))], // digest
  ])
  const report = await reconcile(rows, fake(objects))
  assert.deepEqual(report.counts, { sealed_missing: 1, sealed_size_mismatch: 1, sealed_digest_mismatch: 1 })
  assert.equal(report.ok, false)
  assert.doesNotMatch(JSON.stringify(report), /gate-|[0-9a-f]{64}/)
})

test('a damaged quarantine copy and an invalid key fail closed', async () => {
  const bad = { ...row(5, 'quarantined'), sealedKey: 'x' }
  const bad2 = { ...row(6), quarantineKey: '../escape' }
  const report = await reconcile([bad, bad2], fake(new Map()))
  assert.equal(report.counts.quarantine_missing, 1)
  assert.equal(report.counts.quarantine_invalid_key, 1)
})

test('the reader only lists and reads, and refuses malformed configuration', async () => {
  const calls = []
  const reader = supabaseReader('a'.repeat(20), 'sb_secret_x', async (url, init) => {
    calls.push([init?.method ?? 'GET', String(url).includes('/list/')])
    return String(url).includes('/list/') ? globalThis.Response.json([{ name: id(1), id: 'x', metadata: { size: 3 } }]) : new globalThis.Response(null, { status: 404 })
  })
  assert.equal((await reader.list()).length, 2)
  assert.equal(await reader.read(`gate-sealed/${id(1)}`), null)
  assert.ok(calls.every(([m]) => m === 'POST' ? true : m === 'GET'))
  assert.throws(() => supabaseReader('short', 'sb_secret_x'))
  assert.throws(() => supabaseReader('a'.repeat(20), 'eyJ-legacy'))
})
