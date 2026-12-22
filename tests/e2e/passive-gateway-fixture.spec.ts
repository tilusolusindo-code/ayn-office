import {readFile} from 'node:fs/promises'
import {expect,test} from '@playwright/test'
import type {Page} from '@playwright/test'
import {openPassiveGatewayRuntime,sample} from '../support/passive-gateway-runtime'
import type {Who} from '../support/passive-gateway-runtime'

type Runtime=Awaited<ReturnType<typeof openPassiveGatewayRuntime>>
type Call={method:string;path:string;status:number;csp:string|null}
type Override={status:number;body:unknown}|{abort:true}
const skip='Use playwright.passive-gateway.config.ts for the disposable loopback fixture'

/** Presentation is local; every Secretariat call, frame and download goes to the real native runtime. */
async function bridge(page:Page,runtime:Runtime,who:Who,calls:Call[],override:{next?:Override}={}){
  let session=false
  await page.route('**/api/v1/**',async route=>{
    const request=route.request(),url=new URL(request.url())
    expect(url.hostname).toBe('127.0.0.1')
    if(url.pathname==='/api/v1/health')return route.fulfill({json:{status:'ok',appName:'AYN Office rehearsal'}})
    if(url.pathname==='/api/v1/auth/session'){
      if(request.method()==='POST')session=true
      return session?route.fulfill({json:{email:who+'@example.invalid',mandates:runtime.mandates(who)}})
        :route.fulfill({status:401,json:{error:{code:'unauthorized'}}})
    }
    if(override.next&&request.method()==='POST'&&url.pathname.endsWith('/attachments')){
      const next=override.next
      override.next=undefined
      if('abort' in next)return route.abort('failed')
      calls.push({method:'POST',path:url.pathname,status:next.status,csp:null})
      return route.fulfill({status:next.status,json:next.body as object})
    }
    const response=await runtime.forward(url,request.method(),request.headers(),request.postDataBuffer(),who)
    if(url.pathname.includes('/attachments'))calls.push({method:request.method(),path:url.pathname+url.search,status:response.status,
      csp:response.headers.get('Content-Security-Policy')})
    await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())})
  })
}

async function openAttachments(page:Page){
  await page.goto('about:blank')
  await page.goto('/#secretariat-title')
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  const office=page.getByRole('region',{name:'Sekretariat'})
  await expect(office).toBeVisible({timeout:20_000})
  await office.getByRole('button',{name:'Pusat dokumen'}).click()
  await office.getByRole('button',{name:'Buka Dokumen gateway sintetis'}).click()
  const detail=office.getByRole('region',{name:'Detail dokumen'})
  await detail.getByRole('button',{name:'Buka lampiran arsip'}).click()
  return detail.getByRole('region',{name:'Lampiran arsip'})
}
const txt=(name:string,content:string)=>({name,mimeType:'text/plain',buffer:Buffer.from(content)})
const noOverflow=(page:Page)=>expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth)).toBe(true)

