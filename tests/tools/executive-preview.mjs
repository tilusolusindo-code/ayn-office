/* global Headers */
// Codex personal preview only. Uses the real Hono API with a fresh synthetic Miniflare database.
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {registerHooks} from 'node:module'
import {URL} from 'node:url'
import process from 'node:process'
import {Buffer} from 'node:buffer'
import console from 'node:console'

registerHooks({
  resolve(specifier,context,next) {
    try {return next(specifier,context)} catch (error) {
      if (error.code!=='ERR_MODULE_NOT_FOUND'||!specifier.startsWith('.')||/\.[a-z0-9]+$/i.test(specifier)) throw error
      for (const suffix of ['.ts','/index.ts']) {
        try {return next(specifier+suffix,context)} catch (missing) {
          if (missing.code!=='ERR_MODULE_NOT_FOUND') throw missing
        }
      }
      throw error
    }
  },
})
const {startExecutiveFixture}=await import('../support/executive-fixture.ts')
const assets=new URL('../../apps/office/.cloudflare/output/v1/workers/default/assets/',import.meta.url)
await readFile(new URL('index.html',assets))
const fixture=await startExecutiveFixture()
const port=Number(process.argv[2]??3000)
const previewHost=process.env.CODEX_PREVIEW_HOST??process.env.__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS
const types={html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8',
  png:'image/png',webp:'image/webp',webmanifest:'application/manifest+json',svg:'image/svg+xml'}

const app=createServer(async (incoming,outgoing)=>{
  try {
    const host=incoming.headers.host
    const forwarded=incoming.headers['x-forwarded-host']
    const preview=Boolean(previewHost&&(host===previewHost||forwarded===previewHost))
    const origin=preview?'https://'+previewHost:'http://'+host
    const url=new URL(incoming.url??'/',origin)
    if (url.origin!==origin) {outgoing.writeHead(400).end();return}
    outgoing.setHeader('Cache-Control','no-store')
    outgoing.setHeader('X-Robots-Tag','noindex, nofollow')
    outgoing.setHeader('X-Content-Type-Options','nosniff')
    if (url.pathname.startsWith('/api/v1/')) {
      const headers=new Headers()
      for (const name of ['cookie','origin','content-type','accept']) {
        const value=incoming.headers[name]
        if (typeof value==='string') headers.set(name,value)
      }
      const referer=new URL(incoming.headers.referer??origin)
      const subject=referer.origin===origin&&referer.pathname==='/empty'?'ui-empty-owner':'ui-owner'
      headers.set('Cf-Access-Jwt-Assertion',await fixture.assertion(subject))
      const chunks=[]
      let length=0
      if (!['GET','HEAD'].includes(incoming.method)) for await (const chunk of incoming) {
        length+=chunk.length
        if (length>6*1024*1024) {outgoing.writeHead(413).end();return}
        chunks.push(chunk)
      }
      const response=await fixture.app.request(url,{method:incoming.method,headers,body:chunks.length?Buffer.concat(chunks):undefined},fixture.bindings)
      for (const [key,value] of response.headers) outgoing.setHeader(key,value)
      outgoing.writeHead(response.status).end(Buffer.from(await response.arrayBuffer()))
      return
    }
    if (!['GET','HEAD'].includes(incoming.method)) {outgoing.writeHead(405).end();return}
    const path=url.pathname==='/'||url.pathname==='/empty'?'index.html':url.pathname.slice(1)
    if (!/^(?:(?:assets|brand|icons)\/)?[\w.-]+\.(?:html|js|css|png|webp|webmanifest|svg)$/.test(path)) {
      outgoing.writeHead(404).end();return
    }
    const body=await readFile(new URL(path,assets))
    outgoing.setHeader('Referrer-Policy','same-origin')
    outgoing.setHeader('Content-Security-Policy',"default-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; worker-src 'self'")
    outgoing.writeHead(200,{'Content-Type':types[path.split('.').at(-1)]}).end(incoming.method==='HEAD'?undefined:body)
  } catch (error) {
    if (!outgoing.headersSent) outgoing.writeHead(error.code==='ENOENT'?404:503)
    outgoing.end()
  }
})
const bindHost=previewHost&&process.env.AYN_PREVIEW_LOOPBACK_ONLY!=='1'?'0.0.0.0':'127.0.0.1'
app.listen(port,bindHost,()=>console.info('Synthetic executive preview on port '+port))
for (const signal of ['SIGINT','SIGTERM']) process.on(signal,()=>app.close(()=>void fixture.runtime.dispose()))
