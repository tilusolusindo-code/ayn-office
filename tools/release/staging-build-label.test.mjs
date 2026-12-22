import {test} from 'node:test'
import assert from 'node:assert/strict'
import {stampStagingBuild} from './staging-build-label.mjs'
test('stamps only a full source SHA on a unique HTML marker',()=>{
  const sha='a'.repeat(40),html='<head><meta name="ayn-staging-build" content="" /></head>'
  assert.equal(stampStagingBuild(html,sha),html.replace('content=""','content="'+sha+'"'))
  assert.throws(()=>stampStagingBuild(html,sha.slice(0,7)))
  assert.throws(()=>stampStagingBuild(html+html,sha))
  assert.throws(()=>stampStagingBuild('<head></head>',sha))
})
