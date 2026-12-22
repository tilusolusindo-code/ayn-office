import { expect, it, vi } from 'vitest'
import { createPostgresProduction } from '../../apps/api/src/postgres-production'
import { createPostgresStaging } from '../../apps/api/src/postgres-staging'
import { productionOrigin,productionHyperdrive,productionAudience } from '../../apps/api/src/postgres-production-policy'

const origin='https://office.example.invalid'
const input={
  APP_MODE:'production',
  ENABLE_DEMO:'false',
  AYN_POSTGRES_PRODUCTION_ORIGIN:origin,
  ACCESS_TEAM_DOMAIN:'office-test.cloudflareaccess.com',
  ACCESS_AUDIENCE:'a'.repeat(64),
  AYN_HYPERDRIVE:{connectionString:'synthetic-fixture-only'},
}
const request=(path='/',assertion?:string)=>new Request(origin+path,{
  headers:assertion?{'Cf-Access-Jwt-Assertion':assertion}:{},
})
const identity={subject:'fixture',email:'fixture@example.invalid',expiresAt:7}
const scopedClient=()=>({query:vi.fn(),transaction:vi.fn(),close:vi.fn(async()=>{})})

it('production requires Access before opening private assets and keeps all assets no-store',async()=>{
  const connect=vi.fn(scopedClient)
  const verify=vi.fn(async(assertion?:string)=>assertion==='valid'?identity:undefined)
  const assets=vi.fn(async()=>new Response('office'))
  const env={...input,ASSETS:{fetch:assets}}
  const production=createPostgresProduction(verify,connect)

  expect((await production.fetch(request(),env)).status).toBe(401)
  expect((await production.fetch(request('/manifest.webmanifest','wrong-synthetic-audience'),env)).status).toBe(401)
  expect(assets).not.toHaveBeenCalled()
  expect(connect).not.toHaveBeenCalled()

  const authenticated=await production.fetch(request('/manifest.webmanifest','valid'),env)
  expect(authenticated.status).toBe(200)
  expect(authenticated.headers.get('cache-control')).toBe('no-store')
  expect(authenticated.headers.get('x-robots-tag')).toBe('noindex, nofollow')
  expect(await authenticated.text()).toBe('office')
  expect(connect).not.toHaveBeenCalled()

  const post=new Request(origin+'/manifest.webmanifest',{method:'POST',headers:{'Cf-Access-Jwt-Assertion':'valid'}})
  expect((await production.fetch(post,env)).status).toBe(405)
  expect(assets).toHaveBeenCalledTimes(1)
})

it('production sends only authenticated API requests to Hyperdrive and has no Cron export',async()=>{
  const client=scopedClient()
  const connect=vi.fn(()=>client)
  const assets=vi.fn(async()=>new Response('office'))
  const env={...input,ASSETS:{fetch:assets}}
  const worker=createPostgresProduction(async(assertion)=>assertion==='valid'?identity:undefined,connect)
  const health='/api/v1/health'
  expect(Object.keys(worker)).toEqual(['fetch'])
  expect((await worker.fetch(request(health),env)).status).toBe(401)
  expect(connect).not.toHaveBeenCalled()
  const response=await worker.fetch(request(health,'valid'),env)
  expect(response.status).toBe(200)
  expect(await response.json()).toMatchObject({status:'ok'})
  expect(connect).toHaveBeenCalledExactlyOnceWith(input.AYN_HYPERDRIVE)
  expect(client.close).toHaveBeenCalledTimes(1)
  expect(assets).not.toHaveBeenCalled()
})

it('production rejects staging/development, noncanonical host and partial provider config before verification',async()=>{
  const verify=vi.fn(async()=>identity)
  const connect=vi.fn(scopedClient)
  const env={...input,ASSETS:{fetch:vi.fn(async()=>new Response('office'))}}
  const prod=createPostgresProduction(verify,connect)
  const fakeDB={} as NonNullable<Parameters<typeof prod.fetch>[1]['DB']>
  for (const bad of [
    {APP_MODE:'development'}, {ENABLE_DEMO:'true'}, {ACCESS_AUDIENCE:undefined},
    {ASSETS:undefined}, {AYN_HYPERDRIVE:undefined}, {DB:fakeDB},
    {TASK_ATTACHMENTS:{put:vi.fn(),get:vi.fn(),delete:vi.fn()}},
    {AYN_PUSH_HYPERDRIVE:{connectionString:'synthetic'}}, {ENABLE_WEB_PUSH_TRANSPORT:'true'},
    {ATTACHMENT_PROVIDER:'supabase'}, {GOOGLE_CLIENT_ID:'partial'},
  ]) {
    expect((await prod.fetch(request('/','valid'),{...env,...bad})).status).toBe(503)
  }
  expect((await prod.fetch(new Request('https://second.example.invalid/'),env)).status).toBe(503)
  expect((await createPostgresStaging(verify,connect).fetch(request('/','valid'),env)).status).toBe(503)
  expect(verify).not.toHaveBeenCalled()
  expect(connect).not.toHaveBeenCalled()
})

it('build policy demands a separate Hyperdrive, audience and exactly one private HTTPS origin',()=>{
  for (const value of ['https://site.workers.dev','http://office.example.invalid',origin+'/',origin+':8443',
    'https://site.cloudflareaccess.com','https://site.pages.dev','https://127.0.0.1']) {
    expect(productionOrigin(value)).toBe(false)
  }
  expect(productionOrigin(origin)).toBe(true)
  expect(productionHyperdrive('150d76123c9341019f239602b89a05c0')).toBe(false)
  expect(productionHyperdrive('8'.repeat(32))).toBe(true)
  expect(productionAudience('83db40efde7626e23ab4fee89c82ac3cea371ca06ded47eb769a9eb025d62bad')).toBe(false)
  expect(productionAudience(input.ACCESS_AUDIENCE)).toBe(true)
})
