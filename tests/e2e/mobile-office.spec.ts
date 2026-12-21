import { expect,test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { hashToken } from '../../apps/api/src/access/repository'
import { startAccessHarness } from '../support/access'

async function setup(page:Page) {
  const h=await startAccessHarness()
  try {
    await h.database.batch([
      h.database.prepare("INSERT INTO workspaces VALUES ('screen','Simulasi '||?)").bind('A'.repeat(95)),
      h.database.prepare("INSERT INTO identities VALUES ('owner','owner@example.invalid',unixepoch())"),
      h.database.prepare(`INSERT INTO mandates(id,subject,workspace_id,role,starts_at,expires_at)
        VALUES ('w-owner','owner','screen','owner',unixepoch()-1,unixepoch()+7200)`),
    ])
    const jwt=await h.assertion('owner')
    await page.route(/\/api\/v1\/(auth\/(?:session|invitations\/accept)|push-demo\/|access\/notifications|workspaces\/|team\/|approvals\/|finance\/)/,async route=>{
      const input=route.request()
      const headers=new Headers(await input.allHeaders())
      headers.set('Cf-Access-Jwt-Assertion',jwt)
      const received=input.postDataBuffer()
      const response=await h.app.request(input.url(),{method:input.method(),headers,body:received?new Uint8Array(received):undefined},h.bindings)
      await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())})
    })
    return h
  } catch(error) {await h.runtime.dispose();throw error}
}

test('workspace dapat dinavigasi dengan keyboard dan muat pada 320px tanpa gulir horizontal',async({page})=>{
  test.setTimeout(60_000)
  const h=await setup(page)
  try {
    await page.setViewportSize({width:320,height:640})
    await page.goto('/')
    await page.keyboard.press('Tab')
    const skip=page.getByRole('link',{name:'Langsung ke konten'})
    await expect(skip).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('main')).toBeFocused()
    await expect(page.getByRole('navigation',{name:'Navigasi utama mobile'})).toHaveCount(0)
    await page.getByRole('button',{name:'Masuk',exact:true}).click()
    const nav=page.getByRole('navigation',{name:'Navigasi utama mobile'})
    await expect(page.getByRole('heading',{name:'Ringkasan hari ini'})).toBeFocused()
    const shortcut=nav.getByRole('link',{name:'Agenda',exact:true})
    await shortcut.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading',{name:'Agenda pimpinan'})).toBeFocused()
    await expect(page).toHaveURL(/#agenda-title$/)
    // A role-conditional panel may not become a dead link when hidden.
    await expect(page.getByRole('link',{name:'Kembali ke ruang kerja'})).toHaveCount(0)
    await expect(page.getByRole('heading',{name:'Team Office'})).toHaveCount(0)
    await nav.getByRole('link',{name:'Beranda',exact:true}).click()
    await nav.getByRole('link',{name:'Menu',exact:true}).click()
    await expect(page.getByRole('navigation',{name:'Ruang kerja'}).getByRole('link',{name:'Pengaturan notifikasi',exact:true})).toHaveCount(0)
    await nav.getByRole('link',{name:'Beranda',exact:true}).click()
    for (const scheme of ['light','dark'] as const) {
      await page.emulateMedia({colorScheme:scheme})
      const heading=page.getByRole('heading',{name:'Ringkasan hari ini'})
      await expect(heading).toHaveCSS('color',scheme==='dark'?'rgb(248, 242, 239)':'rgb(32, 29, 29)')
      await expect(page.locator('body')).toHaveCSS('background-color',scheme==='dark'?'rgb(16, 17, 19)':'rgb(245, 246, 248)')
    }
    await expect(page.locator('.office-wordmark')).toHaveJSProperty('naturalWidth',265)
    await expect(page.getByRole('region',{name:'Jadwal hari ini'}).getByText('Tidak ada agenda aktif hari ini.')).toBeVisible()
    for (const width of [320,375,768]) {
      await page.setViewportSize({width,height:720})
      const pageWidth=await page.evaluate(()=>({scroll:document.documentElement.scrollWidth,client:document.documentElement.clientWidth}))
      expect(pageWidth.scroll).toBeLessThanOrEqual(pageWidth.client+1)
    }
    const target=await shortcut.boundingBox()
    expect(target?.height).toBeGreaterThanOrEqual(44)
    await page.getByRole('navigation',{name:'Pintasan akun'}).getByRole('link',{name:'Profil dan pengaturan'}).click()
    await page.getByText('Keamanan dan bantuan',{exact:true}).click()
    await page.getByRole('button',{name:'Akhiri sesi aplikasi'}).click()
    await expect(page.getByRole('button',{name:'Masuk',exact:true})).toBeFocused()
    await expect(nav).toHaveCount(0)
  } finally {await h.runtime.dispose()}
})

