import {expect,test} from '../support/office-test'

const expiry=()=>new Date(Date.now()+10*86_400_000).toISOString()

async function openMandates(page:import('@playwright/test').Page,views:string[]) {
  await page.route(/\/api\/v1\/access\/delegation\/[^/]+\/mandates(?:\?.*)?$/,route=>{
    views.push(new URL(route.request().url()).searchParams.get('view')??'direct')
    return route.fulfill({json:{entries:[
      {id:'lead',email:'lead@example.invalid',role:'event_lead',eventName:'Event sintetis',divisionName:null,expiresAt:expiry()},
    ],next:null}})
  })
  await page.goto('/')
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  await page.evaluate(()=>{location.hash='invitation-title'})
  await page.getByRole('button',{name:'Mandat aktif',exact:true}).click()
  return page.getByRole('region',{name:'Mandat anggota aktif'})
}

test('owner changes a role after an explicit confirmation and sees the whole tree on request',async({page})=>{
  const views:string[]=[]
  let body:unknown
  await page.route(/\/mandates\/lead\/role$/,route=>{
    body=route.request().postDataJSON()
    return route.fulfill({status:204})
  })
  const mandates=await openMandates(page,views)
  await expect(mandates.getByText('lead@example.invalid')).toBeVisible()
  expect(views).toEqual(['direct'])
  const toggle=mandates.getByRole('button',{name:'Tampilkan semua bawahan'})
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed','true')
  await expect.poll(()=>views.includes('tree')).toBe(true)
  await mandates.getByRole('button',{name:'Ubah peran',exact:true}).click()
  const dialog=page.getByRole('dialog',{name:'Ubah peran'})
  await expect(dialog).toContainText('tanpa undangan atau penerimaan')
  await dialog.getByRole('button',{name:'Ya, ubah peran'}).click()
  // The empty choice is blocked by the form itself: nothing is sent.
  await expect(dialog).toBeVisible()
  expect(body).toBeUndefined()
  await dialog.getByLabel('Peran baru').selectOption('treasurer')
  await dialog.getByRole('button',{name:'Ya, ubah peran'}).click()
  await expect(mandates.getByText(/Peran diubah\./)).toBeVisible()
  expect(body).toEqual({expectedRole:'event_lead',role:'treasurer'})
})

test('a member with active subordinates is refused with a plain explanation',async({page})=>{
  await page.route(/\/mandates\/lead\/role$/,route=>route.fulfill({status:409,json:{error:{code:'has_children'}}}))
  const mandates=await openMandates(page,[])
  await mandates.getByRole('button',{name:'Ubah peran',exact:true}).click()
  const dialog=page.getByRole('dialog',{name:'Ubah peran'})
  await dialog.getByLabel('Peran baru').selectOption('assistant')
  await dialog.getByRole('button',{name:'Ya, ubah peran'}).click()
  await expect(dialog.getByRole('status').getByText(/masih punya bawahan aktif/)).toBeVisible()
})
