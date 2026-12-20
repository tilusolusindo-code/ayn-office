import {expect,test} from '@playwright/test'

test('Agenda bulanan tidak mengecat tanggal tanpa agenda aktif dalam dua tema',async({page})=>{
  await page.goto('/')
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  await page.evaluate(()=>{location.hash='agenda-title'})
  await page.getByRole('button',{name:'Bulan',exact:true}).click()
  const month=page.getByLabel('Kalender bulanan')
  const empty=month.locator('button[data-in-period=true] i[data-agenda=false]').first()
  await expect(empty).toBeAttached()
  const active=month.locator('button[data-in-period=true] i[data-agenda=true]').first()
  await expect(active).toBeVisible()
  for (const mode of ['light','dark'] as const){
    await page.emulateMedia({colorScheme:mode})
    await expect(page.locator('html')).toHaveAttribute('data-theme',mode)
    await expect(empty).toHaveCSS('background-color','rgba(0, 0, 0, 0)')
    await expect(active).not.toHaveCSS('background-color','rgba(0, 0, 0, 0)')
  }
})
