import {expect,test} from '../support/office-test'

test('Executive actions reopen the fresh authorized approval and never perform a decision',async({page})=>{
  const writes:string[]=[]
  await page.goto('/')
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  await expect(page.getByRole('heading',{name:'Ringkasan hari ini'})).toBeVisible()
  page.on('request',r=>{if(r.url().includes('/api/v1/')&&!['GET','HEAD'].includes(r.method()))writes.push(r.method())})
  await page.evaluate(()=>{location.hash='executive-report-title'})
  const actions=page.getByRole('region',{name:'Pengajuan yang bisa diputuskan'})
  await actions.getByRole('button',{name:/Penyesuaian jadwal koordinasi/}).click()
  await expect(page.getByRole('dialog',{name:'Penyesuaian jadwal koordinasi'})).toBeVisible()
  expect(new URL(page.url()).hash).toBe('#approval-title')
  expect(writes).toEqual([])
  await page.goBack()
  await expect(actions).toBeVisible()
  await page.route(/\/api\/v1\/approvals\/[^/?]+$/,route=>route.fulfill({json:{canSubmit:false,entries:[],next:null}}))
  await actions.getByRole('button',{name:/Penyesuaian jadwal koordinasi/}).click()
  await expect(page.getByText('Pengajuan tidak tersedia pada halaman awal mandat ini.')).toBeVisible()
  await expect(page.getByRole('dialog',{name:'Penyesuaian jadwal koordinasi'})).toHaveCount(0)
  expect(writes).toEqual([])
})
