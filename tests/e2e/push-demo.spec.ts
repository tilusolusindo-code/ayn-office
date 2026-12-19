import { expect,test } from '@playwright/test'
import { startAccessHarness } from '../support/access'

test('notifikasi demo memerlukan tindakan pengguna dan tidak meminta permission sistem',async({page,baseURL})=>{
  test.setTimeout(60_000)
  const h=await startAccessHarness()
  try {
    await h.database.batch([
      h.database.prepare("INSERT INTO workspaces VALUES ('push-ui','Workspace sintetis')"),
      h.database.prepare("INSERT INTO identities VALUES ('push-ui','push-ui@example.invalid',unixepoch())"),
      h.database.prepare(`INSERT INTO mandates (id,subject,workspace_id,role,starts_at,expires_at)
        VALUES ('mandate','push-ui','push-ui','owner',unixepoch()-100,unixepoch()+7200)`),
    ])
    const jwt=await h.assertion('push-ui')
    await page.addInitScript(()=>{Notification.requestPermission=()=>{throw new Error('not allowed in simulation')}})
    await page.route(/\/api\/v1\/(auth\/session|push-demo\/)/,async route=>{
      const request=route.request()
      const headers=new Headers(await request.allHeaders())
      headers.set('Cf-Access-Jwt-Assertion',jwt)
      const sent=request.postDataBuffer()
      const response=await h.app.request(request.url(),{method:request.method(),headers,body:sent?new Uint8Array(sent):undefined},
        {...h.bindings,ENABLE_DEMO:'true',ENABLE_PUSH_SIMULATION:'true'})
      await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())})
    })
    await page.goto(baseURL!)
    await page.getByRole('button',{name:'Masuk',exact:true}).click()
    await page.getByRole('link',{name:'Pengaturan notifikasi',exact:true}).click()
    const region=page.getByRole('region',{name:'Pengaturan notifikasi simulasi'})
    await expect(region.getByText('Perangkat simulasi belum aktif.')).toBeVisible()
    await expect(region.getByRole('button',{name:'Izinkan push browser untuk uji'})).toHaveCount(0)
    await region.getByRole('button',{name:'Aktifkan perangkat simulasi',exact:true}).click()
    await expect(region.getByText('Perangkat simulasi aktif.')).toBeVisible()
    await region.getByLabel('Tugas dan tenggat').check()
    await region.getByLabel(/Agenda lokal/).check()
    await region.getByLabel('Briefing agenda harian').check()
    await region.getByLabel('Jam briefing lokal').fill('08:15')
    await region.getByLabel('Mulai jam tenang').fill('22:30')
    await region.getByLabel('Akhir jam tenang').fill('06:15')
    await region.getByRole('button',{name:'Simpan preferensi simulasi'}).click()
    await expect(region.getByLabel('Tugas dan tenggat')).toBeChecked()
    await expect(region.getByLabel('Mulai jam tenang')).toHaveValue('22:30')
    await expect(region.getByLabel('Jam briefing lokal')).toHaveValue('08:15')
    await expect(region.getByLabel(/Agenda lokal/)).toBeChecked()
    const rejected=page.waitForResponse(value=>value.url().endsWith('/api/v1/push-demo/open')&&value.status()===404)
    await page.evaluate(()=>{window.location.hash='push='+'0'.repeat(32)})
    await rejected
    await expect(page).not.toHaveURL(/#push=/)
    await region.getByRole('button',{name:'Nonaktifkan perangkat simulasi',exact:true}).click()
    await expect(region.getByText('Perangkat simulasi belum aktif.')).toBeVisible()
  } finally {await h.runtime.dispose()}
})
