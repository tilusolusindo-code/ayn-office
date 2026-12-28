import { cloudflare } from '@cloudflare/vite-plugin'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import { stagingMapEnabled, widenStagingCsp } from './staging-csp.ts'

function findHeaders(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules') continue
    const p = join(dir, name)
    if (statSync(p).isDirectory()) findHeaders(p, out)
    else if (name === '_headers') out.push(p)
  }
  return out
}

// Opt-in, staging-only: default builds keep the strict production CSP.
// Runs in the buildApp hook (order: post) because the Cloudflare plugin emits
// the final assets after the per-environment closeBundle hooks have run.
function stagingMapCsp(): Plugin {
  return {
    name: 'ayn-staging-map-csp',
    apply: 'build',
    buildApp: {
      order: 'post',
      async handler() {
        if (!stagingMapEnabled(process.env)) return
        const files = findHeaders(resolve(process.cwd(), '.cloudflare/output'))
        if (files.length === 0) throw new Error('staging-csp: no _headers found in .cloudflare/output')
        for (const f of files) writeFileSync(f, widenStagingCsp(readFileSync(f, 'utf8')))
      },
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), cloudflare(), stagingMapCsp()],
})