test('owner: quarantine holds the file, then a sealed copy is previewed in a script-less frame and downloaded separately',async({page,context})=>{
  test.skip(process.env.AYN_PASSIVE_GATEWAY_REHEARSAL!=='1',skip)
  test.setTimeout(120_000)
  const runtime=await openPassiveGatewayRuntime()
  const calls:Call[]=[]
  try{
    await bridge(page,runtime,'owner',calls)
    const files=await openAttachments(page)
    await expect(files.getByText('0 lampiran untuk versi ini')).toBeVisible()
    await expect(files.getByText(/Hanya teks UTF-8 hingga 64 KiB/)).toBeVisible()
    await expect(files.getByLabel(/File lampiran arsip/)).toHaveAttribute('accept','.txt,text/plain')

    // Client-side limits refuse before any upload request is made.
    await files.getByLabel(/File lampiran arsip/).setInputFiles({name:'laporan.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF')})
    await files.getByRole('button',{name:'Unggah lampiran arsip'}).click()
    await expect(files.getByText('Pilih file .txt UTF-8 maksimal 64 KiB.')).toBeVisible()
    await files.getByLabel(/File lampiran arsip/).setInputFiles(txt('besar.txt','x'.repeat(64*1024+1)))
    await files.getByRole('button',{name:'Unggah lampiran arsip'}).click()
    await expect(files.getByText('Pilih file .txt UTF-8 maksimal 64 KiB.')).toBeVisible()
    expect(calls.filter(c=>c.method==='POST')).toHaveLength(0)

    // While the first upload is held in quarantine, a second view only ever sees a non-openable entry.
    let entered=()=>{};const reached=new Promise<void>(resolve=>{entered=resolve})
    let release=()=>{};runtime.control.quarantineEntered=entered
    runtime.control.holdQuarantine=new Promise<void>(resolve=>{release=resolve})
    await files.getByLabel(/File lampiran arsip/).setInputFiles(txt('notula-uat.txt',sample))
    await files.getByRole('button',{name:'Unggah lampiran arsip'}).click()
    await reached
    const other=await context.newPage()
    await bridge(other,runtime,'owner',calls)
    try{
      const second=await openAttachments(other)
      await expect(second.getByText('Menunggu pemeriksaan')).toBeVisible()
      await expect(second.getByText('Belum dapat dibuka sampai pemeriksaan selesai.')).toBeVisible()
      await expect(second.getByRole('button',{name:/Pratinjau/})).toHaveCount(0)
      await expect(second.getByRole('link',{name:/Unduh/})).toHaveCount(0)
    }finally{release();await other.close()}
    await expect(files.getByText('Lampiran tersegel dan siap dipratinjau.')).toBeVisible()
    await expect(files.getByText('Tersegel · aman dipratinjau')).toBeVisible()

    // Preview: server document in an opaque, script-less frame; nothing is read into the page.
    expect(await runtime.audit()).toMatchObject({sealed:1})
    expect((await runtime.audit()).preview??0).toBe(0)
    await files.getByRole('button',{name:'Pratinjau notula-uat.txt'}).click()
    const frame=files.locator('iframe[title="Pratinjau notula-uat.txt"]')
    await expect(frame).toHaveAttribute('sandbox','')
    await expect(frame).toHaveAttribute('src',/\/attachments\/[0-9a-f-]{36}\/preview\?version=1$/)
    await expect(files.frameLocator('iframe[title="Pratinjau notula-uat.txt"]').locator('pre')).toContainText('Notula sintetis rapat AYN.')
    expect(calls.findLast(c=>c.path.endsWith('/preview?version=1'))).toMatchObject({status:200,csp:expect.stringMatching(/sandbox.*default-src 'none'/)})
    expect(await runtime.audit()).toMatchObject({preview:1})
    expect((await runtime.audit()).download??0).toBe(0) // preview never downloads

    // Download is a separate, explicit navigation handled by the browser.
    // Production keeps `download` so a JSON error never replaces the app page. Playwright cannot route
    // `<a download>` (the browser's download manager issues it), so the test lifts only that attribute
    // and lets the server's Content-Disposition produce the real browser download through the bridge.
    const link=files.getByRole('link',{name:'Unduh notula-uat.txt'})
    await expect(link).toHaveAttribute('download','')
    await expect(link).toHaveAttribute('href',/\/attachments\/[0-9a-f-]{36}\/download\?version=1$/)
    await link.evaluate(node=>node.removeAttribute('download'))
    const [download]=await Promise.all([page.waitForEvent('download'),link.click()])
    expect(download.suggestedFilename()).toBe('notula-uat.txt')
    expect(await readFile(await download.path(),'utf8')).toBe(sample)
    expect(await runtime.audit()).toMatchObject({preview:1,download:1})
    await files.getByRole('button',{name:'Tutup pratinjau'}).click()
    await expect(frame).toHaveCount(0)
    await noOverflow(page)
  }finally{await runtime.dispose()}
})

