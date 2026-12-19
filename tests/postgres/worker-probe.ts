import { attachmentStore } from '../../apps/api/src/attachment-store'
import { openSupabasePostgres } from '../../apps/api/src/postgres/client'

const sentinel = "synthetic input: 'quotes' and $1"

async function probePostgres(projectRef:string,connection:string) {
  const db = openSupabasePostgres(projectRef,connection)
  const rollback = new Error('synthetic rollback')
  try {
    const result = await db.transaction(async tx => {
      const first = (await tx.query<{message:string; encrypted:boolean; private_schema:boolean; pid:number}>(`
        SELECT $1::text AS message, pg_backend_pid() AS pid,
          EXISTS (SELECT 1 FROM pg_stat_ssl WHERE pid=pg_backend_pid() AND ssl) AS encrypted,
          has_schema_privilege(current_user,'ayn_office','USAGE') AS private_schema
      `,[sentinel])).rows[0]
      const second = (await tx.query<{pid:number; isolation:string}>(
        "SELECT pg_backend_pid() AS pid, current_setting('transaction_isolation') AS isolation",
      )).rows[0]
      return {first,second}
    })
    try {
      await db.transaction(async tx => {
        await tx.query("SELECT set_config('application_name','ayn_probe_rollback',true)")
        throw rollback
      })
    } catch (error) {
      if (error!==rollback) throw error
    }
    const state = (await db.query<{clean:boolean}>(
      "SELECT current_setting('application_name') <> 'ayn_probe_rollback' AS clean",
    )).rows[0]
    if (result.first?.message!==sentinel || !result.first.encrypted || result.first.private_schema ||
        result.first.pid!==result.second?.pid || result.second.isolation!=='read committed' || !state?.clean) {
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

async function probeStorage(projectRef:string,key:string) {
  const storage = attachmentStore({
    APP_MODE:'development',
    ATTACHMENT_PROVIDER:'supabase',
    SUPABASE_PROJECT_REF:projectRef,
    SUPABASE_STORAGE_SERVICE_ROLE_KEY:key,
  })
  if (!storage) return {storage:'unavailable',status:500}
  const bytes = new TextEncoder().encode(sentinel)
  const objectKey = 'archive/'+crypto.randomUUID()
  await storage.put(objectKey,bytes.buffer)
  try {
    const object = await storage.get(objectKey)
    if (!object || new TextDecoder().decode(await object.arrayBuffer())!==sentinel) {
      return {storage:'assertion-failed',status:500}
    }
  } finally {
    await storage.delete(objectKey)
  }
  const removed = await storage.get(objectKey)
  return {storage:removed ? 'cleanup-failed' : 'verified',status:removed ? 500 : 200}
}

export default {
  async fetch(_request:Request,env:Record<string,string>) {
    const ref = env.SUPABASE_PROJECT_REF??''
    const dsn = env.AYN_POSTGRES_URL
    const key = env.SUPABASE_STORAGE_SERVICE_ROLE_KEY
    if (!dsn && !key) return Response.json({error:'no-probe-configured'},{status:400})

    const [database,attachments] = await Promise.all([
      dsn ? probePostgres(ref,dsn).catch(()=>({postgres:'failed',status:502})) : {postgres:'not-configured',status:200},
      key ? probeStorage(ref,key).catch(()=>({storage:'failed',status:502})) : {storage:'not-configured',status:200},
    ])
    const {status:dbStatus,...pg} = database
    const {status:storageStatus,...storage} = attachments
    return Response.json({...pg,...storage},{status:Math.max(dbStatus,storageStatus)})
  },
}
