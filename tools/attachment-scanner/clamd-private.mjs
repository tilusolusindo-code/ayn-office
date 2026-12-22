import { Buffer } from 'node:buffer'
import { createHash, timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'
import { createConnection } from 'node:net'
import { resolve } from 'node:path'
import process from 'node:process'
import { Readable } from 'node:stream'
import { clearTimeout, setTimeout } from 'node:timers'
import { fileURLToPath, URL } from 'node:url'

const maxBytes = 5 * 1024 * 1024
const maxReplyBytes = 512
const budgetMs = 4000
const loopback = '127.0.0.1'
const hexUuidV4 = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
const tokenPattern = /^[A-Za-z0-9_-]{43,128}$/

const deadlineFailed = () => new Error('Scanner unavailable')

function clamd(port, command, bytes, signal) {
  if (!Number.isInteger(port) || port < 1024 || port > 65535 || signal.aborted) {
    return Promise.reject(deadlineFailed())
  }
  return new Promise((ok,fail)=>{
    const socket = createConnection({host:loopback,port})
    const received = []
    let length = 0
    let completed = false
    const done = (value) => {
      if (completed) return
      completed = true
      signal.removeEventListener('abort',abort)
      socket.destroy()
      if (typeof value === 'string') ok(value)
      else fail(deadlineFailed())
    }
    const abort = () => done()
    signal.addEventListener('abort',abort,{once:true})
    socket.once('connect',()=>{
      socket.write('z'+command+'\0')
      if (!bytes) return
      for (let i=0;i<bytes.length;i+=65536) {
        const chunk=bytes.subarray(i,i+65536)
        const n=Buffer.alloc(4)
        n.writeUInt32BE(chunk.length)
        socket.write(n)
        socket.write(chunk)
      }
      socket.write(Buffer.alloc(4))
    })
    socket.on('data',chunk=>{
      if (completed) return
      length+=chunk.length
      if (length > maxReplyBytes) return done()
      received.push(chunk)
    })
    socket.once('end',()=>{
      if (completed) return
      const output=Buffer.concat(received,length)
      if (output.length===0||output.indexOf(0)!==output.length-1) return done()
      done(output.subarray(0,-1).toString('latin1'))
    })
    socket.once('error',abort)
    socket.once('close',abort)
  })
}

export function hasFreshClamdDefinitions(value,expectedEngine,nowMs=Date.now()) {
  // clamd must run in UTC. A daemon using only a custom test signature has
  // no production DB generation/date and cannot satisfy this check.
  const match=/^ClamAV ([0-9]+\.[0-9]+\.[0-9]+)\/([1-9][0-9]*)\/((?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) +[0-9]{1,2} [0-9]{2}:[0-9]{2}:[0-9]{2} [0-9]{4})$/.exec(value)
  if (!match || match[1]!==expectedEngine) return false
  const issued=Date.parse(match[3]+' UTC')
  return Number.isFinite(issued) && issued<=nowMs && nowMs-issued<=48*3600*1000
}

export function loopbackClamd({port,expectedEngine}) {
  if (!Number.isInteger(port)||port<1024||port>65535||
      typeof expectedEngine!=='string'||!/^\d+\.\d+\.\d+$/.test(expectedEngine)) throw deadlineFailed()
  return {
    async ready(signal) {
      return hasFreshClamdDefinitions(await clamd(port,'VERSION',null,signal),expectedEngine)
    },
    async scan(bytes,signal) {
      if (!(bytes instanceof Uint8Array)||bytes.length<1||bytes.length>maxBytes) throw deadlineFailed()
      const reply=await clamd(port,'INSTREAM',bytes,signal)
      if (reply==='stream: OK') return 'clean'
      if (reply.startsWith('stream: ') && reply.endsWith(' FOUND') && /^[\x20-\x7e]+$/.test(reply)) return 'infected'
      throw deadlineFailed()
    },
  }
}

function answer(status,data) {
  return globalThis.Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}})
}
const deny = status => answer(status,{error:'scan unavailable'})

