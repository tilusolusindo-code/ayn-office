import {expect,test} from '../support/office-test'
import {annualAgendaRuntimeListPath} from '../../packages/contracts/src/annual-agenda-runtime'
import {annualPoraCoveragePath} from '../../packages/contracts/src/annual-pora-coverage'

test('requests scoped annual PORA coverage on demand and distinguishes LPJ values from the current book',async({page},info)=>{
  if(info.project.name==='mobile')await page.setViewportSize({width:320,height:720})
  const workbook={approvedBudget:'10000',acceptedIncome:'50',acceptedExpense:'5',reconciledExpense:'5'}
  const path=new URL(annualPoraCoveragePath('ui-visual','ui-owner',2024),'http://localhost').pathname
  let calls=0
  await page.route(url=>url.pathname===annualAgendaRuntimeListPath('ui-visual'),route=>route.fulfill({json:{entries:[],hasMore:false,role:'owner'}}))
  await page.route(url=>url.pathname===path,route=>{
    calls++
    const params=new URL(route.request().url()).searchParams
    expect(params.get('mandateId')).toBe('ui-owner')
    expect(params.get('evidence')).toBe('finance')
    expect(['activity','observed']).toContain(params.get('periods'))
    const year=Number(params.get('year'))
    const after=params.get('afterId')
    if(after)expect(params.get('afterStartMs')).toBe('1732932000000')
    const empty={completedEvents:0,finalLpj:0,unverifiedLpj:0}
    const periodActivity=year===2024?{completedEvents:25,finalLpj:1,unverifiedLpj:24}:empty
    const observed=params.get('periods')==='observed'
    const zero={officeAgenda:0,agendaAddedAfterYearClose:0,agendaEditedAfterYearClose:0,agendaTimingUnknown:0,lpjFinalizedAfterYearClose:0}
    const late={...zero,officeAgenda:4,agendaAddedAfterYearClose:1,lpjFinalizedAfterYearClose:1}
    return route.fulfill({json:{
      ...(observed?{observation:{kind:'current_rows_not_historical_snapshot',checkedAt:'2025-01-02T00:00:00.000Z',
        yearClosesAt:'2024-12-31T17:00:00.000Z',period:'closed',agendaBasis:'scheduled_office_starts_wib',
        lpjBasis:'verified_lpj_at_observation_attributed_to_event_start_wib',
        corrections:'current_changes_may_refresh_this_view_never_rewrite_sealed_archives',
        monthly:[late,...Array(11).fill(zero)],quarterly:[late,zero,zero,zero],annual:late}}:{}),
      year,timezone:'Asia/Jakarta',from:year+'-01-01',toExclusive:(year+1)+'-01-01',
      census:'current_completed_event_start_wib',coverage:year===2024?'lpj_incomplete':'no_eligible_events',
      counts:year===2024?{completedEvents:25,finalLpj:1,unverifiedLpj:24}:{completedEvents:0,finalLpj:0,unverifiedLpj:0},
      periodCounts:{monthly:[periodActivity,...Array(11).fill(empty)],quarterly:[periodActivity,empty,empty,empty]},
      financeEvidence:{exactSnapshots:year===2024?1:0,missingSnapshots:0,mismatchedSnapshots:0,frozenApprovedBudgetIdr:null},
      next:year===2024&&!after?{afterStartMs:1732932000000,afterId:'pora-1'}:null,
      events:year===2024&&after?[{eventId:'pora-2',eventName:'Kegiatan halaman berikutnya',programId:'Latihan',lpj:'missing',reportVersion:null,finance:null}]:year===2024?[{eventId:'pora-1',eventName:'Pelatihan sintetis',programId:'Latihan',lpj:'final',reportVersion:3,finance:{
        state:'differs_from_current_book',frozen:workbook,observed:{...workbook,acceptedExpense:'7'},
        deltas:['acceptedExpense'],capturedAt:'2024-12-30T05:00:00.000Z',
      }}]:[],
      ...(params.get('comparison')==='book'?{bookComparison:{
        basis:'current_book_against_exact_frozen_lpj',compared:1,matching:0,differing:1,withoutExactSnapshot:24,
        changes:{approvedBudget:0,acceptedIncome:0,acceptedExpense:1,reconciledExpense:0},
      }}:{}),
      annualCash:{state:'withheld',reason:'event_snapshots_not_annual_books_and_transfer_provenance_missing'},
    }})
  })
  await page.goto('/#executive-report-title')
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  const panel=page.getByRole('region',{name:'Cakupan LPJ tahunan PORA'})
  await expect(panel).toBeVisible({timeout:15000})
  expect(calls).toBe(0)
  await panel.getByRole('button',{name:'Lihat cakupan LPJ'}).click()
  await expect(panel.getByText('Tidak ada kegiatan selesai pada periode ini.')).toBeVisible()
  await panel.getByLabel('Tahun LPJ PORA').fill('2024')
  await expect(panel.getByRole('heading',{name:/Cakupan LPJ PORA (?!2024)\d{4} \(WIB\)/})).toBeVisible()
  await expect(panel.getByRole('heading',{name:'Cakupan LPJ PORA 2024 (WIB)'})).toHaveCount(0)
  await panel.getByRole('button',{name:'Tampilkan cakupan'}).click()
  await expect(panel.getByRole('heading',{name:'Cakupan LPJ PORA 2024 (WIB)'})).toBeVisible()
  await expect(panel.getByText('Sebagian kegiatan belum memiliki LPJ final terverifikasi.')).toBeVisible()
  await panel.getByText('Per kuartal (WIB)',{exact:true}).click()
  await expect(panel.getByText('Kuartal 1 · 25 kegiatan selesai · 1 LPJ final · 24 belum final')).toBeVisible()
  await panel.getByText('Per bulan (WIB)',{exact:true}).click()
  await expect(panel.getByText('Jan · 25 kegiatan selesai · 1 LPJ final · 24 belum final')).toBeVisible()
  await expect(panel.getByText(/Bukti keuangan LPJ se-tahun: 1 cocok/)).toBeVisible()
  await expect(panel.getByText('Total RAB belum tersedia sampai tahun selesai dan semua bukti LPJ final cocok.')).toBeVisible()
  await panel.getByText('Pelatihan sintetis · LPJ final',{exact:true}).click()
  await expect(panel.getByText('LPJ final berbeda dari buku kini.')).toBeVisible()
  await expect(panel.getByText(/Rp\s*7 · Buku kini/)).toBeVisible()
  await expect(panel.getByText('Kas tahunan tidak ditampilkan sampai bukti transfer terverifikasi.')).toBeVisible()
  await expect(panel.getByText(/LPJ dibandingkan di seluruh tahun/)).toHaveCount(0)
  await panel.getByRole('button',{name:'Bandingkan LPJ dengan buku kini'}).click()
  await expect(panel.getByText(/1 LPJ dibandingkan di seluruh tahun.*1 berbeda.*24 belum bisa dibandingkan/)).toBeVisible()
  await panel.getByRole('button',{name:'Berikutnya'}).click()
  await expect(panel.getByText(/1 LPJ dibandingkan di seluruh tahun.*1 berbeda.*24 belum bisa dibandingkan/)).toBeVisible()
  await expect(panel.getByText('Kegiatan halaman berikutnya · Belum ada LPJ',{exact:true})).toBeVisible()
  await expect(panel.getByText('25',{exact:true})).toBeVisible()
  await expect(panel.getByText('Pelatihan sintetis · LPJ final',{exact:true})).toHaveCount(0)
  await panel.getByRole('button',{name:'Sebelumnya'}).click()
  await expect(panel.getByText('Pelatihan sintetis · LPJ final',{exact:true})).toBeVisible()
  await expect(panel.getByText('Dasar angka dan perubahan · 2024 (WIB)')).toHaveCount(0)
  await panel.getByRole('button',{name:'Lihat dasar angka dan perubahan'}).click()
  await expect(panel.getByText('Dasar angka dan perubahan · 2024 (WIB)')).toBeVisible()
  await expect(panel.getByText(/ditambahkan setelah tutup tahun: 1/)).toBeVisible()
  await expect(panel.getByText(/Arsip final yang tersegel tidak dihitung ulang/)).toBeVisible()
  await panel.getByText('Per kuartal (WIB)',{exact:true}).click()
  await expect(panel.getByText(/LPJ final setelah tutup tahun: 1/).first()).toBeVisible()
  await panel.getByRole('button',{name:'Tutup cakupan LPJ'}).click()
  await expect(panel.getByLabel('Tahun LPJ PORA')).toHaveCount(0)
  expect(calls).toBe(6)
})
