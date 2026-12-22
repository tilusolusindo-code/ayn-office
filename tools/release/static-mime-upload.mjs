import { createHash } from 'node:crypto'
import { Buffer, Blob } from 'node:buffer'
import { extname } from 'node:path'

// Distinct namespace forces new registrations rather than reusing assets
// previously stored with a generic content type.
const mediaTypes=Object.freeze({
  '.html':'text/html',
  '.css':'text/css',
  '.js':'application/javascript',
  '.webmanifest':'application/manifest+json',
  '.webp':'image/webp',
  '.png':'image/png',
  '.svg':'image/svg+xml',
})

export function staticUploadEntry(path, bytes) {
  if (!/^\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_.-]+$/.test(path)) throw new Error('Unexpected static asset path')
  const mediaType=mediaTypes[extname(path).toLowerCase()]
  if (!mediaType||!(bytes instanceof Uint8Array)||bytes.length===0) throw new Error('Static asset type or bytes unavailable')
  const hash=createHash('sha256').update('ayn-static-content-type-v1\0').update(mediaType).update('\0').update(bytes).digest('hex').slice(0,32)
  return {path,mediaType,hash,size:bytes.length,data:Buffer.from(bytes).toString('base64')}
}

export function staticUploadPart(entry) {
  return new Blob([entry.data],{type:entry.mediaType})
}
