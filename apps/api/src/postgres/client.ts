import postgres from 'postgres'
import type { QueryClient, TransactionClient } from '../access/postgres-delegation'

interface PostgresClient extends QueryClient, TransactionClient {
  close(): Promise<void>
}

export function openSupabasePostgres(projectRef:string, connectionString:string):PostgresClient {
  const invalid = () => new Error('Invalid Supabase PostgreSQL configuration')
  if (!/^[a-z0-9]{20}$/.test(projectRef)) throw invalid()

  let url:URL
  try { url = new URL(connectionString) } catch { throw invalid() }
  const pooler = /^aws-\d+-[a-z]+(?:-[a-z]+)+-\d+\.pooler\.supabase\.com$/.test(url.hostname)
  const scopedRole = /^ayn_[a-z0-9_]+\.[a-z0-9]{20}$/.test(url.username) && url.username.endsWith('.'+projectRef)
  if (!pooler || !scopedRole || url.port!=='6543' || url.pathname!=='/postgres' || !url.password ||
      !['postgres:','postgresql:'].includes(url.protocol) || url.search || url.hash) throw invalid()

  return createPostgresClient(postgres(connectionString,{
    ssl:'verify-full',
    prepare:false,
    fetch_types:false,
    max:1,
    connect_timeout:10,
    query_timeout:12,
    queue_timeout:12,
    onnotice:()=>{},
  }))
}

/** The platform binding supplies the tunnel and origin TLS configuration. */
export function openHyperdrivePostgres(binding:{connectionString:string}) {
  return createPostgresClient(postgres(binding.connectionString,{
    prepare:false,
    fetch_types:false,
    max:1,
    connect_timeout:10,
    query_timeout:12,
    queue_timeout:12,
    onnotice:()=>{},
  }))
}

export function createPostgresClient(sql:postgres.Sql):PostgresClient {
  function queryClient(connection:Pick<typeof sql,'unsafe'>):QueryClient {
    return {
      async query<Row>(statement:string, params:(string|number|null)[] = []) {
        const rows = await connection.unsafe<Row[]>(statement,params)
        return {rows:[...rows]}
      },
    }
  }

  return {
    ...queryClient(sql),
    async transaction<T>(operation:(client:QueryClient)=>Promise<T>) {
      // Wrap the result so Postgres.js cannot interpret returned arrays as pending queries.
      const result = await sql.begin('isolation level read committed',async tx => {
        await tx.unsafe("SET LOCAL statement_timeout = '10s'")
        return {value:await operation(queryClient(tx))}
      })
      return result.value
    },
    async close() {
      await sql.end({timeout:2})
    },
  }
}
