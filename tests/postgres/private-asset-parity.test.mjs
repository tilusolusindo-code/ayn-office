import { Buffer } from 'node:buffer'
import process from 'node:process'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, mkdir, rm, symlink, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath, URL } from 'node:url'
import { test } from 'node:test'
import { checkPrivateAssetParity } from '../../database/postgres/check-private-asset-parity.mjs'

const cli = fileURLToPath(new URL('../../database/postgres/check-private-asset-parity.mjs', import.meta.url))
const bytes = 'synthetic-42'
function row(key, recordId) {
  return { key, recordId, workspaceId: 'synthetic_workspace', parentId: 'synthetic_parent',
    size: Buffer.byteLength(bytes), sha256: createHash('sha256').update(bytes).digest('hex') }
}

async function fixture(t, options = {}) {
  const root = await mkdtemp(join(tmpdir(), 'ayn-asset-parity-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const original = { team: [row('fixture_a', 'fixture_a')], finance: [row('finance/fixture_b', 'fixture_b')],
    archive: [{ ...row('archive/fixture_c', 'fixture_c'), kind: 'document', version: 2 }] }
  const snapshot = options.empty ? { team: [], finance: [], archive: [] } : original
  const args = []
  for (const side of ['source', 'target']) {
    const dir = join(root, side)
    const metadata = dir + '.json'
    await mkdir(join(dir, 'finance'), { recursive: true })
    await mkdir(join(dir, 'archive'), { recursive: true })
    if (!options.empty) {
      await writeFile(join(dir, 'fixture_a'), bytes)
      await writeFile(join(dir, 'finance', 'fixture_b'), bytes)
      await writeFile(join(dir, 'archive', 'fixture_c'), bytes)
    }
    await writeFile(metadata, JSON.stringify(snapshot))
    args.push(metadata, dir)
  }
  return { args, snapshot, run: () => checkPrivateAssetParity(...args) }
}

test('matches populated snapshots with independent byte verification', async (t) => {
  const { run } = await fixture(t)
  assert.deepEqual(await run(), { status: 'match',
    source: { metadata: 3, objects: 3, missing: 0, orphan: 0, mismatch: 0 },
    target: { metadata: 3, objects: 3, missing: 0, orphan: 0, mismatch: 0 },
    metadata: { missingOnTarget: 0, extraOnTarget: 0, mismatch: 0 } })
})

test('same-size bytes changed on target still fail', async (t) => {
  const { args, run } = await fixture(t)
  await writeFile(join(args[3], 'fixture_a'), 'synthetic-41')
  assert.equal((await run()).target.mismatch, 1)
})

test('wrong byte count on source is reported', async (t) => {
  const { args, run } = await fixture(t)
  await writeFile(join(args[1], 'fixture_a'), 'x')
  assert.equal((await run()).source.mismatch, 1)
})

test('missing and orphan objects are separate counters', async (t) => {
  const { args, run } = await fixture(t)
  await unlink(join(args[3], 'fixture_a'))
  await writeFile(join(args[3], 'orphan_fixture'), bytes)
  const result = await run()
  assert.equal(result.status, 'mismatch')
  assert.equal(result.target.missing, 1)
  assert.equal(result.target.orphan, 1)
})

test('same key and bytes under a different workspace are not parity', async (t) => {
  const { args, snapshot, run } = await fixture(t)
  snapshot.team[0].workspaceId = 'different_fixture_workspace'
  await writeFile(args[2], JSON.stringify(snapshot))
  assert.deepEqual((await run()).metadata, { missingOnTarget: 1, extraOnTarget: 1, mismatch: 0 })
})

test('metadata mismatch for the same identity is distinguished', async (t) => {
  const { args, snapshot, run } = await fixture(t)
  snapshot.finance[0].key = 'finance/moved'
  await writeFile(args[2], JSON.stringify(snapshot))
  assert.deepEqual((await run()).metadata, { missingOnTarget: 0, extraOnTarget: 0, mismatch: 1 })
})

test('duplicate metadata identity is invalid', async (t) => {
  const { args, snapshot, run } = await fixture(t)
  snapshot.team.push(snapshot.team[0])
  await writeFile(args[2], JSON.stringify(snapshot))
  await assert.rejects(run(), { message: 'duplicate_identity' })
})

test('duplicate object key across modules is invalid', async (t) => {
  const { args, snapshot, run } = await fixture(t)
  snapshot.finance[0].key = snapshot.team[0].key
  await writeFile(args[2], JSON.stringify(snapshot))
  await assert.rejects(run(), { message: 'duplicate_object_key' })
})

test('missing modules and symbolic links are rejected', async (t) => {
  const { args, snapshot, run } = await fixture(t)
  await writeFile(args[2], JSON.stringify({ team: [] }))
  await assert.rejects(run(), { message: 'invalid_metadata_scope' })
  await writeFile(args[2], JSON.stringify(snapshot))
  await symlink(args[2], join(args[3], 'synthetic_symlink'))
  await assert.rejects(run(), { message: 'unsupported_object_entry' })
})

test('CLI returns nonzero for an empty snapshot, no keys or paths emitted', async (t) => {
  const { args } = await fixture(t, { empty: true })
  const result = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' })
  assert.equal(result.status, 1)
  assert.equal(JSON.parse(result.stdout).status, 'empty')
  assert.ok(!result.stdout.includes(args[1]))
})

test('CLI emits a generic error instead of revealing an unreadable path', () => {
  const result = spawnSync(process.execPath, [cli, ...Array(4).fill('/nonexistent/private-fixture')], { encoding: 'utf8' })
  assert.equal(result.status, 2)
  assert.equal(JSON.parse(result.stderr).reason, 'unreadable_inventory')
  assert.ok(!result.stderr.includes('private-fixture'))
})

test('archive version reassignment fails even with unchanged key and bytes', async (t) => {
  const { args, snapshot, run } = await fixture(t)
  snapshot.archive[0].version = 1
  await writeFile(args[2], JSON.stringify(snapshot))
  const result = await run()
  assert.equal(result.status, 'mismatch')
  assert.equal(result.metadata.mismatch, 1)
})
