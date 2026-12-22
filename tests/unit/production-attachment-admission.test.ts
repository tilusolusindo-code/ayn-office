import { expect, it, vi } from 'vitest'
import { productionAttachmentAdmission } from '../../apps/api/src/production-attachment-admission'
import { attachmentDigest } from '../../apps/api/src/private-file'

const key='archive/01010101-0202-0303-0404-050505050505'
const fixture=()=>new TextEncoder().encode('synthetic text only').buffer
const scan=async(request: Request, extras?:Record<string,unknown>)=>{
  const tested=await request.arrayBuffer()
  return Response.json({protocol:1,verdict:'clean',nonce:request.headers.get('X-AYN-Scan-Nonce'),
    sha256:await attachmentDigest(tested),size:tested.byteLength,...extras})
}

function harness() {
  const storage={put:vi.fn(async()=>{}),delete:vi.fn(async()=>{})}
  const scanner={fetch:vi.fn(async(request:Request)=>scan(request))}
  const ledger={
    reserve:vi.fn(async()=>'reserved' as 'reserved'|'limited'),
    registerClean:vi.fn(async()=>'registered' as 'registered'|'blocked'),
  }
  return {storage,scanner,ledger,admission:productionAttachmentAdmission(storage,scanner,ledger)}
}

it('reserves shared capacity and records clean provenance before storing the identical bytes',async()=>{
  const {storage,scanner,ledger,admission}=harness()
  const bytes=fixture()
  const verified=await attachmentDigest(bytes)
  scanner.fetch.mockImplementationOnce(async request=>{
    new Uint8Array(bytes).fill(0)
    expect(request.redirect).toBe('error')
    expect([...request.headers.keys()].sort()).toEqual(['content-type','x-ayn-scan-nonce'])
    return scan(request)
  })
  await admission.put(key,bytes)
  expect(ledger.reserve).toHaveBeenCalledExactlyOnceWith(bytes.byteLength)
  expect(ledger.registerClean).toHaveBeenCalledExactlyOnceWith({objectKey:key,sha256:verified,size:bytes.byteLength})
  expect(storage.put).toHaveBeenCalledExactlyOnceWith(key,fixture())
  expect(ledger.reserve.mock.invocationCallOrder[0]).toBeLessThan(scanner.fetch.mock.invocationCallOrder[0]!)
  expect(ledger.registerClean.mock.invocationCallOrder[0]).toBeLessThan(storage.put.mock.invocationCallOrder[0]!)
})

it('blocks invalid and over-limit requests without scanning or touching storage',async()=>{
  const {storage,scanner,ledger,admission}=harness()
  await expect(admission.put('bad-key',fixture())).rejects.toMatchObject({reason:'invalid'})
  await expect(admission.put(key,new ArrayBuffer(5*1024*1024+1))).rejects.toMatchObject({reason:'invalid'})
  ledger.reserve.mockResolvedValueOnce('limited')
  await expect(admission.put(key,fixture())).rejects.toMatchObject({reason:'limited'})
  ledger.reserve.mockRejectedValueOnce(new Error('quota unavailable'))
  await expect(admission.put(key,fixture())).rejects.toMatchObject({reason:'limited'})
  expect(scanner.fetch).not.toHaveBeenCalled()
  expect(storage.put).not.toHaveBeenCalled()
})

it('rejects infected, opaque, oversized and mismatched scanner responses without writing or forwarding cleanup',async()=>{
  const {storage,scanner,ledger,admission}=harness()
  const block=async()=>{
    await expect(admission.put(key,fixture())).rejects.toThrow('Attachment admission rejected')
    await admission.delete(key)
  }
  scanner.fetch.mockImplementationOnce(request=>scan(request,{verdict:'infected'}))
  await block()
  scanner.fetch.mockImplementationOnce(request=>scan(request,{nonce:'different'}))
  await block()
  scanner.fetch.mockImplementationOnce(request=>scan(request,{sha256:'different'}))
  await block()
  scanner.fetch.mockResolvedValueOnce(Response.json({data:'x'.repeat(513)}))
  await block()
  scanner.fetch.mockResolvedValueOnce(Response.redirect('https://other.example.invalid'))
  await block()
  scanner.fetch.mockRejectedValueOnce(new Error('scanner unavailable'))
  await block()
  expect(ledger.registerClean).not.toHaveBeenCalled()
  expect(storage.put).not.toHaveBeenCalled()
  expect(storage.delete).not.toHaveBeenCalled()
})

it('rejects unrecorded provenance and never forwards cleanup on an uncertain commit',async()=>{
  const {storage,ledger,admission}=harness()
  ledger.registerClean.mockResolvedValueOnce('blocked')
  await expect(admission.put(key,fixture())).rejects.toMatchObject({reason:'unavailable'})
  await admission.delete(key)
  expect(storage.delete).not.toHaveBeenCalled()
  storage.put.mockRejectedValueOnce(new Error('unknown write'))
  await expect(admission.put(key,fixture())).rejects.toThrow('unknown write')
  await admission.delete(key)
  expect(storage.delete).not.toHaveBeenCalled()
  await admission.put(key,fixture())
  await admission.delete(key)
  expect(storage.delete).not.toHaveBeenCalled()
})

it('a hung scanner times out and never writes private storage',async()=>{
  const {scanner,storage,admission}=harness()
  vi.useFakeTimers()
  try {
    scanner.fetch.mockImplementationOnce(async()=>new Promise(()=>{}))
    const rejection=expect(admission.put(key,fixture())).rejects.toMatchObject({reason:'unavailable'})
    await vi.waitFor(()=>expect(scanner.fetch).toHaveBeenCalled())
    await vi.advanceTimersByTimeAsync(5_000)
    await rejection
    expect(storage.put).not.toHaveBeenCalled()
  } finally {vi.useRealTimers()}
})
