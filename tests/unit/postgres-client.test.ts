import { expect,it } from 'vitest'
import { openSupabasePostgres } from '../../apps/api/src/postgres/client'

const ref = 'nscbitmsewmixfcojaka'
const host = 'aws-0-ap-southeast-1.pooler.supabase.com'
const base = 'postgresql://ayn_worker_probe.'+ref+':synthetic@'+host

it('accepts the scoped Supavisor transaction pooler configuration',async()=>{
  const client = openSupabasePostgres(ref,base+':6543/postgres')
  await client.close()
})

it.each([
  base+':5432/postgres',
  base+':6543/another_database',
  base+':6543/postgres?sslmode=disable',
  base+':6543/postgres#ignored',
  base.replace(host,host+'.example.invalid')+':6543/postgres',
  base.replace('.'+ref,'.abcdefghijklmnopqrst')+':6543/postgres',
  base.replace('ayn_worker_probe','postgres')+':6543/postgres',
  base.replace(':synthetic','')+':6543/postgres',
  'not a URL',
])('rejects unauthorized connection settings before opening a socket (%#)',value=>{
  expect(()=>openSupabasePostgres(ref,value)).toThrow('Invalid Supabase PostgreSQL configuration')
})
