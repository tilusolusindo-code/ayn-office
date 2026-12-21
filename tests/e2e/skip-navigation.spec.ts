import {expect,test} from '../support/office-test'

test('Pintasan keyboard melewati navigasi tanpa mengubah rute atau riwayat',async({page},info)=>{
  await page.goto('/')
  await page.keyboard.press('Tab')
  const skip=page.getByRole('link',{name:'Langsung ke konten'})
  await expect(skip).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('main')).toBeFocused()
  await expect(page).not.toHaveURL(/#main-content$/)
  await page.getByRole('button',{name:'Masuk',exact:true}).click()

  if(info.project.name==='mobile') {
    await page.getByRole('navigation',{name:'Navigasi utama mobile'}).getByRole('link',{name:'Menu'}).click()
  }
  await page.getByRole('link',{name:'Laporan eksekutif',exact:true}).click()
  const report=page.getByRole('region',{name:'Laporan eksekutif'})
  await expect(report).toBeVisible()
  const historyLength=await page.evaluate(()=>history.length)

  await skip.focus()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/#executive-report-title$/)
  expect(await page.evaluate(()=>history.length)).toBe(historyLength)
  await expect(report).toBeVisible()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button',{name:'Kembali',exact:true})).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading',{name:info.project.name==='mobile'?'Ruang kerja':'Ringkasan hari ini',exact:true})).toBeFocused()
})
