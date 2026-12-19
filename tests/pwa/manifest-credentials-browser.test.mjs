/* global navigator -- Playwright page.evaluate runs in Chromium. */
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import process from 'node:process'
import { test } from 'node:test'
import { URL } from 'node:url'
import { chromium } from '@playwright/test'

const office = new URL('../../apps/office/', import.meta.url)
const shell = await readFile(new URL('index.html', office), 'utf8')
const manifest = await readFile(new URL('public/manifest.webmanifest', office), 'utf8')
const serviceWorker = await readFile(new URL('public/sw.js', office), 'utf8')
const icons = new Map(await Promise.all(JSON.parse(manifest).icons.map(async ({src}) =>
  [src, await readFile(new URL('public'+src, office))]
)))
const cookie = 'ayn-synthetic-manifest-auth=ok'
const credentialAttr = 'crossorigin="use-credentials"'

test('Chromium fetches the private PWA manifest with the signed-in browser cookie', {timeout: 35_000}, async () => {
  assert.match(shell, /<link\s+rel="manifest"[^>]*crossorigin="use-credentials"/)
  const oldShell = shell.replace(credentialAttr, '')
  const seen = []
  const server = createServer((request, response) => {
    const path = (request.url ?? '/').split('?')[0]
    const authenticated = (request.headers.cookie ?? '').split('; ').includes(cookie)
    seen.push({path, authenticated})
    const respond = (status, type, body) => {
      response.writeHead(status, {'Content-Type':type, 'Cache-Control':'no-store'})
      response.end(body)
    }
    if (!authenticated) return respond(401,'text/plain','Sign in required')
    if (path === '/') return respond(200,'text/html',request.url === '/?legacy=1' ? oldShell : shell)
    if (path === '/manifest.webmanifest') return respond(200,'application/manifest+json',manifest)
    if (path === '/sw.js') return respond(200,'application/javascript',serviceWorker)
    if (path === '/src/main.tsx') return respond(200,'application/javascript',"navigator.serviceWorker.register('/sw.js')")
    if (icons.has(path)) return respond(200,'image/png',icons.get(path))
    return respond(404,'text/plain','Not found')
  })
  server.listen(0, '127.0.0.1')
  await once(server,'listening')
  const origin = 'http://127.0.0.1:'+server.address().port
  let browser
  try {
    browser = await chromium.launch({
      ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? {executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE} : {}),
    })
    for (const path of ['/', '/manifest.webmanifest', '/sw.js', ...icons.keys()]) {
      const denied = await browser.newContext()
      assert.equal((await denied.request.get(origin+path)).status(),401,path)
      await denied.close()
    }
    for (const legacy of [true,false]) {
      seen.length=0
      const context = await browser.newContext()
      await context.addCookies([{name:'ayn-synthetic-manifest-auth', value:'ok', url:origin, httpOnly:true, sameSite:'Lax'}])
      const page = await context.newPage()
      await page.goto(origin+(legacy?'/?legacy=1':'/'))
      assert.equal(await page.evaluate(() => navigator.serviceWorker.ready.then(registration => registration.scope)),origin+'/')
      const session = await context.newCDPSession(page)
      const result = await session.send('Page.getAppManifest')
      const requests = seen.filter(row=>row.path==='/manifest.webmanifest')
      assert.ok(requests.length>0)
      assert.ok(requests.every(row=>row.authenticated!==legacy))
      if (legacy) {
        assert.ok(!result.data)
      } else {
        const parsed=JSON.parse(result.data)
        assert.equal(result.url,origin+'/manifest.webmanifest')
        for (const field of ['id','scope','start_url']) assert.equal(new URL(parsed[field],result.url).href,origin+'/')
        assert.equal(parsed.display,'standalone')
        assert.deepEqual((await session.send('Page.getInstallabilityErrors')).installabilityErrors,[])
        for (const size of [192,512]) {
          const icon = parsed.icons.find(row=>row.sizes===size+'x'+size)
          assert.ok(icon)
          const resp = await context.request.get(new URL(icon.src,result.url).href)
          assert.equal(resp.status(),200)
          const bytes = await resp.body()
          assert.equal(bytes.subarray(1, 4).toString(),'PNG')
          assert.equal(bytes.readUInt32BE(16),size)
          assert.equal(bytes.readUInt32BE(20),size)
        }
      }
      await context.close()
    }
  } finally {
    if (browser) await browser.close()
    server.close()
    await once(server,'close')
  }
})
