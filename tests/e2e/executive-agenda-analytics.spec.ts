import {expect,test} from '../support/office-test'
import {agendaAnalyticsQuery,agendaAnalyticsResponse} from '../../packages/contracts/src/index'

const endpoint=/\/api\/v1\/workspaces\/[^/]+\/analytics\/agenda\?/
const sizes={month:12,quarter:4,year:1}

test('Grafik dan KPI agenda merekonsiliasi jumlah WIB serta memisahkan kegagalan dari data kosong',async({page},info)=>{
  let yearlyAttempts=0
  let releaseQuarter:()=>void=()=>{}
  const delayedQuarter=new Promise<void>(resolve=>{releaseQuarter=resolve})
  await page.route(endpoint,async route=>{
    const req=route.request()
    const query=agendaAnalyticsQuery.parse(Object.fromEntries(new URL(req.url()).searchParams))
    expect(req.method()).toBe('GET')
    if(query.cadence==='quarter') await delayedQuarter
    if(query.cadence==='year'&&yearlyAttempts++===0) return route.fulfill({status:503})
    if(query.year===2025) return route.fulfill({status:401})
    if(query.year===2024) return route.fulfill({status:403})
    if(query.year===2023) return route.fulfill({status:404})
    const rows=sizes[query.cadence]
    const boundary=(i:number)=>new Date(Date.UTC(query.year,i*12/rows,1)).toISOString().slice(0,10)
    const periods=Array.from({length:rows},(_,i)=>({
      key:String(i),from:boundary(i),toExclusive:boundary(i+1),
      count:query.year===2021?0:query.cadence==='year'?(query.year===2020?5:2):
        (i===0||i===(query.cadence==='month'?3:1)?1:0),
    }))
    if(query.year===2022) periods.pop()
    await route.fulfill({json:agendaAnalyticsResponse.parse({
      ...query,metric:'active_office_agenda_starts',coverage:'all_matching_current_rows',timezone:'Asia/Jakarta',periods,
    })})
  })

  if(info.project.name==='mobile') {
    await page.setViewportSize({width:320,height:720})
    await page.emulateMedia({colorScheme:'dark'})
  }
  await page.goto('/#executive-report-title')
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  const analytics=page.getByRole('region',{name:'Analitik agenda kantor'})
  const year=analytics.getByLabel('Tahun analitik')
  const period=analytics.getByLabel('Periode analitik')
  await year.selectOption('2026')
  await expect(analytics.getByRole('status')).toContainText('Bulanan · 2026 WIB · 2 agenda')
  const chart=analytics.getByRole('figure')
  await expect(chart.getByText('Januari',{exact:true})).toBeAttached()
  await expect(chart.locator('dd')).toHaveText(['1','0','0','1','0','0','0','0','0','0','0','0'])
  await expect(chart.locator('svg rect').nth(0)).toHaveAttribute('height','100')
  await expect(chart.locator('svg rect').nth(1)).toHaveAttribute('height','0')
  await expect(chart.locator('svg').first()).toHaveAttribute('aria-hidden','true')
  await expect(page.getByRole('region',{name:'Agenda resmi'}).getByLabel('Periode agenda')).toHaveValue('day')
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1)

  await period.selectOption('quarter')
  await expect(analytics.getByRole('status')).toHaveText('Memuat analitik agenda…')
  await expect(analytics.locator('dl')).toHaveCount(0)
  releaseQuarter()
  await expect(analytics.getByRole('status')).toContainText('Kuartalan · 2026 WIB · 2 agenda')
  await expect(chart.locator('dd')).toHaveText(['1','1','0','0'])
  await year.selectOption('2021')
  await expect(analytics.getByText('Tidak ada agenda kantor aktif pada 2021 (WIB).')).toBeVisible()

  await year.selectOption('2026')
  await period.selectOption('year')
  await expect(analytics.getByRole('alert')).toContainText('Analitik agenda gagal dimuat')
  await expect(analytics.locator('dl')).toHaveCount(0)
  await analytics.getByRole('button',{name:'Coba lagi'}).click()
  await expect(analytics.getByRole('status').filter({hasText:'Tahunan'})).toContainText('Tahunan · 2026 WIB')
  await expect(analytics.locator('dd')).toHaveText(['2','2 dari 12','1 Januari, April'])
  await expect(chart).toHaveCount(0)

  await year.selectOption('2020')
  await expect(analytics.getByText(/Rincian bulanan berbeda/)).toBeVisible()
  await expect(analytics.locator('dd')).toHaveText(['5'])
  await expect(analytics.getByText('Bulan beragenda')).toHaveCount(0)
  await expect(analytics.getByRole('button',{name:'Muat ulang analitik'})).toBeVisible()
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1)

  await period.selectOption('month')
  for(const [value,message] of [
    ['2025','Sesi berakhir'],['2024','Akses analitik ditolak'],
    ['2023','Analitik belum tersedia untuk mandat ini'],['2022','Respons tidak sesuai periode yang dipilih.'],
  ] as const) {
    await year.selectOption(value)
    await expect(analytics.getByRole('alert')).toContainText(message)
    await expect(analytics.locator('dl')).toHaveCount(0)
  }
  await expect(page.getByRole('region',{name:'Agenda resmi'})).toBeVisible()
})
