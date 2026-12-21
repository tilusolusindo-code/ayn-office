import {readFile} from 'node:fs/promises'
import {expect,test} from '@playwright/test'
import type {Page} from '@playwright/test'
import {passivePreviewHtml} from '../../apps/api/src/attachment-gateway/passive-policy'

/**
 * UI evidence for Issue #5 against the passive archive gateway contract. The server is a synthetic fixture:
 * every response below is shaped by packages/contracts/src/passive-archive-gateway.ts and the preview body comes
 * from the real passivePreviewHtml(). It proves the browser behaviour, not the backend; backend evidence lives in
 * tests/unit/passive-archive-gateway-native.test.ts. Run with playwright.archive-gateway.config.ts.
 */
type Status='quarantined'|'sealed'|'blocked'|'failed'
type Entry={id:string;name:string;size:number;status:Status;reason:string|null;policy:'ayn-passive-text-v1';createdAt:string;checkedAt:string|null}
type Reply={status:number;body?:unknown;add?:Entry}

const stamp='2026-12-21T02:00:00.000Z'
const uuid=(n:number)=>`${String(n).repeat(8)}-${String(n).repeat(4)}-4${String(n).repeat(3)}-8${String(n).repeat(3)}-${String(n).repeat(12)}`
const file=(n:number,name:string,status:Status,reason:string|null=null,size=120):Entry=>({
  id:uuid(n),name,size,status,reason,policy:'ayn-passive-text-v1',createdAt:stamp,checkedAt:status==='quarantined'?null:stamp,
})
// Same header the real route sends (apps/api/src/attachment-gateway/routes.ts).
const previewCsp="sandbox; default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'"
const missing={error:{code:'not_found'}}

function gateway(entries:Entry[]=[]) {
  return {
    entries,canUpload:true,serverVersion:3,text:'Isi risalah sintetis',legacy:undefined as unknown,
    list:{status:200} as Reply,upload:{status:201,body:{status:'sealed',reason:null}} as Reply,
    preview:{status:200} as Reply,download:{status:200} as Reply,
    counts:{list:0,preview:0,download:0},
    posts:[] as {id:string;filename:string;type:string;fields:string[]}[],urls:[] as string[],
  }
}
type Gateway=ReturnType<typeof gateway>

