import type { AttachmentBucket } from './env'
import { attachmentDigest } from './private-file'

const maxBytes = 5 * 1024 * 1024
const maxVerdictBytes = 512
const verdictTimeoutMs = 5_000
const scannerEndpoint = 'https://attachment-admission.internal/v1/scan'

interface ScannerBinding { fetch(request: Request): Promise<Response> }
interface DurableAdmission {
  /**
   * Atomically reserves production-wide + actor/workspace capacity before the scan.
   * Adapter is required to bind the authenticated scope on the server, never from client headers.
   */
  reserve(bytes: number): Promise<'reserved' | 'limited'>
  /**
   * Records clean provenance and the applicable retention policy durably before any put.
   * An implementation must reconcile pending/unknown writes and never auto-delete live records.
   */
  registerClean(input: {objectKey: string; sha256: string; size: number}): Promise<'registered' | 'blocked'>
}

class AttachmentAdmissionError extends Error {
  constructor(readonly reason: 'invalid' | 'limited' | 'unavailable' | 'blocked') {
    super('Attachment admission rejected')
    this.name = 'AttachmentAdmissionError'
  }
}

async function readVerdict(response: Response): Promise<unknown> {
  if (response.status !== 200 || response.redirected || !response.body ||
      response.headers.get('content-type')?.split(';',1)[0]?.trim().toLowerCase() !== 'application/json') return null
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let bytes = 0
  try {
    for (;;) {
      const {done,value} = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > maxVerdictBytes) {
        void reader.cancel().catch(()=>{})
        return null
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  const body = new Uint8Array(bytes)
  let offset = 0
  for (const chunk of chunks) {
    body.set(chunk,offset)
    offset += chunk.byteLength
  }
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(body)) as unknown
}

function verdictMatches(value: unknown, nonce: string, sha256: string, size: number) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const result = value as Record<string,unknown>
  return Object.keys(result).length === 5 && result.protocol === 1 &&
    result.verdict === 'clean' && result.nonce === nonce && result.sha256 === sha256 &&
    result.size === size
}

/**
 * Write-only admission adapter. Instantiate per active, already-authorized request;
 * it deliberately does not expose downloads or enable any production route.
 */
export function productionAttachmentAdmission(
  storage: Pick<AttachmentBucket,'put'>,
  scanner: ScannerBinding,
  ledger: DurableAdmission,
): Pick<AttachmentBucket,'put'|'delete'> {
  return {
    async put(objectKey, bytes) {
      const validKey = /^(?:(?:finance|archive)\/)?[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/
      if (!validKey.test(objectKey) || !bytes.byteLength || bytes.byteLength > maxBytes) {
        throw new AttachmentAdmissionError('invalid')
      }
      // Snapshot once, ensuring later caller mutations cannot change the bytes stored.
      const contents = bytes.slice(0)
      if (await ledger.reserve(contents.byteLength).catch(()=>null) !== 'reserved') {
        throw new AttachmentAdmissionError('limited')
      }
      const nonce = crypto.randomUUID()
      const digest = await attachmentDigest(contents)
      const abort = new AbortController()
      let timer: ReturnType<typeof setTimeout> | undefined
      const timeout = new Promise<never>((_,reject)=>{
        timer = setTimeout(()=>{
          abort.abort()
          reject(new AttachmentAdmissionError('unavailable'))
        },verdictTimeoutMs)
      })
      let verdict: unknown
      try {
        const request = new Request(scannerEndpoint, {
          method:'POST', redirect:'error', signal:abort.signal,
          headers:{'Content-Type':'application/octet-stream','X-AYN-Scan-Nonce':nonce},
          body:contents,
        })
        verdict = await Promise.race([scanner.fetch(request).then(readVerdict),timeout])
      } catch {
        throw new AttachmentAdmissionError('unavailable')
      } finally {
        clearTimeout(timer)
      }
      if (!verdictMatches(verdict,nonce,digest,contents.byteLength)) throw new AttachmentAdmissionError('blocked')
      if (await ledger.registerClean({objectKey,sha256:digest,size:contents.byteLength}).catch(()=>null) !== 'registered') {
        throw new AttachmentAdmissionError('unavailable')
      }
      return storage.put(objectKey,contents)
    },
    async delete() {
      // Legacy repository cleanup does not distinguish a rolled-back commit from
      // a lost acknowledgement. Only a separate durable reconciler can delete.
    },
  }
}
