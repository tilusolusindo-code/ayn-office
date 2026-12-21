import {describe,expect,it} from 'vitest'
import {
  attachmentPageSchema,blockedUploadMessage,canOpenGatewayFile,gatewayReadFailure,gatewayReasonLabel,
  gatewayStatusLabel,gatewayTextMaxBytes,gatewayUploadFailure,validateGatewayUpload,
} from '../../apps/office/src/archive-attachment-status'

const id='11111111-1111-4111-8111-111111111111'
const stamp='2026-12-21T02:00:00.000Z'
const gatewayEntry=(status:string,reason:string|null=null)=>({
  id,name:'risalah.txt',size:120,status,reason,policy:'ayn-passive-text-v1',createdAt:stamp,checkedAt:status==='quarantined'?null:stamp,
})

describe('attachment page detection',()=>{
  it('recognises the passive gateway shape for every status',()=>{
    for (const status of ['quarantined','sealed','blocked','failed']) {
      const parsed=attachmentPageSchema.parse({canUpload:true,entries:[gatewayEntry(status,status==='blocked'?'unsafe_text':null)]})
      expect(parsed.mode).toBe('gateway')
    }
  })
  it('keeps the legacy shape working when the gateway is not enabled',()=>{
    const parsed=attachmentPageSchema.parse({canUpload:false,canDownload:true,entries:[
      {id,name:'laporan.pdf',contentType:'application/pdf',size:2048,version:3},
    ]})
    expect(parsed.mode).toBe('legacy')
  })
  it('rejects unknown, extra or mixed fields instead of guessing',()=>{
    expect(()=>attachmentPageSchema.parse({canUpload:true,entries:[{...gatewayEntry('sealed'),key:'gate-sealed/secret'}]})).toThrow()
    expect(()=>attachmentPageSchema.parse({canUpload:true,entries:[gatewayEntry('approved')]})).toThrow()
    expect(()=>attachmentPageSchema.parse({canUpload:true})).toThrow()
    expect(()=>attachmentPageSchema.parse(null)).toThrow()
  })
})

describe('status handling',()=>{
  it('opens only sealed copies',()=>{
    expect(canOpenGatewayFile('sealed')).toBe(true)
    for (const status of ['quarantined','blocked','failed'] as const) expect(canOpenGatewayFile(status)).toBe(false)
  })
  it('labels every status and reason in Indonesian',()=>{
    expect(Object.keys(gatewayStatusLabel).sort()).toEqual(['blocked','failed','quarantined','sealed'])
    expect(Object.keys(gatewayReasonLabel).sort()).toEqual(
      ['integrity','invalid_mime','invalid_name','invalid_size','invalid_utf8','storage','unsafe_text'])
  })
  it('explains blocked uploads without echoing server detail',()=>{
    expect(blockedUploadMessage({status:'blocked',reason:'unsafe_text'})).toContain(gatewayReasonLabel.unsafe_text)
    expect(blockedUploadMessage({status:'blocked',reason:'not-a-reason'})).toBe('Lampiran ditolak oleh pemeriksaan.')
    expect(blockedUploadMessage(undefined)).toBe('Lampiran ditolak oleh pemeriksaan.')
  })
  it('maps upload and read failures to distinct, non-leaking messages',()=>{
    const messages=new Set([400,401,404,409,429,503].map(gatewayUploadFailure))
    expect(messages.size).toBe(6)
    expect(gatewayUploadFailure(429)).toMatch(/Batas/)
    expect(gatewayUploadFailure(409)).toMatch(/Konflik/)
    expect(gatewayReadFailure(503,'preview')).toMatch(/ditahan/)
    expect(gatewayReadFailure(401,'download')).toMatch(/Sesi berakhir/)
    expect(gatewayReadFailure(404,'download')).toMatch(/Unduhan tidak tersedia/)
  })
})

describe('client-side upload validation',()=>{
  const ok={name:'risalah rapat.txt',size:1024,type:'text/plain'}
  it('accepts plain TXT within the limit, with or without charset',()=>{
    expect(validateGatewayUpload(ok)).toBeNull()
    expect(validateGatewayUpload({...ok,type:'text/plain; charset=utf-8'})).toBeNull()
    expect(validateGatewayUpload({...ok,size:gatewayTextMaxBytes})).toBeNull()
  })
  it('rejects empty and oversize files',()=>{
    expect(validateGatewayUpload({...ok,size:0})).toMatch(/kosong/)
    expect(validateGatewayUpload({...ok,size:gatewayTextMaxBytes+1})).toMatch(/64 KiB/)
  })
  it('rejects other formats even when they claim a text type',()=>{
    for (const name of ['a.pdf','a.png','a.svg','a.html','a.docx','a.txt.exe','.txt','../a.txt',' a.txt','a.txt ','a<b>.txt','a\u0000.txt']) {
      expect(validateGatewayUpload({...ok,name}),name).not.toBeNull()
    }
    expect(validateGatewayUpload({...ok,name:'a.pdf',type:'application/pdf'})).not.toBeNull()
    expect(validateGatewayUpload({...ok,type:''})).toMatch(/teks biasa/)
    expect(validateGatewayUpload({...ok,type:'text/html'})).toMatch(/teks biasa/)
    expect(validateGatewayUpload({...ok,type:'text/plain; charset=latin1'})).toMatch(/teks biasa/)
  })
  it('rejects names longer than the server allows',()=>{
    expect(validateGatewayUpload({...ok,name:'a'.repeat(96)+'.txt'})).not.toBeNull()
    expect(validateGatewayUpload({...ok,name:'a'.repeat(95)+'.txt'})).toBeNull()
  })
})
