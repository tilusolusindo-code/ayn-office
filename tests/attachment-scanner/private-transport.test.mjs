import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { privateAttachmentScannerTransport } from '../../apps/api/src/private-attachment-scanner-transport.ts'

const {Request,Response,Headers}=globalThis
const config = {
 origin:'https://scanner.example.invalid',accessClientId:'testfixture.access',
 accessClientSecret:'A'.repeat(48),scannerToken:'B'.repeat(50),
}
const nonce=randomUUID()
const payload='synthetic attachment'
const request=(url='https://attachment-admission.internal/v1/scan',headers={})=>new Request(url,{
 method:'POST',body:payload,headers:{
  'Content-Type':'application/octet-stream',
  'X-AYN-Scan-Nonce':nonce,Cookie:'session=synthetic',Authorization:'Bearer original-synthetic',
  'X-Workspace':'fixture-private','X-File-Name':'fixture.txt',...headers,
 },
})

test('sends only approved bytes, nonce, and separately configured machine credentials',async()=>{
 const live={...config}
 let calls=0
 const bridge=privateAttachmentScannerTransport(live,async (url,init)=>{
  calls++
  assert.equal(url,config.origin+'/v1/scan')
  assert.equal(init.redirect,'error')
  assert.equal(init.method,'POST')
  assert.deepEqual(Object.fromEntries(new Headers(init.headers)),{
   authorization:'Bearer '+config.scannerToken,'cf-access-client-id':config.accessClientId,
   'cf-access-client-secret':config.accessClientSecret,'content-type':'application/octet-stream','x-ayn-scan-nonce':nonce,
  })
  assert.equal(await new Response(init.body).text(),payload)
  return new Response('{}')
 })
 live.origin='https://different.example.invalid'
 assert.equal((await bridge.fetch(request())).status,200)
 assert.equal(calls,1)
})

test('rejects unexpected destination, redirects, credentials reuse and unapproved input without leaking provider errors',async()=>{
 for(const origin of ['https://site.workers.dev','http://scanner.example.invalid',
   'https://scanner.example.invalid:8443','https://scanner.example.invalid/elsewhere',
   'https://scanner.example.invalid@different.example.invalid']){
  assert.throws(()=>privateAttachmentScannerTransport({...config,origin}),/Invalid private attachment/)
 }
 assert.throws(()=>privateAttachmentScannerTransport({...config,scannerToken:config.accessClientSecret}),/Invalid private attachment/)
 let calls=0
 const bridge=privateAttachmentScannerTransport(config,async()=>{
  calls++
  return Response.redirect('https://foreign.example.invalid/v1/scan',302)
 })
 await assert.rejects(bridge.fetch(request('https://different.example.invalid/v1/scan')),/Invalid private attachment/)
 await assert.rejects(bridge.fetch(request(undefined,{'Content-Encoding':'gzip'})),/Invalid private attachment/)
 assert.equal(calls,0)
 await assert.rejects(bridge.fetch(request()),/^Error: Private attachment scanner unavailable$/)
 assert.equal(calls,1)
 const broken=privateAttachmentScannerTransport(config,async()=>{throw new Error('private upstream failure with credentials')})
 await assert.rejects(broken.fetch(request()),/^Error: Private attachment scanner unavailable$/)
})
