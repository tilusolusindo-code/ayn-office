import {expect,test} from '@playwright/test'
import type {Page} from '@playwright/test'
import {dayWindow,openGoogleSeriesRuntime} from '../support/google-series-runtime'

type Runtime=Awaited<ReturnType<typeof openGoogleSeriesRuntime>>
const base='/api/v1/workspaces/office/integrations/google'

/** Presentation is local; every Calendar/Agenda call is forwarded to the real native runtime. */
async function bridge(page:Page,runtime:Runtime,calls:{path:string;body:unknown;status:number}[],signedIn:()=>boolean=()=>true){
  let session=false
  await page.route('**/api/v1/**',async route=>{
    const request=route.request(),url=new URL(request.url())
    expect(url.hostname).toBe('127.0.0.1')
    if(url.pathname==='/api/v1/health')return route.fulfill({json:{status:'ok',appName:'AYN Office rehearsal'}})
    if(url.pathname==='/api/v1/auth/session'){
      if(request.method()==='POST')session=true
      return session?route.fulfill({json:{email:'owner@example.invalid',mandates:[{
        id:'owner-office',workspaceId:'office',workspaceName:'Synthetic',role:'owner',eventId:null,eventName:null,
        divisionId:null,divisionName:null,expiresAt:new Date(runtime.expiry*1000).toISOString(),
      }]}}):route.fulfill({status:401,json:{error:{code:'unauthorized'}}})
    }
    const response=await runtime.forward(url,request.method(),request.headers(),request.postData(),signedIn())
    const body=await response.text()
    if(request.method()==='POST'&&url.pathname.includes('/changes/')&&!url.pathname.endsWith('/changes/pull'))
      calls.push({path:url.pathname.slice(base.length),body:request.postDataJSON(),status:response.status})
    await route.fulfill({status:response.status,headers:{'Content-Type':response.headers.get('Content-Type')??'application/json'},body})
  })
}

async function openSeries(page:Page){
  await page.goto('about:blank') // a hash-only navigation would keep the previous page state
  await page.goto('/#agenda-title')
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  await page.getByText('Pengaturan Google Calendar',{exact:true}).click()
  const panel=page.getByRole('region',{name:'Google Calendar'})
  await expect(panel.getByText('Kalender tujuan: Kalender Sintetis')).toBeVisible({timeout:20_000})
  await panel.getByText('Impor agenda dari Google').click()
  const series=panel.getByRole('region',{name:'Seri berulang Google'})
  await expect(series).toBeVisible()
  return series
}
async function search(series:ReturnType<Page['getByRole']>,from=dayWindow.from,to=dayWindow.to){
  await series.getByLabel('Dari tanggal').fill(from)
  await series.getByLabel('Sampai tanggal').fill(to)
  await series.getByRole('button',{name:'Cari seri berulang'}).click()
}
const noOverflow=(page:Page)=>expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth)).toBe(true)