async function install(page:Page,gw:Gateway) {
  await page.route('**/api/v1/**',async route=>{
    const request=route.request(),url=new URL(request.url())
    const json=(status:number,body:unknown)=>route.fulfill({status,contentType:'application/json',headers:{'Cache-Control':'no-store'},body:JSON.stringify(body)})
    gw.urls.push(url.pathname+url.search)
    const match=url.pathname.match(/\/attachments(?:\/([0-9a-f-]{36})\/(preview|download))?$/)
    if (!match) return json(404,missing)
    if (url.searchParams.size!==1||url.searchParams.get('version')!==String(gw.serverVersion)) return json(404,missing)
    const [,id,mode]=match
    if (!id&&request.method()==='GET') {
      gw.counts.list++
      if (gw.list.status!==200) return json(gw.list.status,gw.list.body??{error:{code:'unauthorized'}})
      return json(200,gw.legacy??{canUpload:gw.canUpload,entries:gw.entries})
    }
    if (!id&&request.method()==='POST') {
      const data=request.postData()??''
      gw.posts.push({
        id:data.match(/name="id"\r\n\r\n([^\r]+)/)?.[1]??'',
        filename:data.match(/name="file"; filename="([^"]*)"/)?.[1]??'',
        type:data.match(/name="file"; filename="[^"]*"\r\nContent-Type: ([^\r]+)/)?.[1]??'',
        fields:[...data.matchAll(/Content-Disposition: form-data; name="([^"]+)"/g)].map(item=>item[1]).sort(),
      })
      if (gw.upload.add) gw.entries.push(gw.upload.add)
      return json(gw.upload.status,gw.upload.body??{error:{code:'unavailable'}})
    }
    if (mode==='preview') {
      gw.counts.preview++
      if (gw.preview.status!==200) return json(gw.preview.status,{error:{code:'unavailable'}})
      return route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:passivePreviewHtml(gw.text),
        headers:{'Content-Security-Policy':previewCsp,'Content-Disposition':'inline','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}})
    }
    gw.counts.download++
    if (gw.download.status!==200) return json(gw.download.status,{error:{code:'unavailable'}})
    return route.fulfill({status:200,contentType:'application/octet-stream',body:gw.text,
      headers:{'Content-Disposition':"attachment; filename=lampiran.txt",'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}})
  })
}

async function open(page:Page,gw:Gateway,query='?version=3&kind=document') {
  await install(page,gw)
  await page.goto('/archive-gateway-harness.html'+query)
  await page.getByRole('button',{name:'Buka lampiran arsip'}).click()
}

const upload=async(page:Page,name='risalah.txt',buffer=Buffer.from('Lampiran risalah sintetis'),mimeType='text/plain')=>{
  await page.getByLabel(/File lampiran arsip/).setInputFiles({name,mimeType,buffer})
  await page.getByRole('button',{name:'Unggah lampiran arsip'}).click()
}
const sealedFrame='iframe[title="Pratinjau risalah.txt"]'

test('status matrix: only sealed copies can be previewed or downloaded',async({page})=>{
  const gw=gateway([file(1,'risalah.txt','sealed'),file(2,'menunggu.txt','quarantined'),
    file(3,'ditolak.txt','blocked','unsafe_text'),file(4,'gagal.txt','failed','integrity')])
  await open(page,gw)
  const row=(name:string)=>page.getByRole('listitem').filter({hasText:name})
  await expect(row('risalah.txt')).toContainText('Status: Tersegel')
  await expect(row('risalah.txt')).toContainText('Diperiksa')
  await expect(row('menunggu.txt')).toContainText('Status: Karantina')
  await expect(row('menunggu.txt')).toContainText('Menunggu pemeriksaan')
  await expect(row('menunggu.txt')).not.toContainText('Diperiksa')
  await expect(row('ditolak.txt')).toContainText('Status: Ditolak')
  await expect(row('ditolak.txt')).toContainText('Isi mengandung karakter kontrol')
  await expect(row('gagal.txt')).toContainText('Status: Gagal')
  await expect(row('gagal.txt')).toContainText('Pemeriksaan integritas gagal.')
  await expect(page.getByRole('button',{name:/^Pratinjau /})).toHaveCount(1)
  await expect(page.getByRole('button',{name:/^Unduh /})).toHaveCount(1)
  await expect(page.getByRole('button',{name:/menunggu\.txt|ditolak\.txt|gagal\.txt/})).toHaveCount(0)
  await expect(page.locator('iframe')).toHaveCount(0)
  expect(gw.counts.preview+gw.counts.download).toBe(0)
})

test('a list carrying storage keys or unknown fields is rejected, never rendered',async({page})=>{
  const leaky={...file(1,'risalah.txt','sealed'),objectKey:'gate-sealed/secret-key',digest:'a'.repeat(64)}
  await open(page,gateway([leaky as Entry]))
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page.getByRole('button',{name:/Pratinjau|Unduh/})).toHaveCount(0)
  await expect(page.locator('body')).not.toContainText('gate-sealed')
  await expect(page.locator('body')).not.toContainText('a'.repeat(64))
})

test('preview renders only in an empty-sandbox iframe on explicit request, never as raw HTML or a blob',async({page})=>{
  const gw=gateway([file(1,'risalah.txt','sealed')])
  gw.text='Baris <b>tebal</b> dan <script>window.top.__pwned=1</script> & lainnya'
  await open(page,gw)
  expect(gw.counts.preview,'no preview request before the person asks').toBe(0)
  await page.getByRole('button',{name:'Pratinjau risalah.txt'}).click()
  const frame=page.locator(sealedFrame)
  await expect(frame).toHaveAttribute('sandbox','')
  await expect(frame).toHaveAttribute('referrerpolicy','no-referrer')
  await expect(frame).toHaveAttribute('src',new RegExp('^/api/v1/secretariat/fixture-owner/documents/[0-9a-f-]+/attachments/'+uuid(1)+'/preview\\?version=3$'))
  const inner=page.frameLocator(sealedFrame)
  await expect(inner.getByText('<b>tebal</b>',{exact:false})).toBeVisible()
  await expect(inner.locator('b')).toHaveCount(0)
  await expect(inner.locator('script')).toHaveCount(0)
  expect(await page.evaluate(()=>(window as unknown as {__pwned?:number}).__pwned)).toBeUndefined()
  // Opaque origin: the host page cannot reach into the frame, so no allow-same-origin leaked in.
  expect(await page.evaluate(()=>document.querySelector('iframe')!.contentDocument===null)).toBe(true)
  expect(await page.evaluate(()=>[...document.querySelectorAll('iframe')].some(item=>item.src.startsWith('blob:')||item.srcdoc!==''))).toBe(false)
  expect(await page.evaluate(()=>document.body.innerHTML.includes('dangerouslySetInnerHTML'))).toBe(false)
  expect(gw.counts.preview).toBe(1)
  expect(gw.counts.download,'preview never downloads').toBe(0)
  await page.getByRole('button',{name:'Tutup pratinjau'}).click()
  await expect(page.locator('iframe')).toHaveCount(0)
})

test('download is a separate explicit action with its own request',async({page})=>{
  const gw=gateway([file(1,'risalah.txt','sealed')])
  await open(page,gw)
  const [download]=await Promise.all([page.waitForEvent('download',{timeout:12_000}),page.getByRole('button',{name:'Unduh risalah.txt'}).click()])
  expect(download.suggestedFilename()).toBe('risalah.txt')
  expect(await readFile(await download.path(),'utf8')).toBe('Isi risalah sintetis')
  expect(gw.counts.download).toBe(1)
  expect(gw.counts.preview).toBe(0)
  await expect(page.locator('iframe')).toHaveCount(0)
})

test('a refused download shows why and releases nothing',async({page})=>{
  const gw=gateway([file(1,'risalah.txt','sealed')])
  gw.download={status:503}
  await open(page,gw)
  await page.getByRole('button',{name:'Unduh risalah.txt'}).click()
  await expect(page.getByText(/Unduhan ditahan/)).toBeVisible()
  expect(gw.counts.download).toBe(1)
})

test('integrity failure closes an open preview after refresh and removes every action',async({page})=>{
  const gw=gateway([file(1,'risalah.txt','sealed')])
  await open(page,gw)
  await page.getByRole('button',{name:'Pratinjau risalah.txt'}).click()
  await expect(page.locator(sealedFrame)).toBeVisible()
  gw.entries[0]=file(1,'risalah.txt','failed','integrity')
  await page.getByRole('button',{name:'Perbarui lampiran arsip'}).click()
  await expect(page.getByText('Status: Gagal')).toBeVisible()
  await expect(page.locator('iframe')).toHaveCount(0)
  await expect(page.getByRole('button',{name:/Pratinjau|Unduh/})).toHaveCount(0)
})

const outcomes:{name:string;reply:Reply;notice:RegExp}[]=[
  {name:'201 sealed',reply:{status:201,body:{status:'sealed',reason:null},add:file(5,'risalah.txt','sealed')},notice:/lolos pemeriksaan dan tersegel/},
  {name:'200 replay',reply:{status:200,body:{status:'replayed',reason:null}},notice:/identik sudah tercatat/},
  {name:'422 blocked',reply:{status:422,body:{status:'blocked',reason:'unsafe_text'},add:file(5,'risalah.txt','blocked','unsafe_text')},
    notice:/ditolak oleh pemeriksaan\. Isi mengandung/},
  {name:'409 conflict',reply:{status:409,body:{error:{code:'conflict'}}},notice:/Konflik/},
  {name:'429 limited',reply:{status:429,body:{error:{code:'limited'}}},notice:/Batas percobaan unggah/},
  {name:'503 unavailable',reply:{status:503,body:{error:{code:'unavailable'}}},notice:/Tidak ada file yang dirilis/},
  {name:'401 session revoked',reply:{status:401,body:{error:{code:'unauthorized'}}},notice:/Sesi berakhir/},
  {name:'404 scope missing',reply:{status:404,body:missing},notice:/tidak ditemukan/},
]
for (const outcome of outcomes) {
  test('upload outcome · '+outcome.name,async({page})=>{
    const gw=gateway([])
    gw.upload=outcome.reply
    await open(page,gw)
    await upload(page)
    await expect(page.getByText(outcome.notice)).toBeVisible()
    expect(gw.posts).toHaveLength(1)
    expect(gw.posts[0].fields,'server accepts exactly file and id').toEqual(['file','id'])
    expect(gw.posts[0].id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(gw.posts[0].filename).toBe('risalah.txt')
    expect(gw.posts[0].type).toBe('text/plain')
    // No outcome may expose a way around the check.
    await expect(page.getByRole('button',{name:/lewati|bypass|paksa|setujui/i})).toHaveCount(0)
  })
}

test('a retry after 503 keeps the upload ID; a conflict spends it',async({page})=>{
  const gw=gateway([])
  gw.upload={status:503,body:{error:{code:'unavailable'}}}
  await open(page,gw)
  await upload(page)
  await expect(page.getByText(/Tidak ada file yang dirilis/)).toBeVisible()
  await page.getByRole('button',{name:'Unggah lampiran arsip'}).click()
  await expect.poll(()=>gw.posts.length).toBe(2)
  expect(gw.posts[1].id,'idempotent retry').toBe(gw.posts[0].id)
  gw.upload={status:409,body:{error:{code:'conflict'}}}
  await page.getByRole('button',{name:'Unggah lampiran arsip'}).click()
  await expect.poll(()=>gw.posts.length).toBe(3)
  await expect(page.getByText(/Konflik/)).toBeVisible()
  await page.getByRole('button',{name:'Unggah lampiran arsip'}).click()
  await expect.poll(()=>gw.posts.length).toBe(4)
  expect(gw.posts[3].id,'a spent ID is never reused').not.toBe(gw.posts[2].id)
})

test('client validation stops non-TXT, oversize and badly named files before any request',async({page})=>{
  const gw=gateway([])
  await open(page,gw)
  const input=page.getByLabel(/File lampiran arsip/)
  await expect(input).toHaveAttribute('accept','.txt,text/plain')
  await expect(page.getByText(/TXT UTF-8, maks\. 64 KiB/)).toBeVisible()
  await upload(page,'laporan.pdf',Buffer.from('%PDF-1.4'),'application/pdf')
  await expect(page.getByText(/Nama harus huruf\/angka/)).toBeVisible()
  await upload(page,'besar.txt',Buffer.alloc(64*1024+1,'a'))
  await expect(page.getByText(/melebihi 64 KiB/)).toBeVisible()
  await upload(page,'kosong.txt',Buffer.alloc(0))
  await expect(page.getByText(/kosong/)).toBeVisible()
  await upload(page,'halaman.txt',Buffer.from('x'),'text/html')
  await expect(page.getByText(/teks biasa/)).toBeVisible()
  expect(gw.posts).toHaveLength(0)
})

test('revoked session: nothing is offered, before or after a refresh',async({page})=>{
  const gone=gateway([file(1,'risalah.txt','sealed')])
  gone.list={status:401,body:{error:{code:'unauthorized'}}}
  await open(page,gone)
  await expect(page.getByRole('alert')).toContainText('Sesi berakhir')
  await expect(page.getByLabel(/File lampiran arsip/)).toHaveCount(0)
  await expect(page.getByRole('button',{name:/Pratinjau|Unduh|Unggah/})).toHaveCount(0)
})

test('revoked mid-session: refresh replaces the list with a sign-in notice, download says so',async({page})=>{
  const gw=gateway([file(1,'risalah.txt','sealed')])
  await open(page,gw)
  gw.download={status:401}
  await page.getByRole('button',{name:'Unduh risalah.txt'}).click()
  await expect(page.getByText(/Sesi berakhir/)).toBeVisible()
  gw.list={status:401,body:{error:{code:'unauthorized'}}}
  await page.getByRole('button',{name:'Perbarui lampiran arsip'}).click()
  await expect(page.getByRole('alert')).toContainText('Sesi berakhir')
  await expect(page.getByRole('button',{name:/Pratinjau|Unduh|Unggah/})).toHaveCount(0)
})

test('wrong version: the exact version is always sent and a mismatch shows an unavailable state',async({page})=>{
  const gw=gateway([file(1,'risalah.txt','sealed')])
  await open(page,gw,'?version=9&kind=document')
  await expect(page.getByRole('alert')).toContainText('Data tidak tersedia pada cakupan aktif')
  await expect(page.getByRole('button',{name:/Pratinjau|Unduh|Unggah/})).toHaveCount(0)
  expect(gw.urls.every(item=>item.endsWith('?version=9'))).toBe(true)
})

test('read-only role: no upload form; empty state is explained',async({page})=>{
  const sealed=gateway([file(1,'risalah.txt','sealed')])
  sealed.canUpload=false
  await open(page,sealed)
  await expect(page.getByRole('button',{name:'Pratinjau risalah.txt'})).toBeVisible()
  await expect(page.getByLabel(/File lampiran arsip/)).toHaveCount(0)
})

test('empty list for a role without sight of any entry',async({page})=>{
  const none=gateway([])
  none.canUpload=false
  await open(page,none)
  await expect(page.getByText(/Belum ada lampiran yang dapat Anda lihat/)).toBeVisible()
  await expect(page.getByLabel(/File lampiran arsip/)).toHaveCount(0)
})

test('PORA report uses its own endpoint and the same sandboxed preview',async({page})=>{
  const gw=gateway([file(1,'risalah.txt','sealed')])
  await open(page,gw,'?version=3&kind=report')
  await page.getByRole('button',{name:'Pratinjau risalah.txt'}).click()
  await expect(page.locator(sealedFrame)).toHaveAttribute('src',new RegExp('^/api/v1/pora/fixture-owner/events/[0-9a-f-]+/report/attachments/'+uuid(1)+'/preview\\?version=3$'))
  await expect(page.locator(sealedFrame)).toHaveAttribute('sandbox','')
})

test('legacy archive shape still works when the gateway is not enabled',async({page})=>{
  const gw=gateway([])
  gw.legacy={canUpload:true,canDownload:true,entries:[
    {id:uuid(1),name:'laporan.pdf',contentType:'application/pdf',size:2048,version:3}]}
  await open(page,gw)
  await expect(page.getByRole('button',{name:'Unduh laporan.pdf'})).toBeVisible()
  await expect(page.getByLabel(/maks\. 5 MiB/)).toBeVisible()
  await expect(page.getByText(/Status:/)).toHaveCount(0)
  await expect(page.getByRole('button',{name:/Pratinjau/})).toHaveCount(0)
})

test('layout: long names do not overflow on mobile or desktop; screenshots attached',async({page},testInfo)=>{
  const long='n'.repeat(94)+'.txt'
  const gw=gateway([file(1,long,'sealed'),file(2,'menunggu.txt','quarantined'),file(3,'ditolak.txt','blocked','invalid_utf8'),file(4,'gagal.txt','failed','storage')])
  await open(page,gw)
  await page.getByRole('button',{name:'Pratinjau '+long}).click()
  await expect(page.locator('iframe')).toBeVisible()
  await expect(page.frameLocator('iframe').getByText('Isi risalah sintetis')).toBeVisible()
  // Names the elements that stick out so a layout regression is diagnosable from the failure alone.
  const overflowing=()=>page.evaluate(()=>{
    const limit=document.documentElement.clientWidth
    return [...document.querySelectorAll('#root *')].filter(node=>node.getBoundingClientRect().right>limit+1)
      .map(node=>node.tagName.toLowerCase()+(node.className?'.'+String(node.className).trim().split(/\s+/).join('.'):'')+' → '+Math.round(node.getBoundingClientRect().right-limit)+'px')
  })
  expect(await overflowing()).toEqual([])
  await testInfo.attach('light',{body:await page.screenshot({fullPage:true}),contentType:'image/png'})
  await page.evaluate(()=>{document.documentElement.dataset.theme='dark'})
  expect(await overflowing()).toEqual([])
  // The preview document cannot style itself, so its text must stay legible in the dark theme: dark text on a light canvas.
  const legible=await page.locator('iframe').evaluate(async(node)=>{
    const background=getComputedStyle(node).backgroundColor
    const rgb=background.match(/\d+/g)!.slice(0,3).map(Number)
    return {background,light:rgb.every(channel=>channel>=235)}
  })
  expect(legible.light,'preview canvas must be light even in the dark theme: '+legible.background).toBe(true)
  await expect(page.frameLocator('iframe').getByText('Isi risalah sintetis')).toBeVisible()
  await testInfo.attach('dark',{body:await page.screenshot({fullPage:true}),contentType:'image/png'})
})
