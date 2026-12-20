import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { inspectPassiveText, passivePreviewHtml, PASSIVE_TEXT_MAX_BYTES } from '../../apps/api/src/attachment-gateway/passive-policy'

const utf8 = (text: string) => new TextEncoder().encode(text)

describe('passive text byte policy', () => {
  it('accepts only ordinary prose and digests exactly the supplied byte view', async () => {
    const text = 'Catatan rapat:\r\n\tRésumé kegiatan hari ini.'
    const bytes = utf8(text + ' unused')
    const view = bytes.subarray(0, utf8(text).length)
    await expect(inspectPassiveText('Catatan 1.TXT', 'text/plain; charset=UTF-8', view)).resolves.toEqual({
      ok: true, text, sha256: createHash('sha256').update(view).digest('hex'),
    })
  })

  it('rejects suffix/MIME ambiguity, byte overflow and invalid UTF-8', async () => {
    const valid = utf8('Catatan')
    await expect(inspectPassiveText('Catatan.txt\n', 'text/plain', valid)).resolves.toEqual({ ok: false, reason: 'invalid_name' })
    await expect(inspectPassiveText('Catatan.txt', 'text/plain\n', valid)).resolves.toEqual({ ok: false, reason: 'invalid_mime' })
    await expect(inspectPassiveText('Catatan.pdf.txt', 'text/plain', valid)).resolves.toEqual({ ok: false, reason: 'invalid_name' })
    await expect(inspectPassiveText('Catatan.txt', 'text/plain; charset=iso-8859-1', valid)).resolves.toEqual({ ok: false, reason: 'invalid_mime' })
    await expect(inspectPassiveText('Catatan.txt', 'application/octet-stream', valid)).resolves.toEqual({ ok: false, reason: 'invalid_mime' })
    await expect(inspectPassiveText('Catatan.txt', 'text/plain', new Uint8Array(PASSIVE_TEXT_MAX_BYTES + 1))).resolves.toEqual({ ok: false, reason: 'invalid_size' })
    await expect(inspectPassiveText('Catatan.txt', 'text/plain', new Uint8Array())).resolves.toEqual({ ok: false, reason: 'invalid_size' })
    await expect(inspectPassiveText('Catatan.txt', 'text/plain', Uint8Array.of(0xc3, 0x28))).resolves.toEqual({ ok: false, reason: 'invalid_utf8' })
  })

  it('rejects markup, non-prose, active markers and network references', async () => {
    for (const value of ['<catatan>', 'contoh.invalid', 'Macro dummy', 'ＣＭＤ dummy', 'sisip\u0000kontrol', '\uFEFFCatatan', '  ']) {
      await expect(inspectPassiveText('Catatan.txt', 'text/plain', utf8(value))).resolves.toEqual({ ok: false, reason: 'unsafe_text' })
    }
  })

  it('escapes text independently of inspection and declares a static preview policy', () => {
    const html = passivePreviewHtml('<catatan> & "uji" \'contoh\'')
    expect(html).toContain('&lt;catatan&gt; &amp; &quot;uji&quot; &#39;contoh&#39;')
    expect(html).not.toContain('<catatan>')
    expect(html).toContain("default-src 'none'; base-uri 'none'; form-action 'none'")
    expect(html).not.toMatch(/<script\b|\bsrc=/)
  })
})
