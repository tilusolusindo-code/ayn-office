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
