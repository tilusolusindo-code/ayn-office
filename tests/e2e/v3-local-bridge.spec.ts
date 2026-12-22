import {existsSync} from 'node:fs'
import {expect,test} from '@playwright/test'
import {startAccessHarness} from '../support/access'

const fixtureModule=new URL('../support/v3-codex-api-fixture.ts',import.meta.url)
type Actor='owner'|'lead'|'other'
type Bridge={
  request(path:string,actor?:Actor|null,method?:string):Promise<Response>
  close():Promise<void>
}

test.skip(process.env.VITE_AYN_V3_FIXTURES!=='true'||!existsSync(fixtureModule),
  'Run with the V3 fixture flag and pinned Dot bridge in an integration worktree')

test('V3 local reads enforce campaign scope and preserve the snapshot publication date',async({page},info)=>{
  test.setTimeout(90_000)
  page.setDefaultTimeout(8_000)
  const api=await startAccessHarness()
  let bridge:Bridge|undefined
  try {
    const injected:{openV3CodexApiFixture:()=>Promise<Bridge>}=await import(fixtureModule.href)
    bridge=await injected.openV3CodexApiFixture()
    const fixture=bridge
    await api.database.batch([
      api.database.prepare("INSERT INTO workspaces VALUES ('fixture-office','Kantor sintetis')"),
      api.database.prepare("INSERT INTO identities VALUES ('fixture-owner-ui','fixture-owner-ui@example.invalid',unixepoch())"),
      api.database.prepare(`INSERT INTO mandates (id,subject,workspace_id,role,parent_id,starts_at,expires_at)
        VALUES ('fixture-owner','fixture-owner-ui','fixture-office','owner',NULL,unixepoch()-1,unixepoch()+3600)`),
    ])
    const assertion=await api.assertion('fixture-owner-ui')
    const calls:string[]=[]
    let actor:Actor|null='owner'
    await page.route('**/api/v1/**',async route=>{
      const request=route.request()
      const url=new URL(request.url())
      const isV3=/^\/api\/v1\/(campaigns\/[^/]+\/[^/]+\/(register|mandate)|workspaces\/[^/]+\/analytics\/executive-snapshot(\/status)?)$/.test(url.pathname)
      if(isV3) calls.push(url.pathname)
      const body=request.postDataBuffer()
      const response=await (isV3?fixture.request(url.pathname+url.search,actor,request.method()):api.app.request(url.href,{
        method:request.method(),headers:new Headers({...await request.allHeaders(),'Cf-Access-Jwt-Assertion':assertion}),
        body:body?new Uint8Array(body):undefined,
      },api.bindings))
      await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:await response.text()})
    })

    if(info.project.name==='mobile') await page.setViewportSize({width:320,height:720})
    await page.goto('/#campaign-register-title')
    await page.getByRole('button',{name:'Masuk',exact:true}).click()
    const register=page.getByRole('region',{name:'Register kegiatan dan kunjungan'})
    await register.getByLabel('ID kampanye sintetis').fill('fixture-campaign')
    await register.getByLabel('Mulai (WIB)',{exact:true}).fill('2026-12-01')
    await register.getByLabel('Sebelum tanggal (WIB)').fill('2027-01-01')
    await register.getByRole('button',{name:'Muat register'}).click()
    await expect(register.getByRole('heading',{name:'Kunjungan contoh'})).toBeVisible()
    await expect(register.getByRole('heading',{name:'Kegiatan contoh'})).toBeVisible()
    await expect(register.getByText(/Realisasi.*WIB/)).toBeVisible()
    await register.getByRole('combobox',{name:'Status',exact:true}).selectOption('completed')
    await register.getByRole('button',{name:'Muat register'}).click()
    await expect(register.getByRole('heading',{name:'Kegiatan contoh'})).toBeVisible()
    await expect(register.getByRole('heading',{name:'Kunjungan contoh'})).toHaveCount(0)
    await register.getByLabel('Sebelum tanggal (WIB)').fill('2026-12-02')
    await register.getByRole('button',{name:'Muat register'}).click()
    await expect(register.getByText('Tidak ada entri yang cocok pada halaman ini')).toBeVisible()
    actor='other'
    await register.getByRole('button',{name:'Muat register'}).click()
    await expect(register.getByRole('alert')).toContainText('Data belum tersedia untuk cakupan ini')
    await expect(register.getByText('Tidak ada entri yang cocok pada halaman ini')).toHaveCount(0)

    actor='owner'
    await page.evaluate(()=>{location.hash='executive-report-title'})
    const snapshot=page.getByRole('region',{name:'Snapshot eksekutif'})
    await snapshot.getByLabel('Tanggal bisnis (WIB)').fill('2027-01-02')
    await snapshot.getByRole('button',{name:'Periksa status publikasi'}).click()
    await expect(snapshot.getByRole('status')).toHaveText(/2027-01-02.*Menunggu snapshot/)
    await expect(snapshot.locator('dd')).toHaveCount(0)
    expect(calls.some(path=>path.endsWith('/executive-snapshot'))).toBe(false)
    await snapshot.getByRole('button',{name:/Lihat publikasi sebelumnya.*2027-01-01/}).click()
    await expect(snapshot.getByRole('status').filter({hasText:/^2027-01-01 WIB · v1 · Terbit$/})).toBeVisible()
    await expect(snapshot.getByText('Agenda kantor aktif yang dimulai pada 2026-12-31 WIB')).toBeVisible()
    await expect(snapshot.locator('dd')).toHaveText('1')
    await expect(snapshot.getByText(/fixture-rev-1/)).toBeVisible()
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1)

    actor=null
    await snapshot.getByRole('button',{name:'Periksa status publikasi'}).click()
    await expect(snapshot.getByRole('alert')).toContainText('Sesi berakhir')
    await expect(snapshot.locator('dd')).toHaveCount(0)

    const comparison=page.getByRole('region',{name:'Perbandingan bukti tahunan'})
    const evidence=comparison.getByRole('combobox',{name:'Bukti pembanding'})
    await expect(comparison.getByRole('status')).toHaveText('Bukti sebanding · Selisih +3 agenda')
    await expect(comparison.locator('dd')).toHaveText(['+3','0','3'])
    await evidence.selectOption('3')
    await expect(comparison.getByRole('alert')).toContainText('Versi atau checksum batas berbeda.')
    await expect(comparison.locator('dd')).toHaveCount(0)
    await evidence.selectOption('4')
    await expect(comparison.getByRole('alert')).toContainText('Cakupan sumber belum lengkap.')
    await comparison.getByRole('combobox',{name:'Bandingkan menurut'}).selectOption('geography')
    await expect(comparison.getByRole('status')).toHaveText('Bukti sebanding · Selisih +2 agenda')

    await page.evaluate(()=>{location.hash='gis-title'})
    await page.getByRole('button',{name:'Bandingkan versi batas sintetis'}).click()
    const replay=page.getByRole('region',{name:'Perbandingan versi batas sintetis'})
    await replay.getByText('Cakupan aktivitas pada wilayah rencana',{exact:true}).click()
    const coverage=page.getByRole('region',{name:'Cakupan aktivitas sintetis'})
    await expect(coverage.getByRole('status')).toHaveText('1 dari 2 wilayah dalam rencana memiliki catatan aktivitas')
    await expect(coverage.getByRole('row',{name:/Selatan/}).getByRole('cell')).toHaveText('0')
    await expect(coverage.getByText('Terpetakan di luar rencana · 1')).toBeVisible()
    await expect(coverage.getByText(/Tanpa lokasi 1/)).toBeVisible()
    await replay.getByLabel('Tahun simulasi').selectOption('2027')
    await expect(coverage.getByRole('status').filter({hasText:'Daftar wilayah rencana tidak tersedia'})).toBeVisible()
    await expect(coverage.getByRole('table')).toHaveCount(0)
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1)
  } finally {
    await bridge?.close()
    await api.runtime.dispose()
  }
})
