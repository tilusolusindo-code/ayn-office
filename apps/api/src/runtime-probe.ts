import { attachmentStore, SupabaseAttachmentError } from './attachment-store'
import { openHyperdrivePostgres, openSupabasePostgres } from './postgres/client'
import type { WorkerBindings } from './env'

const sentinel = "synthetic input: 'quotes' and $1"

async function probePostgres(db:ReturnType<typeof openSupabasePostgres>,expectedRole?:string) {
  try {
    const result = await db.transaction(async tx => {
      const first = (await tx.query<{
        message:string; encrypted:boolean; private_schema:boolean; pid:number; role:string; app_name:string
      }>(`
        SELECT $1::text AS message, pg_backend_pid() AS pid, current_user AS role,
          current_setting('application_name') AS app_name,
          EXISTS (SELECT 1 FROM pg_stat_ssl WHERE pid=pg_backend_pid() AND ssl) AS encrypted,
          has_schema_privilege(current_user,'ayn_office','USAGE') AS private_schema
      `,[sentinel])).rows[0]
      await tx.query('SAVEPOINT ayn_runtime_probe')
      await tx.query("SELECT set_config('application_name','ayn_probe_rollback',true)")
      await tx.query('ROLLBACK TO SAVEPOINT ayn_runtime_probe')
      const second = (await tx.query<{pid:number; isolation:string; app_name:string}>(
        "SELECT pg_backend_pid() AS pid, current_setting('transaction_isolation') AS isolation, current_setting('application_name') AS app_name",
      )).rows[0]
      return {first,second}
    })
    if (result.first?.message!==sentinel || !result.first.encrypted || result.first.private_schema ||
        (expectedRole && result.first.role!==expectedRole) || result.first.pid!==result.second?.pid ||
        result.second.isolation!=='read committed' || result.first.app_name!==result.second.app_name) {
      return {postgres:'assertion-failed',status:500}
    }
  } catch (error) {
    const code = error && typeof error==='object' && 'code' in error ? String(error.code) : 'UNKNOWN'
    const network = error instanceof Error && /connection refused|network connection lost|socket.*connect/i.test(error.message)
    return {postgres:'failed',code:network ? 'NETWORK_CONNECTION_FAILED' : /^[A-Z0-9_]{1,40}$/.test(code) ? code : 'UNKNOWN',status:502}
  } finally {
    await db.close()
  }

  return {postgres:'verified',status:200}
}

async function probeStorage(env:RuntimeProbeBindings,request?:typeof fetch) {
  const storage = attachmentStore({
    APP_MODE:'development',
    ATTACHMENT_PROVIDER:'supabase',
    SUPABASE_PROJECT_REF:env.SUPABASE_PROJECT_REF,
    SUPABASE_STORAGE_SECRET_KEY:env.SUPABASE_STORAGE_SECRET_KEY,
    SUPABASE_STORAGE_SERVICE_ROLE_KEY:env.SUPABASE_STORAGE_SERVICE_ROLE_KEY,
  },request)
  if (!storage) return {storage:'unavailable',status:500}
  const bytes = new TextEncoder().encode(sentinel)
  const objectKey = 'archive/'+crypto.randomUUID()
  let uploaded = false
  try {
    await storage.put(objectKey,bytes.buffer)
    uploaded = true
    const object = await storage.get(objectKey)
    if (!object || new TextDecoder().decode(await object.arrayBuffer())!==sentinel) {
      return {storage:'assertion-failed',status:500}
    }
  } finally {
    // Preserve the first failure while still attempting cleanup for an interrupted upload.
    if (uploaded) await storage.delete(objectKey)
    else await storage.delete(objectKey).catch(()=>{})
  }
  const removed = await storage.get(objectKey)
  return {storage:removed ? 'cleanup-failed' : 'verified',status:removed ? 500 : 200}
}

export interface RuntimeProbeBindings extends WorkerBindings {
  AYN_POSTGRES_URL?: string
  AYN_HYPERDRIVE?: {connectionString:string}
}

export async function runRuntimeProbe(env:RuntimeProbeBindings,request?:typeof fetch) {
  const ref = env.SUPABASE_PROJECT_REF??''
  const dsn = env.AYN_POSTGRES_URL
  const hyperdrive = env.AYN_HYPERDRIVE
  const key = env.SUPABASE_STORAGE_SECRET_KEY??env.SUPABASE_STORAGE_SERVICE_ROLE_KEY
  if ((!dsn && !hyperdrive && !key) || (dsn && hyperdrive)) {
    return Response.json({error:'invalid-probe-configuration'},{status:400})
  }

  const [database,attachments] = await Promise.all([
    dsn || hyperdrive ? Promise.resolve().then(() => hyperdrive
      ? probePostgres(openHyperdrivePostgres(hyperdrive),'ayn_runtime_probe')
      : probePostgres(openSupabasePostgres(ref,dsn!))).catch(()=>({postgres:'failed',status:502}))
      : {postgres:'not-configured',status:200},
    key ? probeStorage(env,request).catch((error:unknown)=>({
      storage:'failed',
      storageCode:error instanceof SupabaseAttachmentError
        ? error.operation.toUpperCase()+(error.status ? '_HTTP_'+error.status : error.transport ? '_'+error.transport : '')
        : 'UNKNOWN',
      status:502,
    })) : {storage:'not-configured',status:200},
  ])
  const {status:dbStatus,...pg} = database
  const {status:storageStatus,...storage} = attachments
  return Response.json({...pg,...storage},{status:Math.max(dbStatus,storageStatus),headers:{'Cache-Control':'no-store'}})
}