test('discovery, preview, consent and imports use server ids only, for dates and timestamps',async({page})=>{
  test.skip(process.env.AYN_GOOGLE_SERIES_REHEARSAL!=='1','Use playwright.google-series.config.ts for the disposable loopback fixture')
  test.setTimeout(120_000)
  const runtime=await openGoogleSeriesRuntime('http://127.0.0.1:4375')
  const calls:{path:string;body:unknown;status:number}[]=[]
  try{
    await bridge(page,runtime,calls)
    const series=await openSeries(page)

    // Nothing is requested until the operator asks, and the window is validated before any request.
    expect(calls).toHaveLength(0)
    await series.getByLabel('Dari tanggal').fill('2091-01-10')
    await series.getByLabel('Sampai tanggal').fill('2091-01-01')
    await expect(series.getByRole('alert')).toHaveText('Tanggal akhir tidak boleh sebelum tanggal mulai.')
    await expect(series.getByRole('button',{name:'Cari seri berulang'})).toBeDisabled()
    await series.getByLabel('Dari tanggal').fill('2090-12-01')
    await series.getByLabel('Sampai tanggal').fill('2091-02-01')
    await expect(series.getByRole('alert')).toHaveText('Rentang maksimal 31 hari.')

    // Empty provider result is a state of its own, not a cancellation.
    runtime.state.empty=true
    await search(series)
    await expect(series.getByText('Tidak ada seri berulang pada rentang ini.')).toBeVisible()
    runtime.state.empty=false
    runtime.state.discoveryMore=true
    await search(series)
    await expect(series.getByText(/Seri yang tidak tampil bukan berarti dibatalkan/)).toBeVisible()
    runtime.state.discoveryMore=false
    await search(series)
    expect(calls.at(-1)).toMatchObject({path:'/changes/series-discovery',status:200,
      body:{fromDate:dayWindow.from,toDateExclusive:'2091-01-06'}})
    const dateGroup=series.getByRole('group',{name:'Seri seharian'}),timedGroup=series.getByRole('group',{name:'Seri bertimestamp'})
    await expect(dateGroup.getByRole('radio',{name:'Rapat rutin seharian'})).toBeVisible()
    await expect(timedGroup.getByRole('radio',{name:'Briefing rutin'})).toBeVisible()
    await expect(series).not.toContainText('ui-day-series')

    // All-day series: dates stay civil dates and the last displayed day is the day before the exclusive end.
    await dateGroup.getByRole('radio',{name:'Rapat rutin seharian'}).check()
    await series.getByRole('button',{name:'Lihat kejadian'}).click()
    const events=series.getByRole('region',{name:'Kejadian Rapat rutin seharian'})
    await expect(events.getByText('Seharian · 28 Des 2090')).toBeVisible()
    await expect(events.getByText(/Seharian · 31 Des 2090.+1 Jan 2091/)).toBeVisible()
    await expect(events.getByText(/Dibatalkan di Google/)).toBeVisible()
    await expect(events).not.toContainText('Jangan tampilkan')
    expect(events.getByRole('checkbox')).toHaveCount(3) // two occurrences plus the consent box
    const consent=events.getByRole('checkbox',{name:/Saya setuju/})
    const commit=events.getByRole('button',{name:/Impor kejadian terpilih/})
    await expect(commit).toBeDisabled()
    await events.getByRole('checkbox',{name:/Rapat rutin seharian · Seharian · 28 Des 2090/}).check()
    await expect(commit).toBeDisabled() // selection alone is not consent
    await consent.check()
    await expect(commit).toBeEnabled()

    // Google changes between preview and import: stale revision is refused and never retried.
    runtime.state.dayEtag='"day-moved"'
    const importsBefore=calls.filter(c=>c.path==='/changes/recurring-day-import').length
    await commit.click()
    await expect(series.getByText('Pratinjau sudah berubah di Google. Periksa kembali sebelum mengimpor.')).toBeVisible()
    expect(calls.filter(c=>c.path==='/changes/recurring-day-import')).toHaveLength(importsBefore+1)
    expect(calls.findLast(c=>c.path==='/changes/recurring-day-import')?.status).toBe(409)
    await expect(consent).not.toBeChecked()
    await expect(commit).toBeDisabled()

    // Truncated Google pages are never importable.
    runtime.state.truncate=true
    await series.getByRole('button',{name:'Lihat kejadian'}).click()
    await expect(series.getByText(/Hasil terpotong/)).toBeVisible()
    await expect(events.getByRole('checkbox',{name:/Saya setuju/})).toBeDisabled()
    runtime.state.truncate=false
    await series.getByRole('button',{name:'Lihat kejadian'}).click()

    await events.getByRole('checkbox',{name:/Rapat rutin seharian · Seharian · 28 Des 2090/}).check()
    await events.getByRole('checkbox',{name:/Kejadian ui-day-2 · Seharian · 31 Des 2090/}).check()
    await consent.check()
    await commit.click()
    await expect(series.getByText('2 salinan ditambahkan, 0 sudah ada.')).toBeVisible()
    const dayImport=calls.findLast(c=>c.path==='/changes/recurring-day-import')!
    expect(dayImport.status).toBe(201)
    expect(dayImport.body).toEqual({seriesId:'ui-day-series',fromDate:dayWindow.from,toDateExclusive:'2091-01-06',
      mandateId:'owner-office',consent:true,selected:[
        {id:expect.stringMatching(/^[a-f0-9]{64}$/),revision:expect.stringMatching(/^[a-f0-9]{64}$/)},
        {id:expect.stringMatching(/^[a-f0-9]{64}$/),revision:expect.stringMatching(/^[a-f0-9]{64}$/)}]})
    const copies=series.getByRole('region',{name:'Salinan seharian'})
    await expect(copies.getByText('Rapat rutin seharian · Seharian · 28 Des 2090')).toBeVisible()
    await expect(copies.getByText(/Kejadian ui-day-2 · Seharian · 31 Des 2090.+1 Jan 2091/)).toBeVisible()
    await noOverflow(page)

    // Timed series: existing Agenda path, not a date-only copy.
    await timedGroup.getByRole('radio',{name:'Briefing rutin'}).check()
    await series.getByRole('button',{name:'Lihat kejadian'}).click()
    const timed=series.getByRole('region',{name:'Kejadian Briefing rutin'})
    await expect(timed.getByText(/29 Des 2090.+13\.00.+14\.00 WIB/)).toBeVisible()
    await timed.getByRole('checkbox',{name:/Briefing rutin · .*29 Des 2090/}).check()
    await timed.getByRole('checkbox',{name:/Saya setuju/}).check()
    await timed.getByRole('button',{name:/Impor kejadian terpilih/}).click()
    await expect(series.getByText('1 salinan ditambahkan, 0 sudah ada.')).toBeVisible()
    const timedImport=calls.findLast(c=>c.path==='/changes/recurring-import')!
    expect(timedImport.status).toBe(201)
    expect(timedImport.body).toMatchObject({seriesId:'ui-timed-series',from:'2090-12-27T00:00:00+07:00',
      toExclusive:'2091-01-06T00:00:00+07:00',mandateId:'owner-office',consent:true})
    await runtime.db.exec('RESET ROLE')
    expect((await runtime.db.query("SELECT title FROM ayn_office.agenda_entries WHERE title='Briefing rutin'")).rows).toHaveLength(1)
    await noOverflow(page)
  }finally{await runtime.dispose()}
})

