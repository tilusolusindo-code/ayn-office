import { expect,test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import type { Page } from '@playwright/test'
import { startAccessHarness } from '../support/access'

test('PA dan pimpinan menguji CMS serta checkout sintetis',async({page,browser,baseURL})=>{
  test.setTimeout(60_000)
  const h=await startAccessHarness()
  const owner=await browser.newPage({viewport:page.viewportSize()??undefined})
  try {
    await h.database.batch([
      h.database.prepare("INSERT INTO workspaces VALUES ('cms-ui','Website sintetis')"),
      h.database.prepare("INSERT INTO identities VALUES ('chief','chief@example.invalid',unixepoch()),('pa','pa@example.invalid',unixepoch())"),
      h.database.prepare(`INSERT INTO mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at) VALUES
        ('chief','chief','cms-ui','owner',NULL,unixepoch(),unixepoch()+7200),
        ('pa','pa','cms-ui','assistant','chief',unixepoch(),unixepoch()+3600)`),
    ])
    async function open(target:Page,subject:string) {
      const jwt=await h.assertion(subject)
      await target.route(/\/api\/v1\/(auth\/session|cms\/|commerce-demo\/)/,async route=>{
        const request=route.request()
        const headers=new Headers(await request.allHeaders())
        headers.set('Cf-Access-Jwt-Assertion',jwt)
        const sent=request.postDataBuffer()
        const result=await h.app.request(request.url(),{method:request.method(),headers,body:sent?new Uint8Array(sent):undefined},{...h.bindings,ENABLE_DEMO:'true'})
        await route.fulfill({status:result.status,headers:Object.fromEntries(result.headers),body:Buffer.from(await result.arrayBuffer())})
      })
      await target.goto(new URL('/#cms-title',baseURL).href)
      await target.getByRole('button',{name:'Masuk',exact:true}).click()
      await expect(target.getByRole('region',{name:'CMS Website'})).toBeVisible()
      return target.getByRole('region',{name:'CMS Website'})
    }
    const pa=await open(page,'pa')
    await expect(pa.getByLabel('Slug',{exact:true})).toHaveCount(0)
    await pa.getByRole('button',{name:'Buat draf CMS'}).click()
    await pa.getByLabel('Slug',{exact:true}).fill('berita-demo')
    await pa.getByLabel('Judul',{exact:true}).fill('Berita sintetis')
    await pa.getByLabel('Isi konten',{exact:true}).fill('Konten untuk ditinjau, bukan diterbitkan.')
    await pa.getByRole('button',{name:'Simpan draf CMS'}).click()
    await pa.getByRole('button',{name:'Baca Berita sintetis'}).click()
    await pa.getByRole('button',{name:'Ajukan peninjauan'}).click()
    await expect(pa.getByText('Menunggu persetujuan',{exact:true})).toBeVisible()
    await expect(pa.getByRole('button',{name:'Setujui tanpa menerbitkan'})).toHaveCount(0)
    const chief=await open(owner,'chief')
    await chief.getByRole('button',{name:'Baca Berita sintetis'}).click()
    await chief.getByRole('button',{name:'Setujui tanpa menerbitkan'}).click()
    await expect(chief.getByText('Disetujui, belum terbit',{exact:true})).toBeVisible()
    await expect(chief.getByRole('button',{name:'Simpan draf CMS'})).toHaveCount(0)
    await chief.getByRole('button',{name:'Baca Berita sintetis'}).click()
    const [file]=await Promise.all([owner.waitForEvent('download'),chief.getByRole('button',{name:'Unduh snapshot demo'}).click()])
    expect(file.suggestedFilename()).toBe('ayn-snapshot-berita-demo.json')
    expect(JSON.parse(await readFile(await file.path(),'utf8'))).toEqual({
      schema:1,slug:'berita-demo',title:'Berita sintetis',content:'Konten untuk ditinjau, bukan diterbitkan.',
    })
    await owner.keyboard.press('Escape')
    await chief.getByRole('button',{name:'Perdagangan demo',exact:true}).click()
    const chiefShop=chief.getByRole('region',{name:'Perdagangan demo'})
    await chiefShop.getByRole('button',{name:'Terbitkan gift card'}).click()
    await chiefShop.getByLabel('Kredit gift card demo').selectOption('50')
    await chiefShop.getByRole('button',{name:'Buat gift card demo'}).click()
    await expect(chiefShop.getByText(/50\/50 kredit/)).toBeVisible()
    await pa.getByRole('button',{name:'Perdagangan demo',exact:true}).click()
    const paShop=pa.getByRole('region',{name:'Perdagangan demo'})
    await paShop.getByRole('button',{name:'Buat pesanan demo'}).click()
    await paShop.getByLabel(/Buku acara sintetis/).fill('1')
    const card=paShop.getByRole('combobox',{name:'Gift card demo',exact:true})
    await expect(card.getByRole('option',{name:/50 kredit/})).toHaveCount(1)
    await card.selectOption({index:1})
    await paShop.getByRole('button',{name:'Simpan pesanan simulasi'}).click()
    await expect(paShop.getByText(/25\/50 kredit/)).toBeVisible()
    await expect(paShop.getByText(/25 kredit · 1 × Buku acara sintetis/)).toBeVisible()


  } finally { await owner.close();await h.runtime.dispose() }
})
