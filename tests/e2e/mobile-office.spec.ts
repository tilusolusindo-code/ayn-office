import { expect,test } from '@playwright/test'
import type { Page } from '@playwright/test'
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
    await page.route(/\/api\/v1\/(auth\/session|push-demo\/|access\/notifications)/,async route=>{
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
    await expect(page.getByRole('navigation',{name:'Ruang kerja'})).toHaveCount(0)
    await page.getByRole('button',{name:'Masuk',exact:true}).click()
    const nav=page.getByRole('navigation',{name:'Ruang kerja'})
    await expect(nav.getByRole('heading',{name:'Ruang kerja'})).toBeFocused()
    const shortcut=nav.getByRole('link',{name:'Agenda',exact:true})
    await shortcut.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading',{name:'Agenda pimpinan'})).toBeFocused()
    await expect(page).toHaveURL(/#agenda-title$/)
    // A role-conditional panel may not become a dead link when hidden.
    await expect(nav.getByRole('link',{name:'Pengaturan notifikasi',exact:true})).toHaveCount(0)
    for (const width of [320,375,768]) {
      await page.setViewportSize({width,height:720})
      const pageWidth=await page.evaluate(()=>({scroll:document.documentElement.scrollWidth,client:document.documentElement.clientWidth}))
      expect(pageWidth.scroll).toBeLessThanOrEqual(pageWidth.client+1)
    }
    const target=await shortcut.boundingBox()
    expect(target?.height).toBeGreaterThanOrEqual(44)
    await page.getByRole('button',{name:'Akhiri sesi aplikasi'}).click()
    await expect(page.getByRole('button',{name:'Masuk',exact:true})).toBeFocused()
    await expect(nav).toHaveCount(0)
  } finally {await h.runtime.dispose()}
})

test('kegagalan memuat modul tidak menghilangkan kontrol sesi',async({page})=>{
  test.setTimeout(60_000)
  const h=await setup(page)
  try {
    await page.route(/\/src\/workspace-modules\.tsx(?:\?|$)/,route=>route.abort())
    await page.goto('/')
    await page.getByRole('button',{name:'Masuk',exact:true}).click()
    await expect(page.getByRole('region',{name:'Pemulihan ruang kerja'})).toBeVisible()
    await expect(page.getByRole('button',{name:'Muat ulang ruang kerja'})).toBeVisible()
    await expect(page.getByRole('button',{name:'Akhiri sesi aplikasi'})).toBeEnabled()
  } finally {await h.runtime.dispose()}
})
