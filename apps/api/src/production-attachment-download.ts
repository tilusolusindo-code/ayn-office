import type { AttachmentBucket } from './env'
import { attachmentDigest } from './private-file'

const maxBytes = 5 * 1024 * 1024
const keyPrefixes = { task: '', finance: 'finance/', archive: 'archive/' } as const
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/
const digest = /^[a-f0-9]{64}$/

type Domain = keyof typeof keyPrefixes

export interface AuthorizedAttachmentRead {
  // Map the authorized DB row and active mandate on the server, not request data.
  readonly domain: Domain
  readonly workspaceId: string
  readonly mandateId: string
  readonly objectKey: string
  readonly sha256: string
  readonly size: number
}

export interface AttachmentDownloadEvidence {
  // Bind provenance to the currently authorized domain, workspace and exact
  // committed reference, scan policy and digest. Never infer it from the object.
  canReadClean(target: Readonly<AuthorizedAttachmentRead>): Promise<boolean>
  // In one durable transaction recheck effective mandate, exact reference and
  // current clean provenance, then append the domain download audit.
  recordVerifiedRead(target: Readonly<AuthorizedAttachmentRead>): Promise<boolean>
}

/**
 * Isolated release-gate adapter: no route, credential, or production binding.
 * Requires the existing server authorization and a size-bounded private store.
 * Invalid, stale, or uncertain evidence returns no bytes.
 */
export async function readProductionAttachment(
  target: AuthorizedAttachmentRead,
  store: Pick<AttachmentBucket, 'get'>,
  evidence: AttachmentDownloadEvidence,
): Promise<ArrayBuffer | null> {
  const input = Object.freeze({
    domain: target.domain, workspaceId: target.workspaceId, mandateId: target.mandateId,
    objectKey: target.objectKey, sha256: target.sha256, size: target.size,
  })
  if (!Object.hasOwn(keyPrefixes,input.domain)) return null
  const prefix = keyPrefixes[input.domain]
  if (!input.workspaceId || !input.mandateId || !input.objectKey.startsWith(prefix) ||
      !uuid.test(input.objectKey.slice(prefix.length)) || !digest.test(input.sha256) ||
      !Number.isSafeInteger(input.size) || input.size < 1 || input.size > maxBytes) return null

  try {
    if (await evidence.canReadClean(input) !== true) return null
    const stored = await store.get(input.objectKey)
    if (!stored || stored.size !== input.size) return null
    const source = await stored.arrayBuffer()
    if (!(source instanceof ArrayBuffer) || source.byteLength !== input.size) return null
    // Do not release a mutable buffer supplied by a storage adapter after a
    // later audit await. Only the exact verified snapshot may be downloaded.
    const bytes = source.slice(0)
    if (await attachmentDigest(bytes) !== input.sha256) return null
    if (await evidence.recordVerifiedRead(input) !== true) return null
    return bytes
  } catch {
    return null
  }
}
