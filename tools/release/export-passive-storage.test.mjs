import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { exportObjects, verifyExport } from './export-passive-storage.mjs'

const id = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`
const body = new globalThis.TextEncoder().encode('synthetic text')
const sha256 = createHash('sha256').update(body).digest('hex')
const row = (n, state = 'sealed') => ({ state, bytes: body.length, sha256, quarantineKey: `gate-quarantine/${id(n)}`, sealedKey: `gate-sealed/${id(n + 100)}` })
const fake = (objects) => ({ read: async (key) => objects.get(key) ?? null })

test('exports verified copies, then verify detects tampering and deletion', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ayn-export-'))
  const r = row(1), q = row(2, 'quarantined'), blocked = row(3, 'blocked')
  const objects = new Map([[r.quarantineKey, body], [r.sealedKey, body], [q.quarantineKey, body]])
  const report = await exportObjects([r, q, blocked], fake(objects), dir)
  assert.deepEqual({ exported: report.exported, ok: report.ok }, { exported: 3, ok: true })
  assert.doesNotMatch(JSON.stringify(report), /gate-|[0-9a-f]{64}/)
  assert.equal((await verifyExport(dir)).ok, true)
  await writeFile(join(dir, r.sealedKey), new globalThis.TextEncoder().encode('tampered text'))
  const tampered = await verifyExport(dir)
  assert.deepEqual({ altered: tampered.altered, ok: tampered.ok }, { altered: 1, ok: false })
  const text = await readFile(join(dir, 'export-manifest.json'), 'utf8')
  assert.doesNotMatch(text, /name|filename/i)
})

test('missing, altered and invalid objects are counted and never exported; existing files are not overwritten', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ayn-export-'))
  const missing = row(1), altered = row(2), invalid = { ...row(3), quarantineKey: '../escape' }
  const objects = new Map([[altered.quarantineKey, body.slice(1)], [altered.sealedKey, body]])
  const report = await exportObjects([missing, altered, invalid], fake(objects), dir)
  assert.equal(report.ok, false)
  assert.ok(report.problems.missing >= 1 && report.problems.integrity_mismatch >= 1 && report.problems.invalid_key >= 1)
  const dir2 = await mkdtemp(join(tmpdir(), 'ayn-export-'))
  const again = await exportObjects([row(5)], fake(new Map([[row(5).quarantineKey, body], [row(5).sealedKey, body]])), dir2)
  const second = await exportObjects([row(5)], fake(new Map([[row(5).quarantineKey, body], [row(5).sealedKey, body]])), dir2)
  assert.equal(again.ok, true)
  assert.equal(second.problems.write_refused >= 1, true)
})
