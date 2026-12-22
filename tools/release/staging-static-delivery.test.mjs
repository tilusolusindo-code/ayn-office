import test from 'node:test'
import assert from 'node:assert/strict'
import { wrapStagingAssets } from './staging-static-delivery.mjs'

const origin='https://ayn-office-staging.example.invalid'
const manifest=['/index.html','/assets/app-unit.js','/sw.js','/manifest.webmanifest']
const incorrect={'content-type':'application/octet-stream','content-disposition':'attachment', 'content-security-policy':"default-src 'self'",'cache-control':'no-store','x-content-type-options':'nosniff'}
const own=async (url,{status=200,given=incorrect,request}={})=>{
  const handler=wrapStagingAssets({fetch:async req=>new globalThis.Response(req.method==='HEAD'||status===302?null:'fixture',{status,headers:given})},manifest,origin)
  return handler.fetch(new globalThis.Request(url,request),{}, {})
}
test('serves root HTML and typed assets inline without dropping security headers',async()=>{
  for(const [path,mime] of Object.entries({'/':'text/html; charset=utf-8','/index.html':'text/html; charset=utf-8','/assets/app-unit.js':'application/javascript; charset=utf-8','/manifest.webmanifest':'application/manifest+json','/sw.js':'application/javascript; charset=utf-8'})){
    const r=await own(origin+path)
    assert.equal(r.headers.get('content-type'),mime)
    assert.equal(r.headers.has('content-disposition'),false)
    assert.equal(r.headers.get('content-security-policy'),"default-src 'self'")
    assert.equal(r.headers.get('x-content-type-options'),'nosniff')
    assert.equal(r.headers.get('cache-control'),'no-store')
    assert.equal(await r.text(),'fixture')
  }
  const head=await own(origin+'/',{request:{method:'HEAD'}})
  assert.equal(head.headers.get('content-type'),'text/html; charset=utf-8')
  assert.equal(await head.text(),'')
})
test('leaves authentication, API documents, missing assets and alternate origins unchanged',async()=>{
  for(const u of [origin+'/api/v1/document',origin+'/assets/not-in-manifest.js','https://different.example.invalid/']){
    const r=await own(u)
    assert.equal(r.headers.get('content-disposition'),'attachment')
  }
  for(const status of [302,401,403,404,503]){
    const r=await own(origin+'/',{status})
    assert.equal(r.status,status)
    assert.equal(r.headers.get('content-type'),'application/octet-stream')
  }
  const r=await own(origin+'/assets/app-unit.js',{given:{'content-type':'text/html'}})
  assert.equal(r.headers.get('content-type'),'text/html')
})
