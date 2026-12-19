import {mkdir} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {resolve} from 'node:path'
import process from 'node:process'
import {fileURLToPath,pathToFileURL,URL} from 'node:url'

const requireOffice=createRequire(new URL('../../apps/office/package.json',import.meta.url))
const {build}=await import(pathToFileURL(requireOffice.resolve('vite')).href)
const outDir=resolve(process.argv[2]??'.cloudflare/storage-edge')
await mkdir(outDir,{recursive:true})
await build({
  configFile:false,
  build:{ssr:fileURLToPath(new URL('./staging-storage-edge.ts',import.meta.url)),target:'es2023',
    outDir,emptyOutDir:false,
    rolldownOptions:{external:[/^(cloudflare|node):/],output:{entryFileNames:'probe.mjs'}},
  },
  ssr:{noExternal:true,resolve:{conditions:['workerd','module','import']}},
})
