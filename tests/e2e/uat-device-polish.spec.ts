import {expect,test} from '../support/office-test'

test('Date controls and action rows stay inside narrow report; keyboard focus remains visible',async({page})=>{
  await page.setViewportSize({width:320,height:680})
  await page.goto('/')
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  await page.evaluate(()=>{location.hash='executive-report-title'})
  const report=page.getByRole('region',{name:'Laporan eksekutif'})
  const field=report.getByLabel('Tanggal laporan agenda')
  await expect(field).toBeVisible()
  const boxes=await field.evaluate(el=>[el.getBoundingClientRect().toJSON(),el.parentElement!.getBoundingClientRect().toJSON()])
  expect(boxes[0].right).toBeLessThanOrEqual(boxes[1].right+1)
  expect(boxes[0].width).toBeGreaterThan(140)
  const heading=report.getByRole('heading',{name:'Laporan eksekutif',exact:true})
  await expect(heading).toBeFocused()
  expect(await heading.evaluate(el=>getComputedStyle(el).outlineStyle)).toBe('none')
  await field.focus()
  expect(await field.evaluate(el=>getComputedStyle(el).outlineStyle)).not.toBe('none')
  const pending=report.getByRole('region',{name:'Pengajuan yang bisa diputuskan'})
  const row=pending.getByRole('button',{name:/Penyesuaian jadwal koordinasi/})
  await expect(row).toBeVisible()
  await expect(row.locator('time')).toContainText('WIB')
  await expect(report.getByRole('button',{name:'Perbarui agenda dan antrean'}).locator('svg path')).toBeVisible()
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(321)
})

test('Installed-client build label reads only the served document, not a query parameter',async({page})=>{
  await page.route('**/?build=wrong',async route=>{
    const original=await route.fetch()
    const html=await original.text()
    const sha='46203105a035952b80b93731380a94c543f95ce3'
    const marker=/<meta name="ayn-staging-build" content=""\s*\/?>/
    expect(html).toMatch(marker)
    await route.fulfill({response:original,body:html.replace(marker,'<meta name="ayn-staging-build" content="'+sha+'" />')})
  })
  await page.goto('/?build=wrong')
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  await page.evaluate(()=>{location.hash='workspace-account'})
  await page.getByText('Keamanan dan bantuan',{exact:true}).click()
  await expect(page.getByText('Build staging: 4620310',{exact:true})).toBeVisible()
})

test('Handover queue distinguishes pending links from accepted links and regular invitations',async({page})=>{
  const when='2030-01-01T03:00:00.000Z'
  await page.route(/\/api\/v1\/access\/delegation\/[^/]+\/invitations(?:\?.*)?$/,route=>route.fulfill({json:{
    entries:[
      {id:'ordinary',email:'regular@example.invalid',role:'assistant',status:'active',replacesMandateId:null,issuedAt:when,expiresAt:when,membershipExpiresAt:when,eventName:null,divisionName:null},
      {id:'accepted',email:'accepted@example.invalid',role:'assistant',status:'accepted',replacesMandateId:'old',issuedAt:when,expiresAt:when,membershipExpiresAt:when,eventName:null,divisionName:null},
      {id:'pending',email:'pending@example.invalid',role:'assistant',status:'active',replacesMandateId:'other',issuedAt:when,expiresAt:when,membershipExpiresAt:when,eventName:null,divisionName:null},
    ],next:null,
  }}))
  await page.goto('/')
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  await page.evaluate(()=>{location.hash='invitation-title'})
  const history=page.getByRole('region',{name:'Riwayat undangan'})
  await expect(history.getByText(/1 menunggu · 1 diterima/)).toBeVisible()
  await history.getByRole('button',{name:'Menunggu penerus'}).click()
  await expect(history.getByText('pending@example.invalid')).toBeVisible()
  await expect(history.getByText('regular@example.invalid')).toHaveCount(0)
  await expect(history.getByText('accepted@example.invalid')).toHaveCount(0)
  await expect(history.getByText(/Tautan sampai.*WIB/)).toBeVisible()
})
