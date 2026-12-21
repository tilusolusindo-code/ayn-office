import {describe,expect,it} from 'vitest'
import {attachmentStore} from '../../apps/api/src/attachment-store'
import type {WorkerBindings} from '../../apps/api/src/env'

/**
 * Opt-in live probe of the dedicated private Storage project. Skipped unless
 * AYN_LIVE_STORAGE=1. Uses synthetic bytes only, unique keys, and removes them.
 * Never point it at the staging project: it refuses that ref.
 *   AYN_LIVE_STORAGE=1 SUPABASE_PROJECT_REF=<20-char ref> \
 *   SUPABASE_STORAGE_SECRET_KEY=sb_secret_... [SUPABASE_PUBLISHABLE_KEY=sb_publishable_...] \
 *   pnpm exec vitest run tests/unit/supabase-storage-live.test.ts
 */
const stagingRef='nscbitmsewmixfcojaka'
const live=process.env.AYN_LIVE_STORAGE==='1'
const ref=process.env.SUPABASE_PROJECT_REF??''
const secret=process.env.SUPABASE_STORAGE_SECRET_KEY
const publishable=process.env.SUPABASE_PUBLISHABLE_KEY
const bytes=(text:string)=>new TextEncoder().encode(text).buffer as ArrayBuffer

describe.skipIf(!live)('dedicated private Supabase Storage (live, synthetic)',()=>{
  const bindings={APP_MODE:'development',ATTACHMENT_PROVIDER:'supabase',SUPABASE_PROJECT_REF:ref,SUPABASE_STORAGE_SECRET_KEY:secret} as WorkerBindings
  const id=()=>crypto.randomUUID()

  it('refuses staging and missing configuration',()=>{
    expect(ref).not.toBe(stagingRef)
    expect(ref).toMatch(/^[a-z0-9]{20}$/)
    expect(secret).toMatch(/^sb_secret_/)
  })

  it('stores, reads back, and deletes quarantine and sealed objects',async()=>{
    const store=attachmentStore(bindings)!
    const keys=['gate-quarantine/'+id(),'gate-sealed/'+id()]
    try {
      for (const key of keys) {
        const body='synthetic '+key
        await store.put(key,bytes(body))
        const got=await store.get(key)
        expect(new TextDecoder().decode(await got!.arrayBuffer())).toBe(body)
        await expect(store.put(key,bytes('overwrite'))).rejects.toThrow() // x-upsert:false
      }
    } finally {
      for (const key of keys) await store.delete(key).catch(()=>undefined)
    }
    for (const key of keys) expect(await store.get(key)).toBeNull()
  },30_000)

  it('does not expose objects through the public URL or to the publishable key',async()=>{
    const store=attachmentStore(bindings)!
    const key='gate-sealed/'+id()
    const base='https://'+ref+'.supabase.co/storage/v1/object/'
    await store.put(key,bytes('synthetic private'))
    try {
      const pub=await fetch(base+'public/ayn-office-private/'+key,{redirect:'manual'})
      expect(pub.status).not.toBe(200)
      if (publishable) {
        const anon=await fetch(base+'authenticated/ayn-office-private/'+key,{headers:{apikey:publishable,Authorization:'Bearer '+publishable},redirect:'manual'})
        expect(anon.status).not.toBe(200)
      }
    } finally { await store.delete(key).catch(()=>undefined) }
  },30_000)
})
