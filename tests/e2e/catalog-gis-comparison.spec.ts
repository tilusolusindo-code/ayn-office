import {expect,test} from '../support/office-test'
import {dateInput,shiftDay} from '../../apps/office/src/agenda-period'

test('GIS compares authorized catalog counts without replacing paged map markers or trusting out-of-scope totals',async({page})=>{
  let mode:'unavailable'|'catalog'|'wrong_period'='unavailable'
  const received: URL[]=[]
  const today=dateInput(new Date())
  await page.route(/\/api\/v1\/workspaces\/[^/]+\/gis\/[^/]+\/catalog-activity\?/,async route=>{
    const url=new URL(route.request().url())
    received.push(url)
    if(mode==='unavailable')return route.fulfill({status:404,json:{error:{code:'not_found'}}})
    const workspaceId=decodeURIComponent(url.pathname.split('/')[4]!)
    return route.fulfill({json:{
      metric:'catalog_activity_starts',locationCatalog:'synthetic',coverage:'current_rows_with_catalog_location',
      timezone:'Asia/Jakarta',workspaceId,period:{
        from:url.searchParams.get('from'),toExclusive:mode==='wrong_period'?shiftDay(today,1):url.searchParams.get('toExclusive'),
      },
      cells:[
        {catalogId:'arena-utara',poraEvents:0,officeAgenda:5},
        {catalogId:'balai-utara',poraEvents:7,officeAgenda:1},
        {catalogId:'taman-selatan',poraEvents:2,officeAgenda:0},
      ],
    }})
  })

  await page.goto('/#gis-title')
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  expect(received).toHaveLength(0)
  const open=page.getByRole('button',{name:'Bandingkan PORA dan Agenda kantor',exact:true})
  await open.click()
  const paged=page.getByRole('table',{name:/Cakupan per wilayah sintetis/})
  await expect(paged.getByRole('row',{name:/Wilayah Utara/}).getByRole('cell')).toHaveText(['1','3','2'])
  expect(received.at(-1)?.searchParams.get('from')).toBe(today)
  expect(received.at(-1)?.searchParams.get('toExclusive')).toBe(shiftDay(today,1))

  await page.getByRole('button',{name:'Tutup perbandingan sumber'}).click()
  mode='catalog'
  await open.click()
  const catalog=page.getByRole('table',{name:/Ringkasan katalog per wilayah sintetis/})
  await expect(catalog.getByRole('row',{name:/Wilayah Utara/}).getByRole('cell')).toHaveText(['7','6','2'])
  await expect(catalog.getByRole('row',{name:/Wilayah Selatan/}).getByRole('cell')).toHaveText(['2','0','1'])
  await expect(page.getByText(/Lokasi di luar katalog tidak dihitung/)).toBeVisible()
  await page.getByRole('button',{name:'Buka lokasi Balai Kegiatan Utara'}).click()
  const detail=page.getByRole('dialog',{name:'Balai Kegiatan Utara'})
  await expect(detail.getByText(/PORA · Koordinasi wilayah Utara/)).toBeVisible()
  await detail.getByRole('button',{name:'Tutup panel'}).click()

  mode='wrong_period'
  await page.getByRole('button',{name:'Filter peta',exact:true}).click()
  const filters=page.getByRole('dialog',{name:'Filter peta'})
  await filters.getByLabel('Tanggal akhir (WIB)').fill(shiftDay(today,1))
  await filters.getByRole('button',{name:'Terapkan rentang'}).click()
  await filters.getByRole('button',{name:'Tutup panel'}).click()
  await expect.poll(()=>received.at(-1)?.searchParams.get('toExclusive')).toBe(shiftDay(today,2))
  await expect(catalog).toHaveCount(0)
  await expect(paged.getByRole('row',{name:/Wilayah Utara/}).getByRole('cell')).toHaveText(['1','4','2'])
})