test('kegagalan memuat modul tidak menghilangkan kontrol sesi',async({page})=>{
  test.setTimeout(60_000)
  const h=await setup(page)
  try {
    await page.route(/(?:\/src\/workspace-modules\.tsx|\/assets\/workspace-modules-[\w-]+\.js)(?:\?|$)/,route=>route.abort())
    await page.goto('/')
    await page.getByRole('button',{name:'Masuk',exact:true}).click()
    await expect(page.getByRole('region',{name:'Pemulihan ruang kerja'})).toBeVisible()
    await expect(page.getByRole('button',{name:'Muat ulang ruang kerja'})).toBeVisible()
    await expect(page.getByRole('button',{name:'Akhiri sesi aplikasi'})).toBeEnabled()
  } finally {await h.runtime.dispose()}
})


test('undangan mobile langsung menampilkan aksi utama dan membuka ruang kerja',async({page})=>{
  const h=await setup(page)
  try {
    const token='d'.repeat(64)
    await h.database.prepare(`INSERT INTO invitations(id,token_hash,email,workspace_id,role,issued_at,expires_at,membership_expires_at)
      VALUES ('w-invite',?,'owner@example.invalid','screen','owner',unixepoch(),unixepoch()+1000,unixepoch()+3600)`)
      .bind(await hashToken(token)).run()
    await page.setViewportSize({width:320,height:568})
    await page.goto('/#undangan='+token)
    const accept=page.getByRole('button',{name:'Terima undangan',exact:true})
    await expect(accept).toBeInViewport()
    expect((await accept.boundingBox())?.height).toBeGreaterThanOrEqual(44)
    await expect(page).not.toHaveURL(/undangan=/)
    await expect(page.getByText('Koneksi aplikasi',{exact:true})).toHaveCount(0)
    await expect(page.getByText('Cara memasang aplikasi')).toHaveCount(0)
    await accept.click()
    await expect(page.getByRole('navigation',{name:'Navigasi utama mobile'})).toBeVisible()
    await expect(page.getByText('Cara memasang aplikasi')).toBeHidden()
    await page.getByRole('navigation',{name:'Pintasan akun'}).getByRole('link',{name:'Profil dan pengaturan'}).click()
    await page.getByText('Pemasangan aplikasi',{exact:true}).click()
    await expect(page.getByText('Cara memasang aplikasi')).toBeVisible()
    expect((await h.database.prepare("SELECT accepted_at FROM invitations WHERE id='w-invite'").first<{accepted_at:number}>())?.accepted_at).toBeGreaterThan(0)
  } finally {await h.runtime.dispose()}
})

test('layar masuk hanya menawarkan pemeriksaan jaringan saat ada gangguan',async({page})=>{
  let calls=0
  await page.route('**/api/v1/health',route=>++calls===1
    ? route.fulfill({status:503})
    : route.fulfill({json:{status:'ok',appName:'AYN Office'}}))
  await page.goto('/')
  await expect(page.getByRole('heading',{name:'Masuk ke ruang kerja'})).toBeVisible()
  await expect(page.getByRole('status')).toHaveText('Aplikasi belum bisa terhubung.')
  await page.getByRole('button',{name:'Periksa ulang'}).click()
  await expect(page.getByRole('button',{name:'Periksa ulang'})).toHaveCount(0)
  await expect(page.getByText('Cara memasang aplikasi')).toHaveCount(0)
})


