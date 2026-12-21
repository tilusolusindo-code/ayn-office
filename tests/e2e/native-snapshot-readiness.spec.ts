import {expect,test} from '../support/office-test'
import {annualAgendaRuntimeListPath} from '../../packages/contracts/src/annual-agenda-runtime'
import {nativeSnapshotReadinessPath,nativeSnapshotReadinessResponse} from '../../packages/contracts/src/native-snapshot-readiness'

test('opens native readiness on demand and reports exact WIB milestones without implying output',async({page})=>{
  const workspace='ui-visual',mandateId='ui-owner',name='Kesiapan snapshot harian'
  const list=annualAgendaRuntimeListPath(workspace)
  const path=new URL(nativeSnapshotReadinessPath(workspace,mandateId,'2026-12-20'),'http://localhost').pathname
  let listVisible=true
  const requests:string[]=[]
  let resume=()=>{}
  const first=new Promise<void>(resolve=>{resume=resolve})
  await page.route(url=>url.pathname===list,route=>route.fulfill(listVisible
    ?{json:{entries:[],hasMore:false,role:'owner'}}
    :{status:404,json:{error:{code:'not_found'}}}))
  await page.route(url=>url.pathname===path,async route=>{
    const query=new URL(route.request().url()).searchParams
    expect(route.request().method()).toBe('GET')
    expect(query.get('mandateId')).toBe(mandateId)
    const date=query.get('date')!
    expect([...query.keys()].sort()).toEqual(['date','mandateId'])
    requests.push(date)
    if(requests.length===1)await first
    if(requests.length===2)return route.fulfill({status:401,json:{error:{code:'unauthorized'}}})
    if(requests.length===3)return route.fulfill({status:404,json:{error:{code:'not_found'}}})
    if(requests.length===4)return route.fulfill({status:503,json:{error:{code:'unavailable'}}})
    const end=Date.parse(date+'T00:00:00+07:00')
    const iso=(ms:number)=>new Date(ms).toISOString()
    const subsequent=requests.length>4
    return route.fulfill({json:nativeSnapshotReadinessResponse.parse({
      businessDate:date,timezone:'Asia/Jakarta',scope:'current_native_office_agenda_only',
      window:{from:iso(end-86_400_000),toExclusive:iso(end)},
      checkedAt:iso(end+(subsequent?7:2)*3_600_000),
      captureDueAt:iso(end+3*3_600_000),publicationDueAt:iso(end+6*3_600_000),
      phase:subsequent?'publication_due':'before_capture',
      status:subsequent?'post_cutoff_change_observed':'not_due',
      historicalPayloadAvailable:false,publicationAvailable:false,
      missingEvidence:['authoritative_source_completeness','prior_agenda_state_at_cutoff','validated_snapshot_and_publication_receipt'],
    })})
  })

  await page.goto('/#executive-report-title')
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  const panel=page.getByRole('region',{name})
  await expect(panel).toBeVisible({timeout:15_000})
  expect(requests).toHaveLength(0)
  await expect(panel.getByText(/03.00 WIB, publikasi 06.00 WIB/)).toBeVisible()
  await panel.getByRole('button',{name:'Periksa kesiapan'}).click()
  await expect(panel.getByRole('status')).toContainText('Memeriksa sumber Agenda')
  resume()
  await expect(panel.getByRole('status')).toContainText('belum tiba')
  await expect(panel.getByText('Tidak ada angka historis',{exact:false})).toBeVisible()

  const choose=async (date:string)=>{
    await panel.getByLabel('Tanggal bisnis WIB').fill(date)
    await panel.getByRole('button',{name:'Tampilkan pemeriksaan'}).click()
  }
  await choose('2026-12-21')
  await expect(panel.getByRole('alert')).toContainText('Sesi berakhir')
  await choose('2026-12-22')
  await expect(panel.getByText('Pemeriksaan belum tersedia untuk cakupan ini')).toBeVisible()
  await choose('2026-12-23')
  await expect(panel.getByRole('alert')).toContainText('Pemeriksaan belum dapat dimuat')
  await panel.getByRole('button',{name:'Coba lagi'}).click()
  await expect(panel.getByRole('status')).toContainText('Ada perubahan Agenda kantor')
  await expect(panel.locator('time[datetime="2026-12-22T20:00:00.000Z"]')).toBeVisible()
  await expect(panel.locator('time[datetime="2026-12-22T23:00:00.000Z"]')).toBeVisible()
  expect(requests.slice(1)).toEqual(['2026-12-21','2026-12-22','2026-12-23','2026-12-23'])
  await panel.getByRole('button',{name:'Tutup pemeriksaan'}).click()
  await expect(panel.getByLabel('Tanggal bisnis WIB')).toHaveCount(0)
  listVisible=false
  await page.reload()
  await expect(page.getByRole('region',{name:'Agenda resmi'})).toBeVisible({timeout:15_000})
  await expect(panel).toHaveCount(0)
  expect(requests).toHaveLength(5)
})