test('owner: refused, failed and uncertain uploads never open a file, and tampering closes the sealed copy',async({page})=>{
  test.skip(process.env.AYN_PASSIVE_GATEWAY_REHEARSAL!=='1',skip)
  test.setTimeout(120_000)
  const runtime=await openPassiveGatewayRuntime()
  const calls:Call[]=[],override:{next?:Override}={}
  try{
    await bridge(page,runtime,'owner',calls,override)
    const files=await openAttachments(page)
    const choose=async(name:string,content:string)=>{
      await files.getByLabel(/File lampiran arsip/).setInputFiles(txt(name,content))
      await files.getByRole('button',{name:'Unggah lampiran arsip'}).click()
    }
    const row=(name:string)=>files.getByRole('listitem').filter({hasText:name})

    await choose('aman.txt',sample)
    await expect(files.getByText('Lampiran tersegel dan siap dipratinjau.')).toBeVisible()

    // Active content is refused by the server and shown as refused, with no way to open it.
    await choose('aktif.txt','<script>alert(1)</script>\n')
    await expect(files.getByText(/^Ditolak: .+\. File tidak dapat dibuka\.$/)).toBeVisible()
    await expect(row('aktif.txt').getByText('Ditolak',{exact:true})).toBeVisible()
    await expect(row('aktif.txt').getByText('Salinan ini tidak dapat dibuka.',{exact:false})).toBeVisible()
    await expect(row('aktif.txt').getByRole('button',{name:/Pratinjau|Unduh|Pasang ulang/})).toHaveCount(0) // a refused file can carry a legal hold, never an open or recovery action
    await expect(row('aktif.txt').getByRole('link')).toHaveCount(0)

    // Private storage refusing the sealed copy: 503, state is `failed`, still nothing to open.
    runtime.control.failSeal=true
    await choose('gagal.txt',sample+'kedua\n')
    await expect(files.getByText('Penyimpanan privat belum tersedia. Lampiran tidak dibuka; perbarui daftar untuk memeriksa status.')).toBeVisible()
    runtime.control.failSeal=false
    await expect(row('gagal.txt').getByText('Gagal diperiksa')).toBeVisible()
    await expect(row('gagal.txt').getByRole('button',{name:/Pratinjau|Unduh/})).toHaveCount(0) // only the owner's recovery action may remain
    await expect(row('gagal.txt').getByRole('link')).toHaveCount(0)

    // Server answers that are mapped without touching storage: conflict, rate limit and an uncertain network.
    override.next={status:409,body:{error:{code:'conflict'}}}
    await choose('bentrok.txt',sample)
    await expect(files.getByText('Unggahan bentrok dengan lampiran yang sudah ada. Pilih ulang file lalu coba lagi.')).toBeVisible()
    override.next={status:429,body:{error:{code:'limited'}}}
    await choose('padat.txt',sample)
    await expect(files.getByText('Terlalu banyak unggahan untuk versi ini. Coba lagi nanti.')).toBeVisible()
    override.next={abort:true}
    await choose('putus.txt',sample)
    await expect(files.getByText('Penyimpanan belum terkonfirmasi. Perbarui lampiran untuk memeriksa.')).toBeVisible()
    await expect(files.getByText('putus.txt')).toHaveCount(0)

    // Nothing the UI shows or loads exposes storage keys, digests or provider URLs.
    const text=await files.innerText()
    expect(text).not.toMatch(/gate-|sha256|supabase|\/authenticated\//i)

    // The stored bytes are altered behind the gateway: the next open is refused and the copy is closed.
    const sealedKey=[...runtime.objects.keys()].find(key=>key.startsWith('gate-sealed/'))!
    const altered=Uint8Array.from(runtime.objects.get(sealedKey)!);altered[0]=65;runtime.objects.set(sealedKey,altered)
    await files.getByRole('button',{name:'Pratinjau aman.txt'}).click()
    await expect(files.frameLocator('iframe[title="Pratinjau aman.txt"]').locator('body')).toContainText('unavailable')
    await files.getByRole('button',{name:'Perbarui lampiran arsip'}).click()
    await expect(row('aman.txt').getByText('Gagal diperiksa')).toBeVisible()
    await expect(row('aman.txt')).toContainText('pemeriksaan integritas gagal')
    await expect(files.locator('iframe')).toHaveCount(0) // the preview closes once the copy is no longer sealed
    expect(await runtime.audit()).toMatchObject({integrity_failed:1})
    await noOverflow(page)
  }finally{await runtime.dispose()}
})

test('assistant sees sealed copies only, and a revoked session loses preview and listing',async({page,browser})=>{
  test.skip(process.env.AYN_PASSIVE_GATEWAY_REHEARSAL!=='1',skip)
  test.setTimeout(120_000)
  const runtime=await openPassiveGatewayRuntime()
  const calls:Call[]=[]
  const assistantContext=await browser.newContext(page.viewportSize()?{viewport:page.viewportSize()!}:undefined)
  try{
    await bridge(page,runtime,'owner',calls)
    const owner=await openAttachments(page)
    for(const [name,content] of [['aman.txt',sample],['aktif.txt','<script>alert(1)</script>\n']] as const){
      await owner.getByLabel(/File lampiran arsip/).setInputFiles(txt(name,content))
      await owner.getByRole('button',{name:'Unggah lampiran arsip'}).click()
      await expect(owner.getByRole('listitem').filter({hasText:name})).toBeVisible()
    }
    await expect(owner.getByText('Ditolak',{exact:true})).toBeVisible() // the owner sees the refused entry

    const assistantPage=await assistantContext.newPage()
    await bridge(assistantPage,runtime,'pa',calls)
    const assistant=await openAttachments(assistantPage)
    await expect(assistant.getByText('1 lampiran untuk versi ini')).toBeVisible()
    await expect(assistant.getByRole('listitem').filter({hasText:'aman.txt'})).toBeVisible()
    await expect(assistant.getByText('aktif.txt')).toHaveCount(0)
    await expect(assistant.getByText('Ditolak',{exact:true})).toHaveCount(0)
    await expect(assistant.getByText('Gagal diperiksa')).toHaveCount(0)
    await assistant.getByRole('button',{name:'Pratinjau aman.txt'}).click()
    await expect(assistant.frameLocator('iframe[title="Pratinjau aman.txt"]').locator('pre')).toContainText('Notula sintetis rapat AYN.')
    await noOverflow(assistantPage)

    // Access is revoked while the assistant is reading: the frame shows a server refusal, never the copy.
    await runtime.revoke('pa')
    await assistant.getByRole('button',{name:'Tutup pratinjau'}).click()
    await assistant.getByRole('button',{name:'Pratinjau aman.txt'}).click()
    const frameText=assistant.frameLocator('iframe[title="Pratinjau aman.txt"]').locator('body')
    await expect(frameText).toContainText('not_found') // revocation reads as absence, never as a leak
    await expect(frameText).not.toContainText('Notula sintetis')
    await assistant.getByRole('button',{name:'Perbarui lampiran arsip'}).click()
    await expect(assistant.getByRole('alert')).toHaveText('Data tidak tersedia pada cakupan aktif.')
    await expect(assistant.getByRole('listitem')).toHaveCount(0)
    expect(await runtime.audit()).toMatchObject({preview:1})
    await assistantPage.close()
  }finally{await assistantContext.close();await runtime.dispose()}
})

test('attachments belong to the exact document version',async({page})=>{
  test.skip(process.env.AYN_PASSIVE_GATEWAY_REHEARSAL!=='1',skip)
  test.setTimeout(120_000)
  const runtime=await openPassiveGatewayRuntime()
  const calls:Call[]=[]
  try{
    await bridge(page,runtime,'owner',calls)
    const files=await openAttachments(page)
    await expect(files.getByRole('heading',{name:'Lampiran versi 1'})).toBeVisible()
    await files.getByLabel(/File lampiran arsip/).setInputFiles(txt('versi-satu.txt',sample))
    await files.getByRole('button',{name:'Unggah lampiran arsip'}).click()
    await expect(files.getByRole('listitem').filter({hasText:'versi-satu.txt'})).toBeVisible()

    const detail=page.getByRole('region',{name:'Detail dokumen'})
    await detail.getByLabel('Isi versi').fill('Isi revisi sintetis')
    await detail.getByRole('button',{name:'Simpan versi baru'}).click()
    await expect(detail.getByText('Versi 2 · Draf')).toBeVisible()
    const second=detail.getByRole('region',{name:'Lampiran arsip'})
    await expect(second.getByRole('heading',{name:'Lampiran versi 2'})).toBeVisible()
    if(await second.getByRole('button',{name:'Buka lampiran arsip'}).count())await second.getByRole('button',{name:'Buka lampiran arsip'}).click()
    await expect(second.getByText('0 lampiran untuk versi ini')).toBeVisible()
    await expect(second.getByRole('listitem')).toHaveCount(0)
    expect(calls.findLast(c=>c.method==='GET'&&c.path.endsWith('/attachments?version=2'))).toMatchObject({status:200})

    await detail.getByRole('button',{name:'Riwayat versi'}).click()
    await detail.getByRole('button',{name:'Versi 1 · Dokumen gateway sintetis'}).click()
    const first=detail.getByRole('region',{name:'Lampiran arsip'})
    await first.getByRole('button',{name:'Buka lampiran arsip'}).click()
    await expect(first.getByRole('heading',{name:'Lampiran versi 1'})).toBeVisible()
    await expect(first.getByRole('listitem').filter({hasText:'versi-satu.txt'})).toBeVisible()
    await noOverflow(page)
  }finally{await runtime.dispose()}
})

test('owner-only legal hold and reseal: the assistant has no controls, and a tampered copy is rebuilt from verified quarantine',async({page,browser})=>{
  test.skip(process.env.AYN_PASSIVE_GATEWAY_REHEARSAL!=='1',skip)
  test.setTimeout(120_000)
  const runtime=await openPassiveGatewayRuntime()
  const calls:Call[]=[]
  const assistantContext=await browser.newContext(page.viewportSize()?{viewport:page.viewportSize()!}:undefined)
  try{
    await bridge(page,runtime,'owner',calls)
    const files=await openAttachments(page)
    const row=files.getByRole('listitem').filter({hasText:'aman.txt'})
    await files.getByLabel(/File lampiran arsip/).setInputFiles(txt('aman.txt',sample))
    await files.getByRole('button',{name:'Unggah lampiran arsip'}).click()
    await expect(row.getByText('Tersegel · aman dipratinjau')).toBeVisible()
    await expect(files.getByRole('button',{name:/Pasang ulang salinan tersegel/})).toHaveCount(0) // healthy copies need no recovery

    // The assistant sees the sealed copy but no owner controls at all.
    const assistantPage=await assistantContext.newPage()
    await bridge(assistantPage,runtime,'pa',calls)
    const assistant=await openAttachments(assistantPage)
    await expect(assistant.getByRole('listitem').filter({hasText:'aman.txt'})).toBeVisible()
    await expect(assistant.getByRole('button',{name:/legal hold/i})).toHaveCount(0)

    // Legal hold: set, shown, released.
    const hold=files.getByRole('button',{name:'Pasang legal hold aman.txt'})
    await expect(hold).toHaveAttribute('aria-pressed','false')
    await hold.click()
    await expect(files.getByText('Legal hold dipasang untuk aman.txt.')).toBeVisible()
    await expect(row.locator('[data-legal-hold="true"]')).toBeVisible()
    await expect(files.getByRole('button',{name:'Lepas legal hold aman.txt'})).toHaveAttribute('aria-pressed','true')
    await files.getByRole('button',{name:'Lepas legal hold aman.txt'}).click()
    await expect(files.getByText('Legal hold dilepas untuk aman.txt.')).toBeVisible()
    await expect(row.locator('[data-legal-hold="true"]')).toHaveCount(0)

    // Tamper with the sealed object: the copy fails closed, and only the owner is offered recovery.
    const sealedKey=[...runtime.objects.keys()].find(key=>key.startsWith('gate-sealed/'))!
    const altered=Uint8Array.from(runtime.objects.get(sealedKey)!);altered[0]=65;runtime.objects.set(sealedKey,altered)
    await files.getByRole('button',{name:'Pratinjau aman.txt'}).click()
    await files.getByRole('button',{name:'Perbarui lampiran arsip'}).click()
    await expect(row.getByText('Gagal diperiksa')).toBeVisible()
    await assistant.getByRole('button',{name:'Perbarui lampiran arsip'}).click()
    await expect(assistant.getByText('0 lampiran untuk versi ini')).toBeVisible()
    await expect(assistant.getByRole('button',{name:/Pasang ulang/})).toHaveCount(0)

    // Two-step confirmation, then a new sealed copy; the tampered object is kept.
    await files.getByRole('button',{name:'Pasang ulang salinan tersegel aman.txt'}).click()
    await expect(files.getByText(/salinan lama tidak dihapus/)).toBeVisible()
    await files.getByRole('button',{name:'Batal'}).click()
    await expect(files.getByRole('button',{name:'Ya, pasang ulang aman.txt'})).toHaveCount(0)
    await files.getByRole('button',{name:'Pasang ulang salinan tersegel aman.txt'}).click()
    await files.getByRole('button',{name:'Ya, pasang ulang aman.txt'}).click()
    await expect(files.getByText(/Salinan tersegel dipasang ulang dari karantina yang terverifikasi/)).toBeVisible()
    await expect(row.getByText('Tersegel · aman dipratinjau')).toBeVisible()
    expect(runtime.objects.get(sealedKey)![0]).toBe(65)
    expect([...runtime.objects.keys()].filter(key=>key.startsWith('gate-sealed/'))).toHaveLength(2)
    await files.getByRole('button',{name:'Pratinjau aman.txt'}).click()
    await expect(files.frameLocator('iframe[title="Pratinjau aman.txt"]').locator('pre')).toContainText('Notula sintetis rapat AYN.')
    expect(await files.innerText()).not.toMatch(/gate-|sha256|supabase|\/authenticated\//i)
    expect(await runtime.audit()).toMatchObject({hold:1,release:1,resealed:1,integrity_failed:1})
    await noOverflow(page)
  }finally{await assistantContext.close();await runtime.dispose()}
})
