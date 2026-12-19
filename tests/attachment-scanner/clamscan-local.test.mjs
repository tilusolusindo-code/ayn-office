import { Buffer } from 'node:buffer'
import process from 'node:process'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, isAbsolute } from 'node:path'
import { scanLocalAttachment } from '../../tools/attachment-scanner/clamscan-local.mjs'

const testCanary = Buffer.from('AYN PRIVATE SYNTHETIC SCAN FIXTURE\n')
const testDocument = Buffer.from('AYN synthetic normal document\n')
// Password-protected ZIP containing only "Synthetic fixture only".
const encryptedFixture = Buffer.from(
  'UEsDBAoACQAAAG0tlF3VNnfNIwAAABcAAAAIAAAAbm90ZS50eHQM6TENtTEfR8b72oIPo7ZXJvKiWGXxEf6zP7HbLZ11Hva6gVBLBwjVNnfNIwAAABcAAABQSwECHgMKAAkAAABtLZRd1TZ3zSMAAAAXAAAACAAAAAAAAAABAAAApIEAAAAAbm90ZS50eHRQSwUGAAAAAAEAAQA2AAAAWQAAAAAA',
  'base64',
)

test('rejects ambiguous engine exit, warnings, large output and timeout', async()=>{
  const dir=await mkdtemp(join(tmpdir(),'ayn-scan-'))
  const run=async (body,timeoutMs=2500)=>{
    const clamscan=join(dir,'fake-engine')
    await writeFile(clamscan,'#!/bin/sh\n/bin/cat >/dev/null\n'+body+'\n',{mode:0o700})
    return scanLocalAttachment(testDocument,{clamscan,database:dir,timeoutMs})
  }
  try {
    for (const body of [
      'exit 0',
      'printf "stdin: OK\\n\\n"',
      'printf "stdin: OK\\n"; printf "warning\\n" >&2',
      'printf "stdin: OK\\n"; exit 2',
      'printf "%03000d" 1',
    ]) await assert.rejects(run(body),/unavailable/)
    await assert.rejects(run('exec /bin/sleep 3',70),/unavailable/)
    assert.equal(await run('printf "stdin: OK\\n"'),'clean')
    assert.equal(await run('printf "stdin: Synthetic FOUND\\n"; exit 1'),'blocked')
    await assert.rejects(scanLocalAttachment(new Uint8Array(5*1024*1024+1),{clamscan:'/bin/false',database:dir}),
      /Invalid local attachment scan/)
  } finally {
    await rm(dir,{recursive:true,force:true})
  }
})

const clamscan = process.env.AYN_TEST_LOCAL_CLAMSCAN_BIN
test('native ClamAV scans the exact disposable bytes with a harmless signature', {skip:!clamscan},async()=>{
  assert.ok(isAbsolute(clamscan))
  const database=await mkdtemp(join(tmpdir(),'ayn-scan-signature-'))
  try {
    // Deliberately not a production signature DB.
    await writeFile(join(database,'fixture.ndb'),'AYN.Local.Synthetic.Canary:0:*:'+testCanary.toString('hex')+'\n')
    assert.equal(await scanLocalAttachment(testDocument,{clamscan,database}),'clean')
    assert.equal(await scanLocalAttachment(testCanary,{clamscan,database}),'blocked')
    assert.equal(await scanLocalAttachment(encryptedFixture,{clamscan,database}),'blocked')
  } finally {
    await rm(database,{recursive:true,force:true})
  }
})
