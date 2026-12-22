import { expect, it, vi } from 'vitest'
import {
  readProductionAttachment,
  type AuthorizedAttachmentRead,
} from '../../apps/api/src/production-attachment-download'
import { attachmentDigest } from '../../apps/api/src/private-file'

const objectId = '01010101-0202-0303-0404-050505050505'
const fixture = () => new TextEncoder().encode('synthetic archived bytes').buffer

async function setup() {
  const raw = fixture()
  const target: AuthorizedAttachmentRead = {
    domain:'archive', workspaceId:'synthetic-office', mandateId:'synthetic-pa',
    objectKey:'archive/'+objectId, sha256:await attachmentDigest(raw), size:raw.byteLength,
  }
  const read = vi.fn(async () => raw)
  const store = {get:vi.fn<() => Promise<{size:number; arrayBuffer():Promise<ArrayBuffer>} | null>>(
    async () => ({size:raw.byteLength, arrayBuffer:read}),
  )}
  const evidence = {
    canReadClean:vi.fn<(input:ReadOnlyTarget)=>Promise<boolean>>(async () => true),
    recordVerifiedRead:vi.fn<(input:ReadOnlyTarget)=>Promise<boolean>>(async () => true),
  }
  return {raw,target,read,store,evidence}
}
type ReadOnlyTarget = Readonly<AuthorizedAttachmentRead>

it('requires scoped committed evidence and durable audit for all three domains', async () => {
  const {target,store,evidence} = await setup()
  for (const [domain,objectKey] of [['archive','archive/'+objectId],['finance','finance/'+objectId],['task',objectId]] as const) {
    const scoped = {...target,domain,objectKey}
    expect(await readProductionAttachment(scoped,store,evidence)).toEqual(fixture())
    expect(evidence.canReadClean).toHaveBeenLastCalledWith(scoped)
    expect(store.get).toHaveBeenLastCalledWith(objectKey)
    expect(evidence.recordVerifiedRead).toHaveBeenLastCalledWith(scoped)
  }
  expect(evidence.canReadClean.mock.invocationCallOrder[0]).toBeLessThan(store.get.mock.invocationCallOrder[0]!)
  expect(store.get.mock.invocationCallOrder[0]).toBeLessThan(evidence.recordVerifiedRead.mock.invocationCallOrder[0]!)
})

it('never fetches storage for invalid scope, unavailable evidence, or an absent clean verdict', async () => {
  const {target,store,evidence} = await setup()
  for (const invalid of [{...target,domain:'finance' as const}, {...target,size:5*1024*1024+1},
    {...target,sha256:'invalid'}, {...target,workspaceId:''}, {...target,mandateId:''}]) {
    expect(await readProductionAttachment(invalid,store,evidence)).toBeNull()
  }
  expect(evidence.canReadClean).not.toHaveBeenCalled()
  evidence.canReadClean.mockResolvedValueOnce(false).mockRejectedValueOnce(new Error('unavailable'))
  for (let i=0;i<2;i++) expect(await readProductionAttachment(target,store,evidence)).toBeNull()
  expect(store.get).not.toHaveBeenCalled()
  expect(evidence.recordVerifiedRead).not.toHaveBeenCalled()
})

it('never audits a successful download when the file is missing, oversized, or corrupt', async () => {
  const {target,store,read,evidence} = await setup()
  store.get.mockResolvedValueOnce(null).mockResolvedValueOnce({size:1, arrayBuffer:read})
  for (let i=0;i<2;i++) expect(await readProductionAttachment(target,store,evidence)).toBeNull()
  expect(read).not.toHaveBeenCalled()
  read.mockResolvedValueOnce(new ArrayBuffer(target.size+1)).mockResolvedValueOnce(new ArrayBuffer(target.size))
  for (let i=0;i<2;i++) expect(await readProductionAttachment(target,store,evidence)).toBeNull()
  expect(evidence.recordVerifiedRead).not.toHaveBeenCalled()
})

it('releases no bytes if reauthorization or durable audit at the end fails', async () => {
  const {target,store,evidence} = await setup()
  evidence.recordVerifiedRead.mockResolvedValueOnce(false).mockRejectedValueOnce(new Error('commit unknown'))
  for (let i=0;i<2;i++) expect(await readProductionAttachment(target,store,evidence)).toBeNull()
  expect(store.get).toHaveBeenCalledTimes(2)
})

it('returns only the authorized, verified snapshot across the final audit await', async () => {
  const {target,raw,store,evidence} = await setup()
  const mutable = {...target}
  evidence.canReadClean.mockImplementationOnce(async() => {
    mutable.workspaceId = 'other-synthetic-office'
    mutable.objectKey = 'archive/99999999-0202-0303-0404-050505050505'
    return true
  })
  evidence.recordVerifiedRead.mockImplementationOnce(async (input) => {
    expect(input).toEqual(target)
    expect(Object.isFrozen(input)).toBe(true)
    new Uint8Array(raw).fill(0)
    return true
  })
  expect(await readProductionAttachment(mutable,store,evidence)).toEqual(fixture())
  expect(store.get).toHaveBeenCalledExactlyOnceWith(target.objectKey)
})
