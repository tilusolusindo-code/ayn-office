import {expect,test} from '../support/office-test'

test('Compare shows only two exact versions and hides stale results when access changes',async({page})=>{
  const id='00000000-0000-4000-8000-000000000004'
  const createdAt='2026-12-19T01:00:00.000Z'
  const item={id,category:'general',confidentiality:'office',kind:'document',title:'Risalah sintetis',version:2,status:'draft'}
  let denied=false
  await page.route(/\/secretariat\/[^/]+\/documents(?:\/.*|\?.*)?$/,route=>{
    const url=new URL(route.request().url()), version=Number(url.searchParams.get('version')??2)
    if(url.pathname.endsWith('/documents'))return route.fulfill({json:{entries:[item],next:null,canRestrict:false}})
    if(url.pathname.endsWith('/'+id+'/history'))return route.fulfill({json:{entries:[2,1].map(version=>({version,title:item.title,status:'draft',createdAt})),next:null}})
    if(url.pathname.endsWith('/'+id)){
      if(denied&&version===1)return route.fulfill({status:403,json:{error:'forbidden'}})
      return route.fulfill({json:{...item,version,content:version===1?'Rencana awal.':'Rencana revisi.',source:null,canEdit:false,canFinalize:false,createdAt}})
    }
    return route.fulfill({status:404,json:{}})
  })
  await page.goto('/')
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  await page.evaluate(()=>{location.hash='secretariat-title'})
  await page.getByRole('button',{name:'Pusat dokumen'}).click()
  await page.getByRole('button',{name:'Buka Risalah sintetis'}).click()
  const detail=page.getByRole('region',{name:'Detail dokumen'})
  await detail.getByRole('button',{name:'Riwayat versi'}).click()
  await detail.getByRole('button',{name:'Bandingkan versi 1'}).click()
  const comparison=detail.getByRole('region',{name:'Perbandingan versi dokumen'})
  await expect(comparison.locator('del')).toHaveText('Rencana awal.')
  await expect(comparison.locator('ins')).toHaveText('Rencana revisi.')
  await detail.getByRole('button',{name:'Tutup perbandingan'}).click()
  denied=true
  await detail.getByRole('button',{name:'Bandingkan versi 1'}).click()
  await expect(detail.getByText('Kedua versi tidak dapat dibandingkan')).toBeVisible()
  await expect(comparison).toHaveCount(0)
})
