import type {QueryClient,TransactionClient} from '../access/postgres-delegation'

type ScopedClient=QueryClient & TransactionClient

/** Pin the verified request identity to the database transaction used by each query. */
export function scopePostgres(db:ScopedClient,subject:string,token:string|undefined,mandate?:string):ScopedClient {
  const transaction:TransactionClient['transaction']=operation=>db.transaction(async tx=>{
    await tx.query("SELECT set_config('ayn.subject',$1,true),set_config('ayn.session_token',$2,true),set_config('ayn.mandate',$3,true)",
      [subject,token??'',mandate??''])
    return operation(tx)
  })
  return {
    transaction,
    query:<Row>(sql:string,params?:Parameters<QueryClient['query']>[1])=>transaction(tx=>tx.query<Row>(sql,params)),
  }
}
