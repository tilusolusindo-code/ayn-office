import console from 'node:console'
import process from 'node:process'
import { readFile,readdir } from 'node:fs/promises'
import { posix } from 'node:path'
import { fileURLToPath,URL } from 'node:url'
import { gzipSync } from 'node:zlib'
import {verifyApprovalRehearsalExcluded} from './approval-rehearsal-boundary.mjs'

const root=new URL('../../apps/office/.cloudflare/output/v1/workers/default/assets/',import.meta.url)
const approvalBoundary=await verifyApprovalRehearsalExcluded(fileURLToPath(new URL('../',root)))
const html=await readFile(new URL('index.html',root),'utf8')
const initial=[...html.matchAll(/(?:src|href)="(\/assets\/[^"]+\.(?:js|css))"/g)].map(match=>match[1].slice(1))
const entry=initial.filter(path=>path.endsWith('.js'))
const seen=new Map()
async function measure(path) {
  if (seen.has(path)) return
  if (!/^assets\/[a-zA-Z0-9_.-]+\.(?:css|js)$/.test(path)) throw new Error('Unexpected bundled asset name.')
  const bytes=await readFile(new URL(path,root))
  seen.set(path,{raw:bytes.length,gzip:gzipSync(bytes).length})
  if (path.endsWith('.js')) {
    // Match emitted static ESM imports/re-exports. Dynamic imports stay outside the initial graph.
    for (const match of bytes.toString('utf8').matchAll(/(?:^|[;\n])\s*(?:import|export)\s*(?:[^"'();]*?\bfrom\s*)?["'](\.\/[^"']+\.js)["']/g)) {
      await measure(posix.normalize(posix.join(posix.dirname(path),match[1])))
    }
  }
}
if (entry.length===0) throw new Error('Office entry not found. Run pnpm build first.')
for (const path of initial) await measure(path)
const assets=await readdir(new URL('assets/',root))
const privateChunk=assets.find(name=>/^workspace-modules-.*\.js$/.test(name))
if (!privateChunk||seen.has('assets/'+privateChunk)) throw new Error('Private workspace must be behind a dynamic import.')
const totals=[...seen].reduce((out,[name,size])=>{
  const key=name.endsWith('.js')?'js':'css'
  out[key]+=size.gzip
  return out
},{js:0,css:0})
const limits={js:115000,css:6500}
console.log(JSON.stringify({initialGzipBytes:totals,limits,privateChunk,approvalBoundary,initialAssets:[...seen.keys()]},null,2))
if (totals.js>limits.js||totals.css>limits.css) process.exitCode=1
