import {expect,test} from '@playwright/test'
import {startAccessHarness} from '../support/access'

test.skip(process.env.VITE_AYN_V3_FIXTURES!=='true','Only the loopback V3 fixture supports source diagnosis')

test('checks missing source only on demand and keeps the previous published report distinct',async({page})=>{
  test.setTimeout(90_000)
  const api=await startAccessHarness()
  try {
    await api.database.batch([
      api.database.prepare("INSERT INTO workspaces VALUES ('fixture-office','Kantor sintetis')"),
      api.database.prepare("INSERT INTO identities VALUES ('fixture-owner-ui','fixture-owner-ui@example.invalid',unixepoch())"),
      api.database.prepare(`INSERT INTO mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at)
        VALUES ('fixture-owner','fixture-owner-ui','fixture-office','owner',NULL,unixepoch()-1,unixepoch()+3600)`),
    ])
    const assertion=await api.assertion('fixture-owner-ui')
    let lookups=0
    await page.route('**/api/v1/**',async route=>{
      const request=route.request()
      const url=new URL(request.url())
      // Wire behavior also exercised against PostgreSQL in executive-snapshot-routes.test.ts.
      if(url.pathname.includes('/analytics/executive-snapshot')){
        expect(request.method()).toBe('GET')
        expect(url.pathname).toContain('/workspaces/fixture-office/')
        const date=url.searchParams.get('date')!
        expect(url.searchParams.get('metricVersion')).toBe('v1')
        const published=date==='2027-01-01'
        const base={businessDate:date,metricVersion:'v1',synthetic:true,timezone:'Asia/Jakarta'}
        const midnight=Date.parse(date+'T00:00:00+07:00')
        const asIso=(ms:number)=>new Date(ms).toISOString()
        const publishDueAt=asIso(midnight+21600000)
        if(url.pathname.endsWith('/status/source')){
          lookups++
          return route.fulfill({json:{...base,reason:'waiting_for_manifest',observedAt:publishDueAt}})
        }
        if(url.pathname.endsWith('/status'))return route.fulfill({json:{...base,checkedAt:publishDueAt,
          captureDueAt:asIso(midnight+10800000),publishDueAt,previousReportDate:published?null:'2027-01-01',
          ...(published?{state:'published',publishedAt:publishDueAt}:{state:'waiting_for_snapshot'}),
        }})
        return route.fulfill({json:{...base,metric:'active_office_agenda_starts',sourceRevision:'fixture-rev-1',
          publishedAt:publishDueAt,count:1,dataWindow:{from:asIso(midnight-86400000),toExclusive:asIso(midnight)}}})
      }
      const bytes=request.postDataBuffer()
      const response=await api.app.request(url.href,{
          method:request.method(),headers:new Headers({...await request.allHeaders(),'Cf-Access-Jwt-Assertion':assertion}),
          body:bytes?new Uint8Array(bytes):undefined,
        },api.bindings)
      await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:await response.text()})
    })
    await page.goto('/#executive-report-title')
    await page.getByRole('button',{name:'Masuk',exact:true}).click()
    const panel=page.getByRole('region',{name:'Snapshot eksekutif'})
    await panel.getByLabel('Tanggal bisnis (WIB)').fill('2027-01-02')
    await panel.getByRole('button',{name:'Periksa status publikasi'}).click()
    await expect(panel.getByRole('status')).toContainText('Menunggu snapshot')
    expect(lookups).toBe(0)
    await panel.getByText('Periksa kelengkapan sumber',{exact:true}).click()
    await expect(panel.getByText(/Daftar sumber sintetis belum tersedia/)).toBeVisible()
    await expect(panel.getByText(/bukan bukti job terjadwal/)).toBeVisible()
    expect(lookups).toBe(1)
    await expect(panel.locator('dd')).toHaveCount(0)
    await panel.getByRole('button',{name:/Lihat publikasi sebelumnya.*2027-01-01/}).click()
    await expect(panel.getByRole('status').filter({hasText:'2027-01-01 WIB · v1 · Terbit'})).toBeVisible()
    await expect(panel.locator('dd')).toHaveText('1')
    await expect(panel.getByText('Periksa kelengkapan sumber',{exact:true})).toHaveCount(0)
  } finally {
    await api.runtime.dispose()
  }
})
