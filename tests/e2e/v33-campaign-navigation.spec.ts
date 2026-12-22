import {expect,test} from '../support/office-test'

test('Campaign appears only for an active runtime capability on the current mandate',async({page},info)=>{
  let enabled=true
  await page.route(/\/api\/v1\/workspaces\/[^/]+\/v33-capabilities\?/,async route=>{
    const url=new URL(route.request().url())
    expect(url.searchParams.has('mandateId')).toBe(true)
    if(!enabled)return route.fulfill({status:404})
    return route.fulfill({json:{campaign:true,catalogGis:false,annualAgenda:false,annualCash:false}})
  })
  await page.goto('/')
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  if(info.project.name==='mobile')await page.getByRole('navigation',{name:'Navigasi utama mobile'}).getByRole('link',{name:'Menu'}).click()
  await page.getByRole('link',{name:'Operasi kampanye',exact:true}).first().click()
  await expect(page.getByRole('heading',{name:'Operasi kampanye',exact:true})).toBeVisible()
  await expect(page.getByRole('region',{name:'Register kegiatan dan kunjungan',exact:true})).toBeVisible()
  await expect(page.getByRole('heading',{name:'Operasi kampanye sintetis'})).toHaveCount(0)
  enabled=false
  await page.reload()
  const login=page.getByRole('button',{name:'Masuk',exact:true})
  if(await login.isVisible())await login.click()
  if(info.project.name==='mobile')await page.getByRole('navigation',{name:'Navigasi utama mobile'}).getByRole('link',{name:'Menu'}).click()
  await expect(page.getByRole('link',{name:'Operasi kampanye',exact:true})).toHaveCount(0)
  await expect(page.getByRole('region',{name:'Register kegiatan dan kunjungan',exact:true})).toHaveCount(0)
})
