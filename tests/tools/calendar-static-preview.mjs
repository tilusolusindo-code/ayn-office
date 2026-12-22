// Loopback-only Playwright fixture. Serves only built frontend assets; no source or backend.
import { createServer } from 'node:http'
import { readFile, realpath } from 'node:fs/promises'
import { fileURLToPath, URL } from 'node:url'
import { join, sep } from 'node:path'

const host = '127.0.0.1'
const port = 4380
const root = await realpath(fileURLToPath(new URL(
  '../../apps/office/.cloudflare/output/v1/workers/default/assets/', import.meta.url,
)))
await readFile(join(root, 'index.html'))
const contentTypes = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  png: 'image/png',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  webmanifest: 'application/manifest+json',
}
createServer(async (request, response) => {
  if (request.headers.host !== host + ':' + port) return response.writeHead(400).end()
  if (request.method !== 'GET' && request.method !== 'HEAD') return response.writeHead(405).end()
  const path = request.url?.split('?', 1)[0]
  const relative = path === '/' ? 'index.html' : path?.slice(1)
  if (!relative || !/^(?:(?:assets|brand|icons)\/)?[\w.-]+\.(?:html|js|css|png|webp|svg|webmanifest)$/u.test(relative)) {
    return response.writeHead(404).end()
  }
  try {
    const file = await realpath(join(root, relative))
    if (!file.startsWith(root + sep)) return response.writeHead(404).end()
    const bytes = await readFile(file)
    response.writeHead(200, {
      'Cache-Control': 'no-store',
      'Content-Type': contentTypes[relative.split('.').at(-1)],
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex, nofollow',
      'Content-Security-Policy': "default-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'",
    }).end(request.method === 'HEAD' ? undefined : bytes)
  } catch {
    response.writeHead(404).end()
  }
}).listen(port, host)
