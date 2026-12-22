import {expect,test} from '../support/office-test'

for(const colorScheme of ['light','dark'] as const) {
  test('Agenda preserves calendar contrast and fits date controls in '+colorScheme,async({page},info)=>{
    await page.emulateMedia({colorScheme})
    if(info.project.name==='mobile')await page.setViewportSize({width:320,height:720})
    await page.goto('/#agenda-title')
    await page.getByRole('button',{name:'Masuk',exact:true}).click()
    const agenda=page.getByRole('region',{name:'Agenda pimpinan'})
    await expect(agenda).toBeVisible()
    await expect(page.locator('html')).toHaveAttribute('data-theme',colorScheme)
    const week=agenda.getByRole('button',{name:'Minggu',exact:true})
    await week.click()
    await expect(week).toHaveAttribute('aria-pressed','true')
    const days=agenda.locator('.calendar-native-grid .calendar-day')
    await expect(days).toHaveCount(7)
    const ratio=(colors:{color:string;background:string})=>{
      const luminance=(color:string)=>{
        const channels=(color.match(/[0-9.]+/g)??[]).slice(0,3).map(v=>{
          const c=Number(v)/255
          return c<=0.04045?c/12.92:((c+0.055)/1.055)**2.4
        })
        return (channels[0]??0)*.2126+(channels[1]??0)*.7152+(channels[2]??0)*.0722
      }
      const fg=luminance(colors.color),bg=luminance(colors.background)
      return (Math.max(fg,bg)+.05)/(Math.min(fg,bg)+.05)
    }
    const colors=await week.evaluate(el=>{
      const s=getComputedStyle(el)
      return {color:s.color,background:s.backgroundColor,indicator:s.boxShadow}
    })
    expect(ratio(colors)).toBeGreaterThanOrEqual(4.5)
    expect(colors.indicator).toContain('inset')
    const sunday=days.last()
    const sundayDate=await sunday.getAttribute('data-date')
    expect(new Date(sundayDate+'T12:00:00Z').getUTCDay()).toBe(0)
    await days.first().click()
    await expect(sunday).toHaveAttribute('aria-pressed','false')
    expect(await sunday.locator('span').evaluate(el=>getComputedStyle(el).backgroundColor)).toBe('rgba(0, 0, 0, 0)')
    await sunday.click()
    await expect(sunday).toHaveAttribute('aria-pressed','true')
    const selected=await sunday.locator('span').evaluate(el=>{
      const s=getComputedStyle(el)
      return {color:s.color,background:s.backgroundColor}
    })
    expect(selected.background).toBe('rgb(165, 25, 37)')
    expect(ratio(selected)).toBeGreaterThanOrEqual(4.5)
    expect(await agenda.locator('.calendar-native-grid').evaluate(grid=>grid.scrollWidth-grid.clientWidth)).toBeLessThanOrEqual(1)
    expect(await days.evaluateAll(buttons=>buttons.every(button=>button.getBoundingClientRect().width>=24))).toBe(true)
    if(info.project.name==='mobile') {
      const chosen=page.locator('.executive-bottom a[aria-current="page"] .office-icon')
      await expect(chosen).toBeVisible()
      expect(await chosen.evaluate(el=>getComputedStyle(el).backgroundColor)).toBe(colorScheme==='dark'?'rgb(41, 36, 36)':'rgb(240, 237, 235)')
    }

    const filter=agenda.getByRole('button',{name:'Filter',exact:true})
    await filter.click()
    const filterSheet=page.getByRole('dialog',{name:'Filter agenda'})
    const date=filterSheet.getByLabel('Tanggal agenda')
    await expect(date).toBeVisible()
    expect(await date.evaluate(el=>parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(16)
    await page.keyboard.press('Escape')
    await expect(filter).toBeFocused()

    const add=agenda.getByRole('button',{name:'Tambah agenda',exact:true})
    await add.click()
    const editor=page.getByRole('dialog',{name:'Agenda baru'})
    const start=editor.getByLabel('Mulai (WIB)')
    const end=editor.getByLabel('Selesai (WIB)')
    await expect(start).toBeVisible()
    const [startRect,endRect,sheetRect]=await Promise.all([start.boundingBox(),end.boundingBox(),editor.boundingBox()])
    expect(startRect).toBeTruthy()
    expect(endRect).toBeTruthy()
    expect(sheetRect).toBeTruthy()
    if(!startRect||!endRect||!sheetRect)throw new Error('Date controls missing from visible editor')
    expect(startRect.x+startRect.width).toBeLessThanOrEqual(sheetRect.x+sheetRect.width)
    expect(endRect.x+endRect.width).toBeLessThanOrEqual(sheetRect.x+sheetRect.width)
    if(info.project.name==='mobile')expect(startRect.y+startRect.height).toBeLessThanOrEqual(endRect.y)
    const save=editor.getByRole('button',{name:'Simpan agenda'})
    await save.scrollIntoViewIfNeeded()
    await expect(save).toBeInViewport()
    await page.keyboard.press('Escape')
    await expect(add).toBeFocused()
  })
}
