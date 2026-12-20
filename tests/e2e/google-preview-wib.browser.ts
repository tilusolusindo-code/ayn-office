import {expect,test} from '@playwright/test'
import {googleCalendarPath} from '../../packages/contracts/src/google-calendar'

test.use({timezoneId:'America/Los_Angeles'})

test('Calendar preview retries locally, displays Jakarta time, and clears a revoked preview',async({page})=>{
  test.setTimeout(60000)
  const path=googleCalendarPath('ui-visual')
  const calls:string[]=[]
  let signedIn=false
  await page.route('**/api/v1/**',route=>route.fulfill({status:404,json:{error:{code:'not_found'}}}))
  await page.route('**/api/v1/auth/session',route=>{
    if(route.request().method()==='POST') { signedIn=true; return route.fulfill({status:204}) }
    if(!signedIn) return route.fulfill({status:401})
    return route.fulfill({json:{email:'owner@example.invalid',mandates:[{id:'fixture-owner',workspaceId:'ui-visual',
      workspaceName:'Kantor fixture',role:'owner',eventId:null,eventName:null,divisionId:null,divisionName:null,
      expiresAt:'2090-03-01T00:00:00Z'}]}})
  })
  await page.route(url=>url.hostname==='accounts.google.com'||url.hostname==='www.googleapis.com',route=>{
    calls.push('unexpected provider call')
    return route.abort()
  })
  await page.route(url=>url.pathname===path,route=>route.fulfill({json:{
    status:'connected',email:'owner@example.invalid',calendar:{id:'fixture',name:'Kalender sintetis',timeZone:'Asia/Jakarta'},
  }}))
  let previews=0
  await page.route(url=>url.pathname.startsWith(path+'/'),route=>{
    calls.push(route.request().method()+' '+new URL(route.request().url()).pathname)
    if(new URL(route.request().url()).pathname!==path+'/changes')return route.abort()
    previews++
    if(previews===1)return route.fulfill({status:503,json:{error:{code:'unavailable'}}})
    if(previews===3)return route.fulfill({status:401,json:{error:{code:'unauthorized'}}})
    return route.fulfill({json:{entries:[{id:'fixture-preview',etag:'fixture-1',title:'Agenda sintetis tengah malam',
      startsAt:'2090-01-01T16:30:00.000Z',endsAt:'2090-01-01T18:00:00.000Z'}],reviews:[],next:null,moreFromGoogle:false}})
  })
  await page.goto('/#agenda-title')
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  await page.getByText('Pengaturan Google Calendar',{exact:true}).click({timeout:15000})
  const panel=page.getByRole('region',{name:'Google Calendar'})
  await panel.getByText('Impor agenda dari Google',{exact:true}).click()
  await expect.poll(()=>previews).toBe(1)
  await expect(panel.getByText('Pratinjau kalender belum dapat dimuat. Coba lagi.')).toBeVisible()
  const reload=panel.getByRole('button',{name:'Muat ulang pratinjau AYN'})
  await reload.click()
  const item=panel.getByRole('article',{name:'Agenda sintetis tengah malam'})
  await expect(item).toContainText(/23[.:]30.*01[.:]00.*WIB/)
  page.once('dialog',async dialog=>{
    expect(dialog.message()).toMatch(/23[.:]30.*01[.:]00.*WIB/)
    await dialog.dismiss()
  })
  await item.getByRole('button',{name:'Impor ke agenda bersama'}).click()
  expect(previews).toBe(2)
  await reload.click()
  await expect(item).toHaveCount(0)
  await expect(panel.getByText('Masuk kembali untuk melihat pratinjau agenda.')).toBeVisible()
  expect(calls).toEqual(Array(3).fill('GET '+path+'/changes'))
})

test('Calendar all-day preview preserves date labels and never offers import',async({page})=>{
  test.setTimeout(75000)
  const path=googleCalendarPath('ui-visual')
  let signedIn=false, revoked=false
  const calls:string[]=[]
  await page.route('**/api/v1/**',route=>route.fulfill({status:404,json:{error:{code:'not_found'}}}))
  await page.route('**/api/v1/auth/session',route=>{
    if(route.request().method()==='POST'){signedIn=true;return route.fulfill({status:204})}
    if(!signedIn)return route.fulfill({status:401})
    return route.fulfill({json:{email:'owner@example.invalid',mandates:[{id:'fixture-owner',workspaceId:'ui-visual',
      workspaceName:'Kantor fixture',role:'owner',eventId:null,eventName:null,divisionId:null,divisionName:null,
      expiresAt:'2090-03-01T00:00:00Z'}]}})
  })
  await page.route(url=>url.hostname==='accounts.google.com'||url.hostname==='www.googleapis.com',route=>{
    calls.push('unexpected provider call')
    return route.abort()
  })
  await page.route(url=>url.pathname===path,route=>route.fulfill({json:{
    status:'connected',email:'owner@example.invalid',calendar:{id:'fixture',name:'Kalender sintetis',timeZone:'Asia/Jakarta'},
  }}))
  await page.route(url=>url.pathname.startsWith(path+'/changes'),route=>{
    const request=route.request(),url=new URL(request.url())
    calls.push(request.method()+' '+url.pathname+url.search)
    if(url.pathname===path+'/changes/pull'){
      if(revoked)return route.fulfill({status:401})
      return route.fulfill({json:{status:'current',allDayPreview:[
        {title:'Fixture seharian',startDate:'2090-01-01',endDateExclusive:'2090-01-03'},
      ]}})
    }
    if(url.pathname===path+'/changes'&&request.method()==='GET')
      return route.fulfill({json:{entries:[],reviews:[],next:null,moreFromGoogle:false}})
    return route.abort()
  })
  await page.goto('/#agenda-title')
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  await page.getByText('Pengaturan Google Calendar',{exact:true}).click({timeout:20000})
  const panel=page.getByRole('region',{name:'Google Calendar'})
  await panel.getByText('Impor agenda dari Google',{exact:true}).click()
  await panel.getByRole('checkbox',{name:'Sertakan pratinjau acara seharian dari Google'}).check()
  await panel.getByRole('button',{name:'Periksa perubahan di Google'}).click()
  const preview=panel.getByRole('region',{name:'Pratinjau acara seharian'})
  await expect(preview).toContainText(/Fixture seharian.*Seharian.*1.*2 Jan.*2090/)
  await expect(preview).not.toContainText(/3 Jan|WIB/)
  await expect(preview.getByRole('button')).toHaveCount(0)
  revoked=true
  await panel.getByRole('button',{name:'Periksa perubahan di Google'}).click()
  await expect(preview).toHaveCount(0)
  await expect(panel.getByText('Pratinjau tidak tersedia. Periksa sesi dan akses kalender.')).toBeVisible()
  expect(calls).toEqual([
    'GET '+path+'/changes?reviewPage=1',
    'POST '+path+'/changes/pull?previewAllDay=yes',
    'GET '+path+'/changes?reviewPage=1',
    'POST '+path+'/changes/pull?previewAllDay=yes',
  ])
})
