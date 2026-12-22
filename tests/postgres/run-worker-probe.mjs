import { log } from 'node:console'
import { mkdtemp, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { fileURLToPath, pathToFileURL, URL } from 'node:url'
import { Miniflare, convertV4MiniflareOptions } from 'miniflare'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'

const { AYN_POSTGRES_URL, AYN_LOCAL_HYPERDRIVE_URL, SUPABASE_PROJECT_REF,
  SUPABASE_STORAGE_SECRET_KEY, SUPABASE_STORAGE_SERVICE_ROLE_KEY } = process.env
const simulatedStorage = process.argv.includes('--mock-storage')
const storageKey = SUPABASE_STORAGE_SECRET_KEY || SUPABASE_STORAGE_SERVICE_ROLE_KEY
if (simulatedStorage && storageKey) throw new Error('Do not combine a Storage mock with a real key')
if (AYN_LOCAL_HYPERDRIVE_URL && !['127.0.0.1','localhost','[::1]'].includes(new URL(AYN_LOCAL_HYPERDRIVE_URL).hostname)) {
  throw new Error('The local Hyperdrive simulator requires a loopback database')
}
if (!SUPABASE_PROJECT_REF || !(AYN_POSTGRES_URL || AYN_LOCAL_HYPERDRIVE_URL || storageKey || simulatedStorage)) {
  throw new Error('Configure the project ref and credentials for either probe via environment variables')
}
const requireOffice = createRequire(new URL('../../apps/office/package.json',import.meta.url))
const { build } = await import(pathToFileURL(requireOffice.resolve('vite')).href)
const origin = 'https://ayn-office-probe.invalid'
const path = origin+'/api/runtime-probe'
let accessBindings = {}
let headers = {}
if (simulatedStorage) {
  const pair = await generateKeyPair('RS256')
  const key = {...await exportJWK(pair.publicKey),kid:'runtime-probe-test'}
  const team = 'ayn-test.cloudflareaccess.com'
  const audience = 'a'.repeat(64)
  const assertion = await new SignJWT({email:'probe@example.invalid'})
    .setProtectedHeader({alg:'RS256',kid:key.kid}).setIssuer('https://'+team)
    .setAudience(audience).setSubject('runtime-probe-test').setIssuedAt().setExpirationTime('2m').sign(pair.privateKey)
  accessBindings = {ACCESS_TEAM_DOMAIN:team,ACCESS_AUDIENCE:audience,AYN_TEST_ACCESS_JWKS:JSON.stringify({keys:[key]})}
  headers = {Origin:origin,'Cf-Access-Jwt-Assertion':assertion}
}
const directory = await mkdtemp(join(tmpdir(),'ayn-office-worker-probe-'))
let worker
try {
  await build({
    configFile:false,
    logLevel:'warn',
    build:{
      ssr:fileURLToPath(new URL(simulatedStorage ? './worker-probe-mock.ts' : './worker-probe.ts',import.meta.url)),
      target:'es2023',
      outDir:directory,
      emptyOutDir:false,
      rolldownOptions:{
        external:[/^(cloudflare|node):/],
        output:{entryFileNames:'probe.mjs'},
      },
    },
    ssr:{noExternal:true,resolve:{conditions:['workerd','module','import']}},
  })
  worker = new Miniflare(convertV4MiniflareOptions({
    modules:true,
    modulesRoot:directory,
    scriptPath:join(directory,'probe.mjs'),
    compatibilityDate:'2026-12-17',
    compatibilityFlags:['nodejs_compat'],
    cf:false,
    ...(AYN_LOCAL_HYPERDRIVE_URL ? {hyperdrives:{AYN_HYPERDRIVE:AYN_LOCAL_HYPERDRIVE_URL}} : {}),
    bindings:{
      ...(AYN_POSTGRES_URL ? {AYN_POSTGRES_URL} : {}),
      SUPABASE_PROJECT_REF,
      ...accessBindings,
      ...(SUPABASE_STORAGE_SECRET_KEY ? {SUPABASE_STORAGE_SECRET_KEY} : {}),
      ...(SUPABASE_STORAGE_SERVICE_ROLE_KEY ? {SUPABASE_STORAGE_SERVICE_ROLE_KEY} : {}),
    },
  }))
  if (simulatedStorage) {
    const unauthorized = await worker.dispatchFetch(path,{method:'POST',headers:{Origin:origin}})
    const crossOrigin = await worker.dispatchFetch(path,{method:'POST',headers:{...headers,Origin:'https://example.invalid'}})
    if (unauthorized.status!==404 || crossOrigin.status!==404) throw new Error('Private probe did not reject an unauthorized request')
  }
  const response = await worker.dispatchFetch(path,{method:'POST',headers})
  const evidence = response.headers.get('Content-Type')?.includes('application/json')
    ? await response.json() : {probe:'startup-or-runtime-error'}
  log(JSON.stringify({status:response.status,...evidence}))
  if (!response.ok) process.exitCode = 1
} finally {
  await worker?.dispose()
  await rm(directory,{recursive:true,force:true})
}
