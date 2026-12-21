import {expect,test} from '../support/office-test'

test.describe.configure({timeout:60_000}) // Budget includes mobile Chromium fixture startup.

test('Reader withholds mismatched details and retries the exact requested historic version',async({page},info)=>{
  if(info.project.name==='mobile')await page.setViewportSize({width:320,height:720})
  const id='00000000-0000-4000-8000-000000000005'
  const elsewhere='00000000-0000-4000-8000-000000000006'
  const createdAt='2026-12-19T01:00:00.000Z'
  const record={id,category:'general',confidentiality:'office',kind:'document',title:'Arsip pembahasan',version:2,status:'final'}
  let phase:'wrong-document'|'wrong-version'|'correct'='wrong-document'
  await page.route(/\/secretariat\/[^/]+\/documents(?:\/.*|\?.*)?$/,route=>{
    const url=new URL(route.request().url())
    if(url.pathname.endsWith('/documents'))return route.fulfill({json:{entries:[record],next:null,canRestrict:false}})
    if(url.pathname.endsWith('/'+id+'/history')){
      const before=url.searchParams.get('before')
      if(before!==null)expect(before).toBe('2')
      return route.fulfill({json:{entries:[{version:before?1:2,title:record.title,
        status:before?'draft':'final',createdAt}],next:before?null:2}})
    }
    if(url.pathname.endsWith('/'+id)){
      const v=Number(url.searchParams.get('version')??2)
      const wrong=phase==='wrong-document'||(phase==='wrong-version'&&v===1)
      return route.fulfill({json:{...record,id:phase==='wrong-document'?elsewhere:id,
        version:wrong?2:v,status:wrong||v===2?'final':'draft',content:wrong?'Arsip lain, jangan tampilkan.':v===1?'Naskah versi awal.':'Naskah final.',
        source:null,canEdit:wrong,canFinalize:wrong,createdAt}})
    }
    return route.fulfill({status:404,json:{}})
  })
  await page.goto('/')
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  await expect(page.getByRole('heading',{name:'Ringkasan hari ini'})).toBeVisible()
  await page.evaluate(()=>{location.hash='secretariat-title'})
  await page.getByRole('button',{name:'Pusat dokumen'}).click()
  await page.getByRole('button',{name:'Buka Arsip pembahasan'}).click()
  const detail=page.getByRole('region',{name:'Detail dokumen'})
  const mismatch=detail.getByText('Respons tidak cocok dengan arsip atau versi yang dipilih.')
  await expect(mismatch).toBeVisible()
  await expect(detail.getByText('Arsip lain, jangan tampilkan.')).toHaveCount(0)
  await expect(detail.getByRole('button',{name:'Unduh PDF'})).toHaveCount(0)
  await expect(detail.getByRole('button',{name:'Simpan versi baru'})).toHaveCount(0)
  phase='wrong-version'
  await detail.getByRole('button',{name:'Coba lagi'}).click()
  await expect(detail.getByText('Naskah final.',{exact:true})).toBeVisible()
  await expect(detail.getByRole('button',{name:'Unduh PDF'})).toBeVisible()
  await detail.getByRole('button',{name:'Riwayat versi'}).click()
  const older=detail.getByRole('button',{name:'Versi lebih lama'})
  const original=detail.getByRole('button',{name:'Versi 2 · Arsip pembahasan · Final'})
  const first=detail.getByRole('button',{name:'Versi 1 · Arsip pembahasan',exact:true})
  await expect(original).toBeVisible()
  await older.click()
  await expect(first).toBeVisible()
  await detail.getByRole('button',{name:'Versi lebih baru'}).click()
  await expect(original).toBeVisible()
  await expect(first).toHaveCount(0)
  await older.click()
  await first.click()
  await expect(mismatch).toBeVisible()
  await expect(detail.getByText('Arsip lain, jangan tampilkan.')).toHaveCount(0)
  await expect(detail.getByRole('button',{name:'Unduh PDF'})).toHaveCount(0)
  phase='correct'
  await detail.getByRole('button',{name:'Coba lagi'}).click()
  await expect(detail.getByText('Naskah versi awal.',{exact:true})).toBeVisible()
  await expect(detail.getByRole('heading',{name:'Arsip pembahasan'})).toBeFocused()
  await expect(detail.getByRole('button',{name:'Simpan versi baru'})).toHaveCount(0)
  await detail.getByRole('button',{name:'Buka versi terkini'}).click()
  await expect(detail.getByText('Naskah final.',{exact:true})).toBeVisible()
  await expect(detail.getByRole('heading',{name:'Arsip pembahasan'})).toBeFocused()
  if(await page.getByRole('dialog',{name:'Detail dokumen'}).count()){
    await page.keyboard.press('Escape')
    await expect(page.getByRole('button',{name:'Buka Arsip pembahasan'})).toBeFocused()
  }
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1)
})


test('Closing the document reader cancels a pending PDF and the next open can download normally',async({page})=>{
  const id='00000000-0000-4000-8000-000000000009'
  const record={id,category:'general',confidentiality:'office',kind:'document',title:'Arsip PDF',version:2,status:'final'}
  let markRequested!:()=>void
  let releaseRequest!:()=>void
  const firstRequest=new Promise<void>(resolve=>{markRequested=resolve})
  const release=new Promise<void>(resolve=>{releaseRequest=resolve})
  let exports=0
  await page.route(/\/secretariat\/[^/]+\/documents(?:\/.*|\?.*)?$/,async route=>{
    const url=new URL(route.request().url())
    if(url.pathname.endsWith('/documents'))return route.fulfill({json:{entries:[record],next:null,canRestrict:false}})
    if(url.pathname.endsWith('/'+id+'/pdf')){
      expect(route.request().postDataJSON()).toEqual({version:2})
      if(++exports===1){
        markRequested()
        await release
        await route.abort()
        return
      }
      return route.fulfill({body:'%PDF-1.7 synthetic',contentType:'application/pdf'})
    }
    if(url.pathname.endsWith('/'+id))return route.fulfill({json:{...record,content:'Naskah PDF.',
      source:null,canEdit:false,canFinalize:false,createdAt:'2026-12-19T01:00:00.000Z'}})
    return route.fulfill({status:404,json:{}})
  })
  await page.goto('/#secretariat-title')
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  await page.getByRole('button',{name:'Pusat dokumen'}).click()
  const row=page.getByRole('button',{name:'Buka Arsip PDF'})
  const detail=page.getByRole('region',{name:'Detail dokumen'})
  await row.click()
  try {
    await detail.getByRole('button',{name:'Unduh PDF'}).click()
    await firstRequest
    const canceled=page.waitForEvent('requestfailed',{predicate:r=>r.url().endsWith('/pdf'),timeout:5000})
    await detail.getByRole('button',{name:'Tutup detail'}).click()
    expect((await canceled).failure()?.errorText).toBe('net::ERR_ABORTED')
  } finally {releaseRequest()}
  await row.click()
  const [download]=await Promise.all([
    page.waitForEvent('download'),detail.getByRole('button',{name:'Unduh PDF'}).click(),
  ])
  expect(download.suggestedFilename()).toBe('dokumen-v2.pdf')
  expect(exports).toBe(2)
})
