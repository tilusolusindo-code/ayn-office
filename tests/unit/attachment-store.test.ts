import {Miniflare,convertV4MiniflareOptions} from 'miniflare'
import { expect,it,vi } from 'vitest'
import { attachmentStore } from '../../apps/api/src/attachment-store'

const env = {
  APP_MODE:'development', ATTACHMENT_PROVIDER:'supabase',
  SUPABASE_PROJECT_REF:'abcdefghijklmnopqrst',SUPABASE_STORAGE_SERVICE_ROLE_KEY:'synthetic-secret',
}
const key = 'archive/938a357d-0e0d-4f44-a1c6-889393883bec'

it('menggunakan API bucket privat dengan unggahan non-upsert dan unduhan terautentikasi',async()=>{
  const request=vi.fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(null,{status:201}))
    .mockResolvedValueOnce(new Response('sintetis'))
    .mockResolvedValueOnce(new Response(null,{status:200}))
    .mockResolvedValueOnce(new Response(null,{status:404}))
  const store=attachmentStore(env,request)!
  await store.put(key,new TextEncoder().encode('sintetis').buffer as ArrayBuffer)
  const downloaded=await store.get(key)
  expect(new TextDecoder().decode(await downloaded!.arrayBuffer())).toBe('sintetis')
  await store.delete(key)
  expect(await store.get(key)).toBeNull()
  const root='https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/'
  expect(request.mock.calls.map(([url,init])=>[url,init?.method,init?.redirect])).toEqual([
    [root+'ayn-office-private/'+key,'POST','manual'],
    [root+'authenticated/ayn-office-private/'+key,'GET','manual'],
    [root+'ayn-office-private','DELETE','manual'],
    [root+'authenticated/ayn-office-private/'+key,'GET','manual'],
  ])
  const uploadHeaders=new Headers(request.mock.calls[0]?.[1]?.headers)
  expect(uploadHeaders.get('x-upsert')).toBe('false')
  expect(uploadHeaders.get('Authorization')).toBe('Bearer synthetic-secret')
  expect(request.mock.calls[2]?.[1]?.body).toBe(JSON.stringify({prefixes:[key]}))
})

it('gagal tertutup untuk produksi, URL tidak sah dan respons yang melampaui batas',async()=>{
  const request=vi.fn<typeof fetch>().mockResolvedValue(new Response(new Uint8Array(5*1024*1024+1)))
  expect(attachmentStore({...env,APP_MODE:'production'},request)).toBeUndefined()
  expect(()=>attachmentStore({...env,SUPABASE_PROJECT_REF:'extern.al/path'},request)).toThrow()
  expect(()=>attachmentStore({...env,SUPABASE_STORAGE_SERVICE_ROLE_KEY:undefined},request)).toThrow()
  const store=attachmentStore(env,request)!
  await expect(store.get('../bucket')).rejects.toThrow('Invalid attachment key')
  expect(request).not.toHaveBeenCalled()
  await expect(store.get(key)).rejects.toThrow('Invalid attachment size')
})

it('matches the R2 simulator round-trip and missing-object contract',async()=>{
  const runtime = new Miniflare(convertV4MiniflareOptions({
    modules:true,
    script:'export default { fetch() { return new Response(null, { status: 404 }) } }',
    r2Buckets:['TASK_ATTACHMENTS'],
    cf:false,
  }))
  const objects = new Map<string,ArrayBuffer>()
  const bucket = '/storage/v1/object/ayn-office-private'
  const request:typeof fetch = async (target,init)=>{
    const headers = new Headers(init?.headers)
    expect(headers.get('Authorization')).toBe('Bearer synthetic-secret')
    expect(init?.redirect).toBe('manual')
    const path = new URL(String(target)).pathname
    if (init?.method==='POST') {
      expect(headers.get('x-upsert')).toBe('false')
      objects.set(path.slice(bucket.length+1),init.body as ArrayBuffer)
      return new Response(null,{status:201})
    }
    if (init?.method==='DELETE') {
      expect(path).toBe(bucket)
      for (const object of JSON.parse(String(init.body)).prefixes as string[]) objects.delete(object)
      return new Response(null)
    }
    const object = objects.get(path.split('/ayn-office-private/')[1]!)
    return object ? new Response(object) :
      Response.json({statusCode:'404',error:'not_found',code:'NoSuchKey'},{status:400})
  }

  try {
    const r2 = attachmentStore({APP_MODE:'development',TASK_ATTACHMENTS:await runtime.getR2Bucket('TASK_ATTACHMENTS')})!
    const supabase = attachmentStore(env,request)!
    for (const store of [r2,supabase]) {
      for (const objectKey of [key,key.replace('archive/','finance/'),key.replace('archive/','')]) {
        const bytes = new Uint8Array([0,2,127,128,255])
        expect(await store.get(objectKey)).toBeNull()
        await store.put(objectKey,bytes.buffer)
        const download = await store.get(objectKey)
        expect(download?.size).toBe(bytes.byteLength)
        expect(new Uint8Array(await download!.arrayBuffer())).toEqual(bytes)
        await store.delete(objectKey)
        expect(await store.get(objectKey)).toBeNull()
      }
    }
  } finally {
    await runtime.dispose()
  }
})

it('still rejects bucket, credential and malformed errors',async()=>{
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({statusCode:'404',code:'NoSuchBucket'},{status:400}))
    .mockResolvedValueOnce(Response.json({statusCode:'401',code:'NoSuchKey'},{status:400}))
    .mockResolvedValueOnce(new Response('unparseable',{status:400}))
    .mockResolvedValueOnce(new Response(null,{status:403}))
  const store = attachmentStore(env,request)!
  for (let index=0;index<4;index++) {
    await expect(store.get(key)).rejects.toThrow('Supabase attachment download failed')
  }
})

it('uses a rotatable Supabase secret in the apikey header and rejects a publishable key',async()=>{
  const request=vi.fn<typeof fetch>().mockResolvedValue(new Response('fixture'))
  expect(()=>attachmentStore({...env,SUPABASE_STORAGE_SECRET_KEY:'sb_publishable_fixture'},request)).toThrow()
  const store=attachmentStore({...env,SUPABASE_STORAGE_SECRET_KEY:'sb_secret_fixture'},request)!
  expect(await store.get(key)).toMatchObject({size:7})
  const headers=new Headers(request.mock.calls[0]?.[1]?.headers)
  expect(headers.get('apikey')).toBe('sb_secret_fixture')
  expect(headers.has('Authorization')).toBe(false)
})

it('never follows redirects with the Storage credential',async()=>{
  const request = vi.fn<typeof fetch>().mockResolvedValue(
    new Response(null,{status:307,headers:{Location:'https://other.example.invalid/'}}),
  )
  const store = attachmentStore(env,request)!
  await expect(store.put(key,new ArrayBuffer(1))).rejects.toMatchObject({operation:'upload',status:307})
  expect(request).toHaveBeenCalledOnce()
  expect(request.mock.calls[0]?.[1]?.redirect).toBe('manual')
})
