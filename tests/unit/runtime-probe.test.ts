import {runRuntimeProbe} from '../../apps/api/src/runtime-probe'
import {createScheduledProbe} from '../../apps/runtime-probe/scheduled'
import {createLocalJWKSet, exportJWK, generateKeyPair, SignJWT} from 'jose'
import {expect,it,vi} from 'vitest'
import {createPrivateProbe} from '../../apps/runtime-probe/index'
import {createAccessVerifier} from '../../apps/api/src/access/identity'

const env = {ACCESS_TEAM_DOMAIN:'ayn-test.cloudflareaccess.com',ACCESS_AUDIENCE:'a'.repeat(64)}
const url = 'https://ayn-office.example.invalid/api/runtime-probe'

it('requires a same-origin POST and an Access assertion for the dedicated audience',async()=>{
  const keys = await generateKeyPair('RS256')
  const publicJwk = {...await exportJWK(keys.publicKey),kid:'test'}
  const verify = createAccessVerifier(()=>createLocalJWKSet({keys:[publicJwk]}))
  const run = vi.fn(async()=>Response.json({verified:true}))
  const probe = createPrivateProbe(verify,run)
  const assertion = (audience:string) => new SignJWT({email:'probe@example.invalid'})
    .setProtectedHeader({alg:'RS256',kid:'test'}).setIssuer('https://'+env.ACCESS_TEAM_DOMAIN)
    .setAudience(audience).setSubject('runtime-probe').setIssuedAt().setExpirationTime('2m').sign(keys.privateKey)
  const good = await assertion(env.ACCESS_AUDIENCE)
  const headers = {Origin:new URL(url).origin,'Cf-Access-Jwt-Assertion':good}

  for (const request of [
    new Request(url,{method:'POST',headers:{Origin:new URL(url).origin}}),
    new Request(url,{method:'POST',headers:{...headers,'Cf-Access-Jwt-Assertion':await assertion('b'.repeat(64))}}),
    new Request(url,{method:'POST',headers:{...headers,Origin:'https://example.org'}}),
    new Request(url,{headers}),
    new Request(new URL('/',url),{method:'POST',headers}),
  ]) {
    const response = await probe(request,env)
    expect(response.status).toBe(404)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
  }
  expect(run).not.toHaveBeenCalled()
  expect(await (await probe(new Request(url,{method:'POST',headers}),env)).json()).toEqual({verified:true})
  expect(run).toHaveBeenCalledOnce()
})

it('only runs the scheduled probe in its bounded window and logs no binding data',async()=>{
  const now = Date.now()
  const until = now+60_000
  const run = vi.fn(async()=>Response.json({postgres:'verified',storage:'verified',ignored:'secret-fixture'}))
  const report = vi.fn()
  const probe = createScheduledProbe(run,report)
  const binding = {AYN_PROBE_CRON_UNTIL:String(until),SUPABASE_STORAGE_SECRET_KEY:'secret-fixture'}

  await probe({scheduledTime:now},{})
  await probe({scheduledTime:now},{...binding,AYN_PROBE_CRON_UNTIL:String(now-1)})
  await probe({scheduledTime:now},{...binding,AYN_PROBE_CRON_UNTIL:String(now+1_200_000)})
  await probe({scheduledTime:now-600_000},binding)
  expect(run).not.toHaveBeenCalled()

  await probe({scheduledTime:now},binding)
  expect(run).toHaveBeenCalledOnce()
  expect(report).toHaveBeenCalledExactlyOnceWith(JSON.stringify({
    event:'ayn-runtime-probe',until,status:200,postgres:'verified',storage:'verified',
  }))
})

it('reports the first Storage failure without exposing the key or response body',async()=>{
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(new Response('synthetic private detail',{status:401}))
    .mockResolvedValueOnce(new Response('synthetic cleanup detail',{status:403}))
  const env = {SUPABASE_PROJECT_REF:'abcdefghijklmnopqrst',SUPABASE_STORAGE_SECRET_KEY:'sb_secret_fixture'}
  const result = await runRuntimeProbe(env,request)
  expect(await result.json()).toEqual({postgres:'not-configured',storage:'failed',storageCode:'UPLOAD_HTTP_401'})
  expect(result.status).toBe(502)
  expect(request).toHaveBeenCalledTimes(2)

  const invalid = await runRuntimeProbe({...env,SUPABASE_STORAGE_SECRET_KEY:'sb_publishable_fixture'},request)
  expect(await invalid.json()).toEqual({postgres:'not-configured',storage:'failed',storageCode:'CONFIGURATION'})
  expect(request).toHaveBeenCalledTimes(2)
})

it('sanitizes network failures from the Worker Storage request',async()=>{
  const request = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('Illegal invocation: sensitive fixture'))
  const env = {SUPABASE_PROJECT_REF:'abcdefghijklmnopqrst',SUPABASE_STORAGE_SECRET_KEY:'sb_secret_fixture'}
  const response = await runRuntimeProbe(env,request)
  expect(await response.json()).toEqual({postgres:'not-configured',storage:'failed',storageCode:'UPLOAD_INVOCATION'})
})
