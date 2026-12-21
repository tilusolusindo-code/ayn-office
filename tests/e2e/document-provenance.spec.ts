import {expect,test} from '../support/office-test'

test('Secretariat inspects exact source metadata only on request and fails closed if denied',async({page})=>{
  const sourceId='00000000-0000-4000-8000-000000000001'
  const documentId='00000000-0000-4000-8000-000000000002'
  const createdAt='2026-12-19T01:00:00.000Z'
  const entry={id:documentId,category:'general',confidentiality:'office',kind:'document',title:'Surat kegiatan sintetis',version:1,status:'draft'}
  const calls:string[]=[]
  let denied=false
  await page.route(/\/secretariat\/[^/]+\/documents(?:\/.*|\?.*)?$/,route=>{
    const url=new URL(route.request().url())
    if(url.pathname.endsWith('/documents'))return route.fulfill({json:{entries:[entry],next:null,canRestrict:false}})
    if(url.pathname.endsWith('/'+documentId))return route.fulfill({json:{...entry,content:'Badan surat sintetis.',source:{id:sourceId,version:1},canEdit:false,canFinalize:false,createdAt}})
    calls.push(url.pathname+url.search)
    if(url.pathname.endsWith('/'+sourceId+'/history')&&url.search==='?before=2'){
      return denied?route.fulfill({status:403,json:{error:'forbidden'}}):
        route.fulfill({json:{entries:[{title:'Template asli sintetis',status:'final',version:1,createdAt}],next:null}})
    }
    return route.fulfill({status:404,json:{}})
  })
  await page.goto('/')
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  await page.evaluate(()=>{location.hash='secretariat-title'})
  await page.getByRole('button',{name:'Pusat dokumen'}).click()
  await page.getByRole('button',{name:'Buka Surat kegiatan sintetis'}).click()
  const detail=page.getByRole('region',{name:'Detail dokumen'})
  await expect(detail.getByText('Dibuat dari template versi 1.')).toBeVisible()
  await detail.getByRole('button',{name:'Cari di isi dokumen'}).click()
  await detail.getByRole('searchbox',{name:'Cari teks tersimpan'}).fill('surat sintetis')
  await expect(detail.locator('mark')).toHaveText('surat sintetis')
  await detail.getByRole('button',{name:'Tutup pencarian isi'}).click()
  expect(calls).toEqual([])
  await detail.getByRole('button',{name:'Periksa sumber template'}).click()
  await expect(detail.getByText('Template asli sintetis',{exact:true})).toBeVisible()
  await detail.getByRole('button',{name:'Tutup sumber template'}).click()
  denied=true
  await detail.getByRole('button',{name:'Periksa sumber template'}).click()
  await expect(detail.getByText('Versi sumber tidak tersedia atau tidak dapat diakses',{exact:true})).toBeVisible()
  await expect(detail.getByText('Template asli sintetis',{exact:true})).toHaveCount(0)
  expect(calls).toHaveLength(2)
  expect(calls.every(call=>call.endsWith('/'+sourceId+'/history?before=2'))).toBe(true)
})
