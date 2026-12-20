import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import { Buffer } from 'node:buffer'
import test from 'node:test'
import { staticUploadEntry,staticUploadPart } from './static-mime-upload.mjs'

test('fresh MIME-keyed uploads declare browser-compatible types and preserve bytes',async()=>{
  const sample=Buffer.from('synthetic fixture')
  const oldHash=createHash('sha256').update(sample).digest('hex').slice(0,32)
  const paths={'/index.html':'text/html','/assets/app-a1.js':'application/javascript','/assets/app-a1.css':'text/css',
    '/sw.js':'application/javascript','/manifest.webmanifest':'application/manifest+json',
    '/brand/signature.webp':'image/webp','/icons/ayn-192.png':'image/png'}
  for(const [path,mime] of Object.entries(paths)){
    const entry=staticUploadEntry(path,sample)
    const form=new globalThis.FormData()
    form.append(entry.hash,staticUploadPart(entry),entry.hash)
    const decoded=await new globalThis.Response(form).formData()
    const part=decoded.get(entry.hash)
    assert.equal(part.type,mime)
    assert.deepEqual(Buffer.from(await part.text(),'base64'),sample)
    assert.equal(entry.size,sample.length)
    assert.notEqual(entry.hash,oldHash)
  }
  assert.notEqual(staticUploadEntry('/index.html',sample).hash,staticUploadEntry('/sw.js',sample).hash)
})

test('rejects unknown extensions and control files rather than uploading as generic binary',()=>{
  for(const path of ['/_headers','/docs/data.bin','/../from-somewhere.js','/assets/empty.svg']){
    assert.throws(()=>staticUploadEntry(path,Buffer.from(path.endsWith('.svg')?'':'sample')))
  }
})
