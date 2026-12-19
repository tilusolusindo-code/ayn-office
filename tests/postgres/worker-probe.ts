import { attachmentStore } from '../../apps/api/src/attachment-store'
import { openSupabasePostgres } from '../../apps/api/src/postgres/client'

export default {
  async fetch(_request:Request, env:Record<string,string>) {
    const projectRef = env.SUPABASE_PROJECT_REF ?? ''
    const db = openSupabasePostgres(projectRef,env.AYN_POSTGRES_URL ?? '')
    const sentinel = "synthetic input: 'quotes' and $1"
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
        return Response.json({postgres:'assertion-failed'},{status:500})
      }
    } catch (error) {
      const code = error && typeof error==='object' && 'code' in error ? String(error.code) : 'UNKNOWN'
      const network = error instanceof Error && /connection refused|network connection lost|socket.*connect/i.test(error.message)
      return Response.json({postgres:'failed',code:network ? 'NETWORK_CONNECTION_FAILED' : /^[A-Z0-9_]{1,40}$/.test(code) ? code : 'UNKNOWN'},{status:502})
    } finally {
      await db.close()
    }

    if (!env.SUPABASE_STORAGE_SERVICE_ROLE_KEY) return Response.json({postgres:'verified',storage:'not-configured'})
    try {
      const storage = attachmentStore({
        APP_MODE:'development',
        ATTACHMENT_PROVIDER:'supabase',
        SUPABASE_PROJECT_REF:projectRef,
        SUPABASE_STORAGE_SERVICE_ROLE_KEY:env.SUPABASE_STORAGE_SERVICE_ROLE_KEY,
      })
      if (!storage) return Response.json({postgres:'verified',storage:'unavailable'},{status:500})

      const bytes = new TextEncoder().encode(sentinel)
      const key = 'archive/'+crypto.randomUUID()
      await storage.put(key,bytes.buffer)
      try {
        const object = await storage.get(key)
        if (!object || new TextDecoder().decode(await object.arrayBuffer())!==sentinel) {
          return Response.json({postgres:'verified',storage:'assertion-failed'},{status:500})
        }
      } finally {
        await storage.delete(key)
      }
      const removed = await storage.get(key)
      return Response.json({postgres:'verified',storage:removed ? 'cleanup-failed' : 'verified'},{status:removed ? 500 : 200})
    } catch {
      return Response.json({postgres:'verified',storage:'failed'},{status:502})
    }
  },
}