test('unavailable and signed-out states do not read as cancellations or leak control',async({page})=>{
  test.skip(process.env.AYN_GOOGLE_SERIES_REHEARSAL!=='1','Use playwright.google-series.config.ts for the disposable loopback fixture')
  test.setTimeout(90_000)
  const off=await openGoogleSeriesRuntime('http://127.0.0.1:4375',{features:false})
  const calls:{path:string;body:unknown;status:number}[]=[]
  try{
    await bridge(page,off,calls)
    const series=await openSeries(page)
    await search(series)
    // The disabled loopback runtime is an opaque 503, never a "no series" or "cancelled" reading.
    await expect(series.getByText('Layanan Google Calendar belum tersedia. Coba lagi nanti.')).toBeVisible()
    expect(calls.map(c=>c.status)).toEqual([503])
    await expect(series.getByRole('radio')).toHaveCount(0)
    await expect(series.getByText('Tidak ada seri berulang pada rentang ini.')).toHaveCount(0)
  }finally{await off.dispose()}

  const on=await openGoogleSeriesRuntime('http://127.0.0.1:4375')
  let live=true
  try{
    await page.unrouteAll({behavior:'ignoreErrors'})
    await bridge(page,on,calls,()=>live)
    const series=await openSeries(page)
    // A calendar that is not the verified WIB calendar is a real 404 from the native runtime.
    on.state.timezone='America/Los_Angeles'
    await search(series)
    await expect(series.getByText('Seri berulang tidak tersedia untuk kalender atau akses ini.')).toBeVisible()
    expect(calls.at(-1)?.status).toBe(404)
    on.state.timezone='Asia/Jakarta'
    live=false
    await search(series)
    await expect(series.getByText('Masuk kembali untuk melanjutkan.')).toBeVisible()
    await noOverflow(page)
  }finally{await on.dispose()}
})
