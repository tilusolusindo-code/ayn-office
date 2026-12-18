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
    [root+'ayn-office-private/'+key,'POST','error'],
    [root+'authenticated/ayn-office-private/'+key,'GET','error'],
    [root+'ayn-office-private','DELETE','error'],
    [root+'authenticated/ayn-office-private/'+key,'GET','error'],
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
