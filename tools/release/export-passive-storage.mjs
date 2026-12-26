// Off-site export of passive archive objects (Rp0 substitute for Storage backups, which the Free plan lacks).
// Read-only against Storage; writes only new files under a local directory and never overwrites ('wx').
// Reports counts only: no keys, names, digests or credentials are printed.
import process from 'node:process'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { supabaseReader } from './reconcile-passive-storage.mjs'

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')
const KEY = /^gate-(?:quarantine|sealed)\/[a-f0-9-]{36}$/

/**
 * rows: [{state, bytes, sha256, quarantineKey, sealedKey}] exported from passive_archive_files.
 * storage: { read(key): Promise<Uint8Array|null> }; io: { mkdir, writeFile } (injectable for tests).
 * Exports the quarantine copy of sealed/quarantined rows and the sealed copy of sealed rows.
 */
export async function exportObjects(rows, storage, dir, io = { mkdir, writeFile }) {
  const files = []
  const problems = {}
  const bump = (code) => { problems[code] = (problems[code] ?? 0) + 1 }
  for (const sub of ['gate-quarantine', 'gate-sealed']) await io.mkdir(join(dir, sub), { recursive: true })
  for (const row of rows) {
    const wanted = row.state === 'sealed' ? [row.quarantineKey, row.sealedKey] : row.state === 'quarantined' ? [row.quarantineKey] : []
    for (const key of wanted) {
      if (!KEY.test(key)) { bump('invalid_key'); continue }
      const bytes = await storage.read(key)
      if (!bytes) { bump('missing'); continue }
      if (bytes.byteLength !== row.bytes || sha(bytes) !== row.sha256) { bump('integrity_mismatch'); continue }
      try { await io.writeFile(join(dir, key), bytes, { flag: 'wx' }) } catch { bump('write_refused'); continue }
      files.push({ path: key, bytes: bytes.byteLength, sha256: sha(bytes) })
    }
  }
  const manifest = { exportedAt: new Date().toISOString(), files }
  try { await io.writeFile(join(dir, 'export-manifest.json'), JSON.stringify(manifest, null, 2), { flag: 'wx' }) } catch { bump('manifest_refused') }
  return { exported: files.length, problems, ok: Object.keys(problems).length === 0 }
}

/** Re-reads an export directory and compares each file with its recorded digest. */
export async function verifyExport(dir, read = readFile) {
  const manifest = JSON.parse(await read(join(dir, 'export-manifest.json'), 'utf8'))
  const bad = { missing: 0, altered: 0 }
  for (const file of manifest.files) {
    if (!KEY.test(file.path)) { bad.altered += 1; continue }
    let bytes
    try { bytes = await read(join(dir, file.path)) } catch { bad.missing += 1; continue }
    if (bytes.byteLength !== file.bytes || sha(bytes) !== file.sha256) bad.altered += 1
  }
  return { files: manifest.files.length, ...bad, ok: bad.missing === 0 && bad.altered === 0 }
}

if (process.argv[1] && import.meta.url === (await import('node:url')).pathToFileURL(process.argv[1]).href) {
  const [mode, a, b] = process.argv.slice(2)
  if (mode === 'verify' && a) {
    const report = await verifyExport(a)
    globalThis.console.log(JSON.stringify(report, null, 2))
    process.exit(report.ok ? 0 : 1)
  } else if (mode === 'export' && a && b) {
    const rows = JSON.parse(await readFile(a, 'utf8'))
    const reader = supabaseReader(process.env.SUPABASE_PROJECT_REF ?? '', process.env.SUPABASE_STORAGE_SECRET_KEY ?? '')
    const report = await exportObjects(rows, reader, b)
    globalThis.console.log(JSON.stringify(report, null, 2))
    process.exit(report.ok ? 0 : 1)
  } else {
    globalThis.console.error('usage: node export-passive-storage.mjs export manifest.json out-dir | verify out-dir  (SUPABASE_PROJECT_REF, SUPABASE_STORAGE_SECRET_KEY in env for export)')
    process.exit(2)
  }
}
