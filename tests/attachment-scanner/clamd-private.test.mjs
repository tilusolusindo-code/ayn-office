import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { setTimeout as delay } from 'node:timers/promises'
import test from 'node:test'
import {
  createPrivateScanHandler,
  hasFreshClamdDefinitions,
  loopbackClamd,
} from '../../tools/attachment-scanner/clamd-private.mjs'

const bearer='local-synthetic-auth-token-'.padEnd(66,'a')
const fixture=Buffer.from('synthetic file only')
const canary=Buffer.from('AYN harmless fixture canary test marker')
const nonce=randomUUID()
const scanRequest=(header={},bytes=fixture,p='/v1/scan')=>new globalThis.Request('http://127.0.0.1'+p,{
 method:'POST',body:bytes,headers:{Authorization:'Bearer '+bearer,'X-AYN-Scan-Nonce':nonce,'Content-Type':'application/octet-stream',...header},
})

test('accepts only recently loaded definitions from the approved daemon build',()=>{
 const at=Date.parse('2026-12-20T05:00:00Z')
 assert.equal(hasFreshClamdDefinitions('ClamAV 1.4.6/27890/Sat Dec 19 23:13:54 2026','1.4.6',at),true)
 for(const value of ['ClamAV 1.4.6','ClamAV 1.4.7/27890/Sat Dec 19 23:13:54 2026',
   'ClamAV 1.4.6/27890/Tue Dec 15 23:13:54 2026','ClamAV 1.4.6/27890/Sun Dec 20 23:13:54 2026',
   'ClamAV 1.4.6/27890/Sat Dec 19 23:13:54 2026-extra']){
  assert.equal(hasFreshClamdDefinitions(value,'1.4.6',at),false)
 }
})

test('auth, exact route, byte limit and scanner health fail closed before returning a verdict',async()=>{
 let scans=0
 let readiness=false
 const handler=createPrivateScanHandler({token:bearer,engine:{
  ready:async()=>readiness,
  scan:async()=>{scans++;return 'clean'},
 }})
 assert.equal((await handler(scanRequest({Authorization:'Bearer wrong'}))).status,401)
 assert.equal((await handler(scanRequest({},fixture,'/elsewhere'))).status,404)
 assert.equal((await handler(scanRequest({'Content-Encoding':'gzip'}))).status,400)
 assert.equal((await handler(scanRequest({'Content-Length':'5242881'}))).status,413)
 assert.equal((await handler(scanRequest())).status,503)
 assert.equal(scans,0)
 readiness=true
 assert.equal((await handler(scanRequest({'Content-Length':'1234'}))).status,413)
 assert.equal(scans,0)
 const result=await handler(scanRequest())
 assert.equal(result.status,200)
 assert.equal(result.headers.get('cache-control'),'no-store')
 assert.deepEqual(await result.json(),{protocol:1,verdict:'clean',nonce,
   sha256:createHash('sha256').update(fixture).digest('hex'),size:fixture.length})
 assert.equal(scans,1)
})

test('parallel requests are bounded; unexpected or aborted scans cannot issue clean evidence',async()=>{
 let entered
 let release
 const started = new Promise(r=>{entered=r})
 const hold = new Promise(r=>{release=r})
 let response='clean'
 const handler=createPrivateScanHandler({token:bearer,maxInFlight:1,engine:{
  ready:async()=>true,
  scan:async()=>{entered();await hold;return response},
 }})
 const first=handler(scanRequest())
 await started
 assert.equal((await handler(scanRequest())).status,503)
 release()
 assert.equal((await first).status,200)
 response='unknown'
 assert.equal((await handler(scanRequest())).status,503)
 const abort=new globalThis.AbortController()
 abort.abort()
 assert.equal((await handler(new globalThis.Request(scanRequest(),{signal:abort.signal}))).status,503)
})

const native=process.env.AYN_TEST_NATIVE_CLAMD
test('native local clamd blocks synthetic canary, refuses unsigned-only fixture readiness', {skip:!native,timeout:15_000},async()=>{
 const sandbox=await mkdtemp(join(tmpdir(),'ayn-private-clamd-'))
 const db=join(sandbox,'db')
 const config=join(sandbox,'clamd.conf')
 const reserve=createServer()
 reserve.listen(0,'127.0.0.1')
 await once(reserve,'listening')
 const port=reserve.address().port
 const closed=once(reserve,'close')
 reserve.close()
 await closed
 let child,exited
 try {
  await mkdir(db)
  await writeFile(join(db,'fixture.ndb'),'AYN.Local.Synthetic.Canary:0:*:'+canary.toString('hex')+'\n')
  await writeFile(config,['Foreground yes','DatabaseDirectory '+db,'TCPAddr 127.0.0.1','TCPSocket '+port,
    'StreamMaxLength 5M','MaxFileSize 5M','MaxScanSize 20M','ReadTimeout 4',
    'AlertExceedsMax yes','AlertEncrypted yes','MaxThreads 2','MaxQueue 4','MaxScanTime 2500'].join('\n')+'\n')
  child=spawn(native,['--config-file='+config],{stdio:['ignore','ignore','pipe']})
  exited=once(child,'close')
  let detail=''
  child.stderr.setEncoding('utf8').on('data',x=>{detail=(detail+x).slice(-1700)})
  const engine=loopbackClamd({port,expectedEngine:'1.4.6'})
  let clean
  for(let i=0;i<60&&child.exitCode===null;i++){
   try{clean=await engine.scan(fixture,globalThis.AbortSignal.timeout(200));break}catch{await delay(60)}
  }
  assert.equal(clean,'clean',detail)
  assert.equal(await engine.scan(canary,globalThis.AbortSignal.timeout(1500)),'infected')
  assert.equal(await engine.ready(globalThis.AbortSignal.timeout(1500)),false)
  const handler=createPrivateScanHandler({token:bearer,engine})
  assert.equal((await handler(scanRequest())).status,503)
 } finally {
  if(child){child.kill('SIGTERM');await exited}
  await rm(sandbox,{recursive:true,force:true})
 }
})
