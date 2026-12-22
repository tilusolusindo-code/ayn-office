import assert from 'node:assert/strict'
import {mkdir,mkdtemp,rm,symlink,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import test from 'node:test'
import {verifyApprovalRehearsalExcluded} from './approval-rehearsal-boundary.mjs'

async function build(t) {
  const root=await mkdtemp(join(tmpdir(),'ayn-rehearsal-boundary-'))
  t.after(()=>rm(root,{force:true,recursive:true}))
  for(const directory of ['assets/assets','bundle/assets'])await mkdir(join(root,directory),{recursive:true})
  for(const file of ['assets/index.html','assets/assets/index.js','bundle/index.js','bundle/assets/pdf.js'])
    await writeFile(join(root,file),'normal artifact')
  return root
}

test('accepts deployable HTML and both browser and worker JavaScript without rehearsal code',async t=>{
  assert.deepEqual(await verifyApprovalRehearsalExcluded(await build(t)),{scanned:4})
})
test('rejects both a marked HTML opt-in and any copied rehearsal module',async t=>{
  const root=await build(t)
  await writeFile(join(root,'assets/index.html'),'ayn-local-approval-follow-up')
  await assert.rejects(()=>verifyApprovalRehearsalExcluded(root),/Unexpected approval rehearsal/)
  await writeFile(join(root,'assets/index.html'),'normal artifact')
  await writeFile(join(root,'assets/assets/fixture-approval-task-form-A.js'),'normal artifact')
  await assert.rejects(()=>verifyApprovalRehearsalExcluded(root),/Unexpected approval rehearsal/)
})
test('rejects rehearsal endpoint bytes in regular-named browser and worker chunks',async t=>{
  const root=await build(t)
  for(const file of ['assets/assets/index.js','bundle/index.js','bundle/assets/pdf.js']){
    const path=join(root,file)
    await writeFile(path,'fixture-task-follow-up')
    await assert.rejects(()=>verifyApprovalRehearsalExcluded(root),/Unexpected approval rehearsal/)
    await writeFile(path,'normal artifact')
  }
})
test('a symbolic link is not a built JavaScript asset',async t=>{
  const root=await build(t)
  await symlink(join(root,'bundle/index.js'),join(root,'assets/assets/not-built.js'))
  await assert.rejects(()=>verifyApprovalRehearsalExcluded(root),/Unexpected approval rehearsal/)
})

test('an unexpected browser subdirectory cannot hide the rehearsal entry point',async t=>{
  const root=await build(t)
  const path=join(root,'assets','static','extra')
  await mkdir(path,{recursive:true})
  await writeFile(join(path,'index.html'),'ayn-local-approval-follow-up')
  await assert.rejects(()=>verifyApprovalRehearsalExcluded(root),/Unexpected approval rehearsal/)
})

test('rejects the Calendar series rehearsal marker and chunk in deployable output',async t=>{
  const root=await build(t)
  await writeFile(join(root,'assets/index.html'),'ayn-local-google-series')
  await assert.rejects(()=>verifyApprovalRehearsalExcluded(root),/Unexpected approval rehearsal/)
  await writeFile(join(root,'assets/index.html'),'normal artifact')
  await writeFile(join(root,'assets/assets/google-series-import-A.js'),'normal artifact')
  await assert.rejects(()=>verifyApprovalRehearsalExcluded(root),/Unexpected approval rehearsal/)
})
