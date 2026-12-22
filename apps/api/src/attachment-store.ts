import type { AttachmentBucket, WorkerBindings } from './env'
import { PASSIVE_TEXT_MAX_BYTES } from './attachment-gateway/passive-policy'

const maxBytes = 5 * 1024 * 1024
const bucket = 'ayn-office-private'
const storageLimit = (key:string) => /^gate-(?:quarantine|sealed)\//.test(key) ? PASSIVE_TEXT_MAX_BYTES : maxBytes

type StorageOperation = 'upload'|'download'|'cleanup'|'configuration'
type StorageTransportIssue = 'TIMEOUT'|'REDIRECT'|'TLS'|'DNS'|'INVOCATION'|'NETWORK'

function transportIssue(error:unknown):StorageTransportIssue {
  if (!(error instanceof Error)) return 'NETWORK'
  if (error.name==='TimeoutError' || error.name==='AbortError' || /timed? out/i.test(error.message)) return 'TIMEOUT'
  if (/illegal invocation|incorrect this/i.test(error.message)) return 'INVOCATION'
  if (/redirect/i.test(error.message)) return 'REDIRECT'
  if (/certificate|\bTLS\b|\bSSL\b/i.test(error.message)) return 'TLS'
  if (/\bDNS\b|ENOTFOUND|resolve host/i.test(error.message)) return 'DNS'
  return 'NETWORK'
}

export class SupabaseAttachmentError extends Error {
  constructor(readonly operation:StorageOperation,readonly status?:number,readonly transport?:StorageTransportIssue) {
    super(operation==='configuration' ? 'Invalid Supabase attachment configuration' : 'Supabase attachment '+operation+' failed')
    this.name = 'SupabaseAttachmentError'
  }
}

function objectPath(key:string) {
  if (!/^(?:(?:finance|archive|gate-quarantine|gate-sealed)\/)?[a-f0-9-]{36}$/i.test(key)) throw new Error('Invalid attachment key')
  return key.split('/').map(encodeURIComponent).join('/')
}

function supabaseAttachments(projectRef:string,secret:string,request:typeof fetch,legacy:boolean):AttachmentBucket {
  if (!/^[a-z0-9]{20}$/.test(projectRef) || !secret.trim()) throw new SupabaseAttachmentError('configuration')
  const base = 'https://' + projectRef + '.supabase.co/storage/v1/object/'
  async function send(path:string,method:string,body?:BodyInit,extra?:HeadersInit) {
    const headers = new Headers(extra)
    headers.set('apikey',secret)
    if (legacy) headers.set('Authorization','Bearer '+secret)
    try {
      return await request(base+path,{method,headers,body,redirect:'manual',signal:AbortSignal.timeout(10000)})
    } catch (error) {
      const operation = method==='POST' ? 'upload' : method==='DELETE' ? 'cleanup' : 'download'
      throw new SupabaseAttachmentError(operation,undefined,transportIssue(error))
    }
  }

  return {
    async put(key,bytes) {
      if (!bytes.byteLength || bytes.byteLength>storageLimit(key)) throw new Error('Invalid attachment size')
      const response = await send(bucket+'/'+objectPath(key),'POST',bytes,
        {'Content-Type':'application/octet-stream','x-upsert':'false'})
      if (!response.ok) throw new SupabaseAttachmentError('upload',response.status)
    },

    async get(key) {
      const response = await send('authenticated/'+bucket+'/'+objectPath(key),'GET')
      if (response.status===404) return null
      // The authenticated object endpoint can wrap NoSuchKey in HTTP 400.
      if (response.status===400) {
        const error:unknown = await response.json().catch(()=>null)
        if (error && typeof error==='object' && 'code' in error && error.code==='NoSuchKey' &&
            'statusCode' in error && String(error.statusCode)==='404') return null
      }
      if (!response.ok || !response.body) throw new SupabaseAttachmentError('download',response.status)
      const reader = response.body.getReader()
      const chunks:Uint8Array[] = []
      let size = 0
      try {
        for (;;) {
          const {done,value} = await reader.read()
          if (done) break
          size += value.byteLength
          if (size>storageLimit(key)) {
            await reader.cancel()
            throw new Error('Invalid attachment size')
          }
          chunks.push(value)
        }
      } finally { reader.releaseLock() }
      const bytes = new Uint8Array(size)
      let offset = 0
      for (const chunk of chunks) { bytes.set(chunk,offset);offset+=chunk.byteLength }
      return {size,arrayBuffer:async()=>bytes.buffer}
    },

    async delete(key) {
      objectPath(key)
      const response = await send(bucket,'DELETE',JSON.stringify({prefixes:[key]}),{'Content-Type':'application/json'})
      if (!response.ok) throw new SupabaseAttachmentError('cleanup',response.status)
    },
  }
}

export function attachmentStore(env:WorkerBindings,request:typeof fetch=(input,init)=>globalThis.fetch(input,init)):AttachmentBucket|undefined {
  if (env.APP_MODE!=='development') return undefined
  if (!env.ATTACHMENT_PROVIDER || env.ATTACHMENT_PROVIDER==='r2') return env.TASK_ATTACHMENTS
  if (env.ATTACHMENT_PROVIDER!=='supabase') throw new Error('Invalid attachment provider')
  if (env.SUPABASE_STORAGE_SECRET_KEY !== undefined) {
    if (!/^sb_secret_[A-Za-z0-9_-]+$/.test(env.SUPABASE_STORAGE_SECRET_KEY)) throw new SupabaseAttachmentError('configuration')
    return supabaseAttachments(env.SUPABASE_PROJECT_REF??'',env.SUPABASE_STORAGE_SECRET_KEY,request,false)
  }
  return supabaseAttachments(env.SUPABASE_PROJECT_REF??'',env.SUPABASE_STORAGE_SERVICE_ROLE_KEY??'',request,true)
}
