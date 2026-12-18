import { teamAttachmentMaxBytes } from '@ayn/contracts'
import type { TeamAttachmentCreate } from '@ayn/contracts'

export async function attachmentDigest(bytes: ArrayBuffer) {
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function validAttachment(input: Pick<TeamAttachmentCreate,'name'|'contentType'>, bytes: ArrayBuffer) {
  if (!bytes.byteLength || bytes.byteLength > teamAttachmentMaxBytes) return false
  const data = new Uint8Array(bytes)
  const starts = (...signature: number[]) => signature.every((byte, index) => data[index] === byte)
  const name = input.name.toLowerCase()
  switch (input.contentType) {
    case 'application/pdf': return name.endsWith('.pdf') && starts(37, 80, 68, 70, 45)
    case 'image/png': return name.endsWith('.png') && starts(137, 80, 78, 71, 13, 10, 26, 10)
    case 'image/jpeg': return /\.jpe?g$/.test(name) && starts(255, 216, 255)
    case 'text/plain':
      if (!name.endsWith('.txt')) return false
      try {
        const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
        for (let index = 0; index < text.length; index++) {
          const code = text.charCodeAt(index)
          if ((code < 32 && code !== 9 && code !== 10 && code !== 13) || code === 127) return false
        }
        return true
      } catch { return false }
  }
}