async function readBounded(body,signal,declared) {
  const source=body.getReader()
  const cancel=()=>{void source.cancel().catch(()=>{})}
  signal.addEventListener('abort',cancel,{once:true})
  const bytes=[]
  let size=0
  try {
    for (;;) {
      if (signal.aborted) throw deadlineFailed()
      const {done,value}=await source.read()
      if (done) break
      size+=value.byteLength
      if(size>maxBytes || (declared!==null && size>declared)) {
        cancel()
        return null
      }
      bytes.push(Buffer.from(value))
    }
    if(signal.aborted)throw deadlineFailed()
    if (!size || (declared!==null && size!==declared)) return null
    return Buffer.concat(bytes,size)
  } finally {
    signal.removeEventListener('abort',cancel)
    source.releaseLock()
  }
}

export function createPrivateScanHandler({token,engine,maxInFlight=2}) {
  if (typeof token!=='string'||(!tokenPattern.test(token)||token.trim()!==token)||!engine||
    typeof engine.ready!=='function'||typeof engine.scan!=='function'||
    !Number.isInteger(maxInFlight)||maxInFlight<1||maxInFlight>2) throw deadlineFailed()
  const expected=Buffer.from('Bearer '+token)
  let running=0
  return async request=>{
    const url=new URL(request.url)
    if (request.method!=='POST'||url.pathname!=='/v1/scan'||url.search) return deny(404)
    const presented=Buffer.from(request.headers.get('authorization')??'')
    if (presented.length!==expected.length||!timingSafeEqual(presented,expected)) return deny(401)
    const nonce=request.headers.get('X-AYN-Scan-Nonce')
    if (nonce?.length!==36||!hexUuidV4.test(nonce)||request.headers.get('Content-Type')!=='application/octet-stream'||
        request.headers.has('Content-Encoding')||!request.body) return deny(400)
    const n=request.headers.get('Content-Length')
    if (n!==null&&!/^[1-9][0-9]{0,6}$/.test(n))return deny(400)
    if (n!==null&&Number(n)>maxBytes)return deny(413)
    if (running>=maxInFlight)return deny(503)
    running++
    const controller=new globalThis.AbortController()
    const abort=()=>controller.abort()
    request.signal.addEventListener('abort',abort,{once:true})
    if (request.signal.aborted)abort()
    const timeout=setTimeout(abort,budgetMs)
    try {
      if (controller.signal.aborted || await engine.ready(controller.signal)!==true) return deny(503)
      const bytes=await readBounded(request.body,controller.signal,n===null?null:Number(n))
      if(!bytes)return deny(413)
      const sha256=createHash('sha256').update(bytes).digest('hex')
      const verdict=await engine.scan(bytes,controller.signal)
      if(controller.signal.aborted||!['clean','infected'].includes(verdict))return deny(503)
      return answer(200,{protocol:1,verdict,nonce,sha256,size:bytes.length})
    } catch {
      return deny(503)
    } finally {
      clearTimeout(timeout)
      request.signal.removeEventListener('abort',abort)
      running--
    }
  }
}

export function listenPrivateScanner({port,daemonPort,expectedEngine,token}) {
  if(!Number.isInteger(port)||port<1024||port>65535||port===daemonPort)throw deadlineFailed()
  const handle=createPrivateScanHandler({token,engine:loopbackClamd({port:daemonPort,expectedEngine})})
  const server=createServer({headersTimeout:5000,requestTimeout:6000,maxHeaderSize:8192},async (req,res)=>{
    const controller=new globalThis.AbortController()
    res.once('close',()=>controller.abort())
    try {
      const response=await handle(new globalThis.Request('http://127.0.0.1'+req.url,{
        method:req.method,headers:req.headers,
        ...(req.method==='POST'?{body:Readable.toWeb(req),duplex:'half'}:{}),
        signal:controller.signal,
      }))
      if(!res.destroyed) {
        res.writeHead(response.status,{...Object.fromEntries(response.headers),Connection:'close'})
        res.end(await response.text())
      }
    } catch {
      if(!res.destroyed && !res.headersSent)res.writeHead(503,{'Cache-Control':'no-store',Connection:'close'}).end()
    }
  })
  server.maxConnections=8
  return server.listen(port,loopback)
}

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const server=listenPrivateScanner({
    port:Number(process.env.AYN_SCAN_GATEWAY_PORT),
    daemonPort:Number(process.env.AYN_SCAN_CLAMD_PORT),
    expectedEngine:process.env.AYN_SCAN_APPROVED_ENGINE,
    token:process.env.AYN_SCAN_GATEWAY_TOKEN,
  })
  for(const exit of ['SIGINT','SIGTERM'])process.once(exit,()=>{server.close()})
}
