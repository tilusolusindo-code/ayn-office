import assert from 'node:assert/strict'
import test from 'node:test'
import { evaluateScannerHost } from '../../tools/attachment-scanner/host-preflight.mjs'

const gib=1024**3
const fixture={
  platform:'linux',arch:'arm64',nodeMajor:24,cpuSlots:1,totalMemoryBytes:8*gib,
  memoryLimitBytes:6*gib,freeSignatureDiskBytes:8*gib,approvedDaemonReady:true,
}
test('passes host prerequisites without claiming availability, cost or private-stage proof',()=>{
  const result=evaluateScannerHost(fixture)
  assert.equal(result.hostPrerequisites,true)
  assert.deepEqual(result.reasons,[])
  assert.deepEqual(result.pending,['UPTIME_AND_INCREMENTAL_COST','PRIVATE_ACCESS_AND_SYNTHETIC_STAGING'])
})
test('container RAM, nearly full disk, unsupported runtime and stale or absent daemon block readiness',()=>{
  for (const [change,reason] of [
    [{memoryLimitBytes:3*gib},'UNDER_4_GIB_EFFECTIVE_RAM'],
    [{freeSignatureDiskBytes:5*gib-1},'UNDER_5_GIB_SIGNATURE_DISK'],
    [{arch:'x32'},'LINUX_ARCH_UNSUPPORTED'],
    [{nodeMajor:22},'NODE24_REQUIRED'],
    [{cpuSlots:0},'NO_CPU_SLOT'],
    [{approvedDaemonReady:undefined},'APPROVED_FRESH_DAEMON_NOT_VERIFIED'],
  ]) {
    const result=evaluateScannerHost({...fixture,...change})
    assert.equal(result.hostPrerequisites,false)
    assert.ok(result.reasons.includes(reason),reason)
  }
})
