import console from 'node:console'
import { statfs } from 'node:fs/promises'
import { availableParallelism, totalmem } from 'node:os'
import { isAbsolute, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { loopbackClamd } from './clamd-private.mjs'

const gib=1024**3
const byteCount=value=>Number.isSafeInteger(value)&&value>0

export function evaluateScannerHost(evidence) {
  const hard=evidence.memoryLimitBytes
  const total=evidence.totalMemoryBytes
  const effective=byteCount(total)&&byteCount(hard)?Math.min(total,hard):byteCount(total)?total:0
  const reasons=[]
  if(evidence.platform!=='linux'||!['x64','arm64'].includes(evidence.arch)) reasons.push('LINUX_ARCH_UNSUPPORTED')
  if(evidence.nodeMajor!==24) reasons.push('NODE24_REQUIRED')
  if(!Number.isSafeInteger(evidence.cpuSlots)||evidence.cpuSlots<1) reasons.push('NO_CPU_SLOT')
  // 3 GiB is ClamAV's baseline. Reserve at least 4 GiB for this isolated
  // daemon plus gateway and definition reload, before any benchmark.
  if(effective<4*gib) reasons.push('UNDER_4_GIB_EFFECTIVE_RAM')
  if(!byteCount(evidence.freeSignatureDiskBytes)||evidence.freeSignatureDiskBytes<5*gib) reasons.push('UNDER_5_GIB_SIGNATURE_DISK')
  if(evidence.approvedDaemonReady!==true) reasons.push('APPROVED_FRESH_DAEMON_NOT_VERIFIED')
  return {hostPrerequisites:reasons.length===0,reasons,
    pending:['UPTIME_AND_INCREMENTAL_COST','PRIVATE_ACCESS_AND_SYNTHETIC_STAGING']}
}

async function cli() {
  const dir=process.env.AYN_SCAN_SIGNATURE_DIR
  let freeSignatureDiskBytes=0
  let approvedDaemonReady=false
  if(typeof dir==='string'&&isAbsolute(dir)) {
    try {
      const space=await statfs(dir,{bigint:true})
      const free=space.bavail*space.bsize
      freeSignatureDiskBytes=Number(free>BigInt(Number.MAX_SAFE_INTEGER)?BigInt(Number.MAX_SAFE_INTEGER):free)
    } catch { /* A missing directory cannot pass. */ }
  }
  if(process.env.AYN_SCAN_CLAMD_PORT&&process.env.AYN_SCAN_APPROVED_ENGINE) {
    try {
      const engine=loopbackClamd({port:Number(process.env.AYN_SCAN_CLAMD_PORT),expectedEngine:process.env.AYN_SCAN_APPROVED_ENGINE})
      approvedDaemonReady=await engine.ready(globalThis.AbortSignal.timeout(1500))
    } catch { /* Intentionally do not disclose configured host details. */ }
  }
  let cpuSlots=0
  try{cpuSlots=availableParallelism()}catch{ /* Resource visibility unavailable. */ }
  const results=evaluateScannerHost({
    platform:process.platform,arch:process.arch,nodeMajor:Number(process.versions.node.split('.')[0]),
    cpuSlots,totalMemoryBytes:totalmem(),memoryLimitBytes:process.constrainedMemory(),
    freeSignatureDiskBytes,approvedDaemonReady,
  })
  console.log(JSON.stringify(results))
  if(!results.hostPrerequisites)process.exitCode=1
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await cli()
