import console from 'node:console'
import process from 'node:process'
import { createHash } from 'node:crypto'
import { constants, createReadStream } from 'node:fs'
import { lstat, readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const ceiling = 5 * 1024 * 1024
const modules = ['team', 'finance', 'archive']
const sides = ['source', 'target']
const fails = (code) => { throw new Error(code) }
const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const id = (value) => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value)
const key = (value) => typeof value === 'string' && value.length <= 512 &&
  value.split('/').every((part) => /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,127}$/.test(part))
const size = (value) => Number.isInteger(value) && value >= 1 && value <= ceiling

async function loadMetadata(file) {
  const parsed = JSON.parse(await readFile(file, 'utf8'))
  if (!object(parsed) || Object.keys(parsed).length !== modules.length ||
      !modules.every((module) => Array.isArray(parsed[module]))) fails('invalid_metadata_scope')
  const byIdentity = new Map()
  const byKey = new Map()
  for (const module of modules) {
    for (const row of parsed[module]) {
      const archive = module === 'archive'
      if (!object(row) || Object.keys(row).length !== (archive ? 8 : 6) ||
          (archive && (!['document', 'report'].includes(row.kind) || !Number.isSafeInteger(row.version) || row.version < 1)) ||
          !id(row.workspaceId) || !id(row.parentId) || !id(row.recordId) ||
          !key(row.key) || !size(row.size) || typeof row.sha256 !== 'string' ||
          !/^[0-9a-f]{64}$/.test(row.sha256)) fails('invalid_metadata_row')
      const identity = [module, archive ? row.kind : '', row.workspaceId, row.parentId, row.recordId].join(':')
      if (byIdentity.has(identity)) fails('duplicate_identity')
      if (byKey.has(row.key)) fails('duplicate_object_key')
      byIdentity.set(identity, row)
      byKey.set(row.key, row)
    }
  }
  return { byIdentity, byKey }
}

async function readObjects(root) {
  const entries = new Map()
  if (!(await lstat(root)).isDirectory()) fails('invalid_object_root')
  async function walk(directory, prefix) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const objectKey = prefix + entry.name
      if (!key(objectKey)) fails('invalid_object_key')
      const path = join(directory, entry.name)
      if (entry.isDirectory()) {
        await walk(path, objectKey + '/')
      } else if (entry.isFile()) {
        const stat = await lstat(path)
        if (!stat.isFile()) fails('unsupported_object_entry')
        if (!size(stat.size)) {
          entries.set(objectKey, { size: stat.size, sha256: null })
          continue
        }
        let bytes = 0
        const hash = createHash('sha256')
        for await (const chunk of createReadStream(path, { flags: constants.O_RDONLY | constants.O_NOFOLLOW })) {
          bytes += chunk.length
          if (bytes > ceiling) fails('object_changed_during_read')
          hash.update(chunk)
        }
        if (bytes !== stat.size) fails('object_changed_during_read')
        entries.set(objectKey, { size: bytes, sha256: hash.digest('hex') })
      } else {
        fails('unsupported_object_entry')
      }
    }
  }
  await walk(root, '')
  return entries
}

function reconcileSide({ byKey }, entries) {
  const result = { metadata: byKey.size, objects: entries.size, missing: 0, orphan: 0, mismatch: 0 }
  for (const [objectKey, row] of byKey) {
    const actual = entries.get(objectKey)
    if (!actual) result.missing++
    else if (actual.size !== row.size || actual.sha256 !== row.sha256) result.mismatch++
  }
  for (const objectKey of entries.keys()) if (!byKey.has(objectKey)) result.orphan++
  return result
}

export async function checkPrivateAssetParity(sourceMetadata, sourceObjects, targetMetadata, targetObjects) {
  const inventories = {}
  for (const [index, [metadataPath, objectPath]] of [[sourceMetadata, sourceObjects], [targetMetadata, targetObjects]].entries()) {
    inventories[sides[index]] = { metadata: await loadMetadata(metadataPath), objects: await readObjects(objectPath) }
  }
  const source = reconcileSide(inventories.source.metadata, inventories.source.objects)
  const target = reconcileSide(inventories.target.metadata, inventories.target.objects)
  const before = inventories.source.metadata.byIdentity
  const after = inventories.target.metadata.byIdentity
  const metadata = { missingOnTarget: 0, extraOnTarget: 0, mismatch: 0 }
  for (const [identity, row] of before) {
    const dest = after.get(identity)
    if (!dest) metadata.missingOnTarget++
    else if (dest.key !== row.key || dest.size !== row.size || dest.sha256 !== row.sha256 || dest.version !== row.version) metadata.mismatch++
  }
  for (const identity of after.keys()) if (!before.has(identity)) metadata.extraOnTarget++
  const mismatch = [source.missing, source.orphan, source.mismatch, target.missing, target.orphan, target.mismatch,
    ...Object.values(metadata)].some(Boolean)
  return { status: mismatch ? 'mismatch' : before.size === 0 ? 'empty' : 'match', source, target, metadata }
}

const inputErrors = new Set([
  'invalid_metadata_scope', 'invalid_metadata_row', 'duplicate_identity', 'duplicate_object_key',
  'invalid_object_root', 'invalid_object_key', 'unsupported_object_entry', 'object_changed_during_read',
])

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2)
  if (args.length !== 4) {
    console.error('Usage: node check-private-asset-parity.mjs SOURCE_JSON SOURCE_DIR TARGET_JSON TARGET_DIR')
    process.exitCode = 2
  } else {
    try {
      const result = await checkPrivateAssetParity(...args)
      console.log(JSON.stringify(result, null, 2))
      process.exitCode = result.status === 'match' ? 0 : 1
    } catch (error) {
      // Paths, IDs and object names are not emitted, including on invalid input.
      console.error(JSON.stringify({ status: 'invalid_input', reason: inputErrors.has(error.message) ? error.message : 'unreadable_inventory' }))
      process.exitCode = 2
    }
  }
}
