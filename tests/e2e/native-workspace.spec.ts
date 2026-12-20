import {expect,test} from '@playwright/test'

test('ruang kerja native menjaga warna sistem, navigasi, dan lembar modal',async({page},info)=>{
  await page.setViewportSize(info.project.name==='mobile'?{width:360,height:800}:{width:1280,height:900})
  const external:string[]=[]
  page.on('request',request=>{
    const url=new URL(request.url())
    if(url.protocol.startsWith('http')&&url.hostname!=='127.0.0.1') external.push(url.origin)
  })
  await page.emulateMedia({colorScheme:'dark'})
  await page.goto('/')
  const theme=page.locator('meta[name="theme-color"]')
  await expect(theme).toHaveAttribute('content','#191b1f')
  await expect(page.locator('meta[name="apple-mobile-web-app-status-bar-style"]')).toHaveAttribute('content','black-translucent')
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  await expect(page.getByRole('heading',{name:'Ringkasan kantor'})).toBeVisible()
  for(const [hash,title] of [['agenda-title','Agenda pimpinan'],['team-office-title','Tugas'],['finance-title','Keuangan'],
    ['secretariat-title','Sekretariat'],['approval-title','Persetujuan administratif'],['gis-title','Peta wilayah']] as const){
    await page.evaluate(id=>{location.hash=id},hash)
    await expect(page.getByRole('heading',{name:title,exact:true})).toBeVisible()
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1)).toBe(true)
  }
  await expect(page.getByRole('region',{name:'Peta wilayah dan lokasi sintetis',includeHidden:true})).toHaveAttribute('data-map-state',/ready|fallback/)
  const filters=page.getByRole('button',{name:/Filter peta/})
  await filters.click()
  await expect(page.getByRole('dialog',{name:'Filter peta',exact:true})).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(filters).toBeFocused()
  await page.emulateMedia({colorScheme:'light'})
  await expect(theme).toHaveAttribute('content','#ffffff')
  expect(external).toEqual([])
})
