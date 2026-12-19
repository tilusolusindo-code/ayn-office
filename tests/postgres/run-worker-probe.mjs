import { log } from 'node:console'
import { mkdtemp, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { fileURLToPath, pathToFileURL, URL } from 'node:url'
import { Miniflare, convertV4MiniflareOptions } from 'miniflare'

const { AYN_POSTGRES_URL, SUPABASE_PROJECT_REF, SUPABASE_STORAGE_SERVICE_ROLE_KEY } = process.env
if (!SUPABASE_PROJECT_REF || !(AYN_POSTGRES_URL || SUPABASE_STORAGE_SERVICE_ROLE_KEY)) {
  throw new Error('Configure the project ref and credentials for either probe via environment variables')
}
const requireOffice = createRequire(new URL('../../apps/office/package.json',import.meta.url))
const { build } = await import(pathToFileURL(requireOffice.resolve('vite')).href)
const directory = await mkdtemp(join(tmpdir(),'ayn-office-worker-probe-'))
let worker
try {
  await build({
    configFile:false,
    logLevel:'warn',
    build:{
      ssr:fileURLToPath(new URL('./worker-probe.ts',import.meta.url)),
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
    bindings:{
      ...(AYN_POSTGRES_URL ? {AYN_POSTGRES_URL} : {}),
      SUPABASE_PROJECT_REF,
      ...(SUPABASE_STORAGE_SERVICE_ROLE_KEY ? {SUPABASE_STORAGE_SERVICE_ROLE_KEY} : {}),
    },
  }))
  const response = await worker.dispatchFetch('https://ayn-office-probe.invalid/')
  const evidence = response.headers.get('Content-Type')?.includes('application/json')
    ? await response.json() : {probe:'startup-or-runtime-error'}
  log(JSON.stringify({status:response.status,...evidence}))
  if (!response.ok) process.exitCode = 1
} finally {
  await worker?.dispose()
  await rm(directory,{recursive:true,force:true})
}
