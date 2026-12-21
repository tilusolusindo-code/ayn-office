export const PASSIVE_TEXT_MAX_BYTES = 64 * 1024

export type PassiveTextInspection =
  | { ok: true; text: string; sha256: string }
  | { ok: false; reason: 'invalid_name' | 'invalid_mime' | 'invalid_size' | 'invalid_utf8' | 'unsafe_text' }

// Intentionally narrow: printable letters/numbers and prose punctuation only.
const prose = /^[\p{L}\p{M}\p{N} .,!?:;'“”‘’()[\]\-–—\n\r\t]*$/u
const activeTerms = /\b(?:javascript|vbscript|powershell|wscript|cscript|exec|eval|macro|activex|autoopen|curl|wget|bash|cmd)\b/iu
const network = /(?:\b(?:https?|ftp|file|data|mailto|ssh|smb|telnet|ws|wss)\s*:|[\p{L}\p{N}]\.[\p{L}\p{N}])/iu

export async function inspectPassiveText(name: string, claimedType: string, bytes: Uint8Array): Promise<PassiveTextInspection> {
  if (name !== name.trim() || !/^[a-z0-9][a-z0-9 _-]{0,94}\.txt$/i.test(name)) return { ok: false, reason: 'invalid_name' }
  if (claimedType !== claimedType.trim() || !/^text\/plain(?:;[ \t]*charset=utf-8)?$/i.test(claimedType)) return { ok: false, reason: 'invalid_mime' }
  if (bytes.byteLength === 0 || bytes.byteLength > PASSIVE_TEXT_MAX_BYTES) return { ok: false, reason: 'invalid_size' }

  // Use one stable copy for decoding and digesting, including when the caller
  // provided a view into a larger or mutable buffer.
  const source = Uint8Array.from(bytes)
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(source)
  } catch {
    return { ok: false, reason: 'invalid_utf8' }
  }
  // ignoreBOM preserves U+FEFF so the allowlist explicitly excludes it.
  const folded = text.normalize('NFKC')
  if (!text.trim() || !prose.test(text) || !prose.test(folded) || activeTerms.test(folded) || network.test(folded)) {
    return { ok: false, reason: 'unsafe_text' }
  }
  const digest = await crypto.subtle.digest('SHA-256', source)
  return { ok: true, text, sha256: Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('') }
}

export function passivePreviewHtml(text: string): string {
  const escaped = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;')
  return '<!doctype html><html lang="id"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; base-uri \'none\'; form-action \'none\'">' +
    '<meta name="referrer" content="no-referrer"><title>Pratinjau teks</title></head>' +
    '<body><main><h1>Pratinjau teks</h1><pre>' + escaped + '</pre></main></body></html>'
}
