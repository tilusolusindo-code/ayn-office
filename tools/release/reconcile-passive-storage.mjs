// Read-only reconciliation of the passive archive manifest against private Storage.
// It only lists and reads; it never writes or deletes. The report carries counts and row
import process from 'node:process'
// numbers, never object keys, file names, digests or credentials.
import { createHash } from 'node:crypto'

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')
const KEY = /^gate-(?:quarantine|sealed)\/[a-f0-9-]{36}$/

/**
 * rows: [{state, bytes, sha256, quarantineKey, sealedKey}] exported from passive_archive_files.
 * storage: { list(): Promise<{key,size}[]>, read(key): Promise<Uint8Array|null> }
 */
export async function reconcile(rows, storage) {
  const findings = []
  const add = (row, code) => findings.push({ row, code })
  const listed = new Map((await storage.list()).map((o) => [o.key, o.size]))
  const referenced = new Set()
  const check = async (index, key, row, kind) => {
    if (!KEY.test(key)) return add(index, `${kind}_invalid_key`)
    referenced.add(key)
    const bytes = await storage.read(key)
    if (!bytes) return add(index, `${kind}_missing`)
    if (bytes.byteLength !== row.bytes) return add(index, `${kind}_size_mismatch`)
    if (sha(bytes) !== row.sha256) return add(index, `${kind}_digest_mismatch`)
  }
  for (const [index, row] of rows.entries()) {
    // Keys are referenced even when not required, so a held blocked copy is not called an orphan.
    for (const key of [row.quarantineKey, row.sealedKey]) if (KEY.test(key)) referenced.add(key)
    if (row.state === 'quarantined' || row.state === 'sealed') await check(index, row.quarantineKey, row, 'quarantine')
    if (row.state === 'sealed') await check(index, row.sealedKey, row, 'sealed')
  }
  // Superseded sealed copies kept by the reseal policy also show up here by design.
  const orphans = [...listed.keys()].filter((key) => !referenced.has(key)).length
  const counts = {}
  for (const f of findings) counts[f.code] = (counts[f.code] ?? 0) + 1
  return { rows: rows.length, objects: listed.size, orphans, findings, counts, ok: findings.length === 0 }
}

export function supabaseReader(projectRef, secret, request = globalThis.fetch) {
  if (!/^[a-z0-9]{20}$/.test(projectRef) || !/^sb_secret_[A-Za-z0-9_-]+$/.test(secret)) throw new Error('Invalid configuration')
  const base = `https://${projectRef}.supabase.co/storage/v1/object/`
  const headers = { apikey: secret }
  return {
    async list() {
      const out = []
      for (const prefix of ['gate-quarantine', 'gate-sealed']) {
        for (let offset = 0; ; offset += 100) {
          const r = await request(`${base}list/ayn-office-private`, {
            method: 'POST', redirect: 'manual', signal: globalThis.AbortSignal.timeout(10000),
            headers: { ...headers, 'Content-Type': 'application/json' },
            body: JSON.stringify({ prefix, limit: 100, offset }),
          })
          if (!r.ok) throw new Error(`Storage list failed: HTTP ${r.status}`)
          const page = await r.json()
          for (const o of page) if (o.id !== null) out.push({ key: `${prefix}/${o.name}`, size: o.metadata?.size ?? 0 })
          if (page.length < 100) break
        }
      }
      return out
    },
    async read(key) {
      const r = await request(`${base}authenticated/ayn-office-private/${key}`, { headers, redirect: 'manual', signal: globalThis.AbortSignal.timeout(10000) })
      if (r.status === 404) return null
      if (r.status === 400) {
        // The authenticated endpoint can wrap a missing object in 400; anything else is a configuration error.
        const text = await r.text().catch(() => '')
        if (/not[_ ]?found|NoSuchKey/i.test(text)) return null
        throw new Error('Storage read failed: HTTP 400')
      }
      if (!r.ok) throw new Error(`Storage read failed: HTTP ${r.status}`)
      return new Uint8Array(await r.arrayBuffer())
    },
  }
}

if (process.argv[1] && import.meta.url === (await import('node:url')).pathToFileURL(process.argv[1]).href) {
  const { readFileSync } = await import('node:fs')
  const file = process.argv[2]
  if (!file) { globalThis.console.error('usage: node reconcile-passive-storage.mjs manifest.json  (SUPABASE_PROJECT_REF, SUPABASE_STORAGE_SECRET_KEY in env)'); process.exit(2) }
  const rows = JSON.parse(readFileSync(file, 'utf8'))
  const report = await reconcile(rows, supabaseReader(process.env.SUPABASE_PROJECT_REF ?? '', process.env.SUPABASE_STORAGE_SECRET_KEY ?? ''))
  globalThis.console.log(JSON.stringify({ ...report, findings: report.findings }, null, 2))
  process.exit(report.ok ? 0 : 1)
}
