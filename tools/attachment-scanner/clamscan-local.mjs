import { Buffer } from 'node:buffer'
import { clearTimeout, setTimeout } from 'node:timers'
import { spawn } from 'node:child_process'
import { isAbsolute } from 'node:path'

const maxFileBytes = 5 * 1024 * 1024
const maxOutputBytes = 2048
const cleanOutputs = new Set(['stdin: OK\n','stdin: OK\r\n'])

/**
 * Runs the native scanner offline on bounded bytes in an operator-controlled
 * environment. This is a local rehearsal tool, not a Worker upload binding.
 * The caller must independently verify the binary and signature freshness.
 */
export function scanLocalAttachment(bytes, {clamscan, database, timeoutMs = 3000} = {}) {
  if (![clamscan,database].every(path=>typeof path==='string' && isAbsolute(path) && !path.includes('\0')) ||
      !(bytes instanceof Uint8Array) || bytes.byteLength<1 || bytes.byteLength>maxFileBytes ||
      !Number.isInteger(timeoutMs) || timeoutMs<1 || timeoutMs>4000) {
    return Promise.reject(new Error('Invalid local attachment scan parameters'))
  }
  const snapshot=Buffer.from(bytes)
  return new Promise((resolve,reject)=>{
    const child=spawn(clamscan,[
      '--database='+database,'--no-summary','--stdout',
      '--alert-encrypted=yes','--alert-exceeds-max=yes','--max-filesize=5M','--max-scansize=20M','-',
    ],{shell:false,stdio:['pipe','pipe','pipe'],env:{LANG:'C',LC_ALL:'C'}})
    let total=0
    let done=false
    const chunks=[]
    const finish=(result)=>{
      if (done) return
      done=true
      clearTimeout(timer)
      if (result) resolve(result)
      else {
        child.kill('SIGKILL')
        reject(new Error('Local attachment scan unavailable or incomplete'))
      }
    }
    const timer=setTimeout(()=>finish(),timeoutMs)
    child.once('error',()=>finish())
    child.stdin.once('error',()=>finish())
    child.stdout.on('data',chunk=>{
      if (done) return
      total+=chunk.length
      if (total>maxOutputBytes) finish()
      else chunks.push(chunk)
    })
    // Even exit 0 cannot pass after an engine/DB warning or incomplete scan.
    child.stderr.on('data',()=>finish())
    child.once('close',(code,signal)=>{
      if (done) return
      if (signal) finish()
      else if (code===1) finish('blocked')
      else if (code===0 && cleanOutputs.has(Buffer.concat(chunks,total).toString('latin1'))) finish('clean')
      else finish()
    })
    child.stdin.end(snapshot)
  })
}
