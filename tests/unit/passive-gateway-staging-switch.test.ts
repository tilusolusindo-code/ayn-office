import {expect,it} from 'vitest'
import {createPostgresStaging} from '../../apps/api/src/postgres-staging'

const base={APP_MODE:'development',ACCESS_TEAM_DOMAIN:'fixture.cloudflareaccess.com',ACCESS_AUDIENCE:'a'.repeat(64),
  AYN_HYPERDRIVE:{connectionString:'isolated-fixture'}}
const mandate='fixture-mandate-owner',doc='ad100000-0000-4000-8000-000000000004'
const path='/api/v1/secretariat/'+mandate+'/documents/'+doc+'/attachments?version=1'
const make=(profile:'development'|'production'='development')=>createPostgresStaging(async assertion=>assertion?{subject:'owner',email:'owner@example.invalid',expiresAt:Math.floor(Date.now()/1000)+3600}:undefined,
  ()=>({query:async()=>({rows:[]}),transaction:async()=>{throw new Error('unused')},close:async()=>{}}) as never,
  undefined,undefined,profile)
const call=(worker:ReturnType<typeof make>,host:string,env:Record<string,unknown>)=>
  worker.fetch(new Request(host+path,{headers:{'Cf-Access-Jwt-Assertion':'owner'}}),env as never)

it('selects the passive gateway per request only through the staging binding on https development',async()=>{
  const worker=make()
  const off=await call(worker,'https://staging.example.invalid',base)
  expect(off.headers.get('Referrer-Policy')).toBeNull()
  const on=await call(worker,'https://staging.example.invalid',{...base,ENABLE_PASSIVE_ARCHIVE_GATEWAY:'true'})
  expect(on.headers.get('Referrer-Policy')).toBe('no-referrer')
  expect(on.status).toBe(401)
  const plain=await call(worker,'http://staging.example.invalid',{...base,ENABLE_PASSIVE_ARCHIVE_GATEWAY:'true'})
  expect(plain.status).toBe(404)
  const prodMode=await call(worker,'https://staging.example.invalid',{...base,APP_MODE:'production',ENABLE_PASSIVE_ARCHIVE_GATEWAY:'true'})
  expect(prodMode.headers.get('Referrer-Policy')).not.toBe('no-referrer')
})

it('never mounts the passive gateway for the production profile',async()=>{
  const res=await call(make('production'),'https://prod.example.invalid',{...base,APP_MODE:'production',ENABLE_PASSIVE_ARCHIVE_GATEWAY:'true'})
  expect(res.headers.get('Referrer-Policy')).not.toBe('no-referrer')
})
