import {expect,test} from '@playwright/test'

test('Executive Report switches daily to monthly WIB without counting private, cancelled or carry-over agenda',async({page})=>{
  await page.route(/\/api\/v1\/workspaces\/[^/]+\/agenda\?/,async route=>{
    const req=new URL(route.request().url())
    const from=req.searchParams.get('from')??''
    const to=req.searchParams.get('to')??''
    if(from!=='2026-11-30T17:00:00.000Z'||to!=='2026-12-31T17:00:00.000Z')return route.continue()
    const entry=(n:number,startsAt:string,endsAt:string,visibility='office',status='scheduled')=>({
      id:'a00d0030-47e6-4445-94bb-0d0abbd8829'+n,title:'Agenda sintetis '+n,
      location:'',notes:'',startsAt,endsAt,visibility,status,version:1,hasConflict:false,
    })
    const ok=entry(1,'2026-12-07T01:00:00.000Z','2026-12-07T02:00:00.000Z')
    const entries=[ok,
      entry(2,'2026-12-07T03:00:00.000Z','2026-12-07T04:00:00.000Z','principal'),
      entry(3,'2026-12-07T05:00:00.000Z','2026-12-07T06:00:00.000Z','office','cancelled'),
      entry(4,'2026-11-30T16:30:00.000Z','2026-11-30T17:30:00.000Z'),
    ]
    await route.fulfill({json:{entries,next:{id:ok.id,start:ok.startsAt}}})
  })
  await page.goto('/')
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  await expect(page.getByRole('heading',{name:'Ringkasan hari ini'})).toBeVisible()
  await page.evaluate(()=>{location.hash='executive-report-title'})
  const period=page.getByRole('combobox',{name:'Periode agenda',exact:true})
  await expect(period).toHaveValue('day')
  await page.getByLabel('Tanggal laporan agenda',{exact:true}).fill('2026-12-20')
  const monthly=page.waitForResponse(res=>{
    const endpoint=new URL(res.url())
    return endpoint.pathname.endsWith('/agenda')&&endpoint.searchParams.get('from')==='2026-11-30T17:00:00.000Z'
  })
  await period.selectOption('month')
  await monthly
  await expect(page.getByText('Agenda aktif mulai bulan ini',{exact:true}).locator('..').locator('dd')).toHaveText('1')
  await expect(page.getByText(/Bulan dari tanggal pilihan.*bukan total/)).toBeVisible()
  await period.selectOption('day')
  await expect(page.getByText('Agenda aktif mulai bulan ini',{exact:true})).toHaveCount(0)
  await expect(page.getByText('Agenda aktif',{exact:true})).toBeVisible()
})
