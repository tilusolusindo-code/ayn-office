import {expect,test} from '@playwright/test'

test.describe.configure({timeout:60_000}) // Budget includes mobile Chromium fixture startup.

test('Reader withholds mismatched details and retries the exact requested historic version',async({page})=>{
  const id='00000000-0000-4000-8000-000000000005'
  const elsewhere='00000000-0000-4000-8000-000000000006'
  const createdAt='2026-12-19T01:00:00.000Z'
  const record={id,category:'general',confidentiality:'office',kind:'document',title:'Arsip pembahasan',version:2,status:'final'}
  let phase:'wrong-document'|'wrong-version'|'correct'='wrong-document'
  await page.route(/\/secretariat\/[^/]+\/documents(?:\/.*|\?.*)?$/,route=>{
    const url=new URL(route.request().url())
    if(url.pathname.endsWith('/documents'))return route.fulfill({json:{entries:[record],next:null,canRestrict:false}})
    if(url.pathname.endsWith('/'+id+'/history'))return route.fulfill({json:{entries:[2,1].map(version=>({
      version,title:record.title,status:version===2?'final':'draft',createdAt,
    })),next:null}})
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
  await detail.getByRole('button',{name:'Versi 1 · Arsip pembahasan',exact:true}).click()
  await expect(mismatch).toBeVisible()
  await expect(detail.getByText('Arsip lain, jangan tampilkan.')).toHaveCount(0)
  await expect(detail.getByRole('button',{name:'Unduh PDF'})).toHaveCount(0)
  phase='correct'
  await detail.getByRole('button',{name:'Coba lagi'}).click()
  await expect(detail.getByText('Naskah versi awal.',{exact:true})).toBeVisible()
  await expect(detail.getByRole('button',{name:'Simpan versi baru'})).toHaveCount(0)
})
