import {expect,test} from '../support/office-test'

test('Organization shows direct scoped expiry and preserves the explicit renewal dialog',async({page})=>{
  const expiry=(days:number)=>new Date(Date.now()+days*86_400_000).toISOString()
  await page.route(/\/api\/v1\/access\/delegation\/[^/]+\/mandates(?:\?.*)?$/,route=>{
    expect(new URL(route.request().url()).searchParams.get('includeSummary')).toBe('yes')
    return route.fulfill({json:{
    entries:[
      {id:'two',email:'later@example.invalid',role:'member',eventName:null,divisionName:null,expiresAt:expiry(24)},
      {id:'one',email:'soon@example.invalid',role:'assistant',eventName:null,divisionName:null,expiresAt:expiry(3)},
    ],next:'more',
    summary:{observedAt:new Date().toISOString(),active:25,endingWithin7Days:3,endingWithin30Days:6},
    }})
  })
  await page.goto('/')
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  await page.evaluate(()=>{location.hash='invitation-title'})
  await page.getByRole('button',{name:'Mandat aktif',exact:true}).click()
  const mandates=page.getByRole('region',{name:'Mandat anggota aktif'})
  const full=mandates.getByRole('region',{name:'Ringkasan mandat langsung',exact:true})
  await expect(full).toContainText('25 mandat langsung aktif')
  await expect(full).toContainText('7 hari: 3 · 30 hari: 6')
  await expect(mandates.getByRole('region',{name:'Ringkasan halaman mandat'})).toContainText('2 mandat langsung di halaman ini')
  await mandates.getByRole('button',{name:/7 hari · 1/}).click()
  await expect(mandates.getByText('soon@example.invalid')).toBeVisible()
  await expect(mandates.getByText('later@example.invalid')).toHaveCount(0)
  await mandates.getByRole('button',{name:'Perpanjang mandat',exact:true}).click()
  const renewal=page.getByRole('dialog',{name:'Perpanjang mandat'})
  await expect(renewal).toBeVisible()
  await renewal.getByRole('button',{name:'Tutup panel'}).click()
  await mandates.getByRole('button',{name:/30 hari · 2/}).click()
  await expect(mandates.getByText('later@example.invalid')).toBeVisible()
})

test('Organization keeps the legacy page when an older Worker rejects the summary opt-in',async({page})=>{
  const requests:string[]=[]
  await page.route(/\/api\/v1\/access\/delegation\/[^/]+\/mandates(?:\?.*)?$/,route=>{
    const search=new URL(route.request().url()).search
    requests.push(search)
    if(search)return route.fulfill({status:400,json:{error:{code:'invalid_request'}}})
    return route.fulfill({json:{
      entries:[{id:'fixture-one',email:'legacy-only@example.invalid',role:'assistant',
        eventName:null,divisionName:null,expiresAt:new Date(Date.now()+86_400_000).toISOString()}],
      next:null,
    }})
  })
  await page.goto('/')
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  await page.evaluate(()=>{location.hash='invitation-title'})
  await page.getByRole('button',{name:'Mandat aktif',exact:true}).click()
  const mandates=page.getByRole('region',{name:'Mandat anggota aktif'})
  await expect(mandates.getByText('legacy-only@example.invalid')).toBeVisible()
  await expect(mandates.getByRole('region',{name:'Ringkasan mandat langsung',exact:true})).toHaveCount(0)
  await expect(mandates.getByRole('region',{name:'Ringkasan halaman mandat'})).toContainText('1 mandat langsung di halaman ini')
  expect(requests).toEqual(['?includeSummary=yes',''])
})
