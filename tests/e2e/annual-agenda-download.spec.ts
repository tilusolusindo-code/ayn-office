import {expect,test} from '../support/office-test'
import {annualAgendaDownloadPath} from '../../packages/contracts/src/annual-agenda-download'
import {annualAgendaRuntimeListPath,annualAgendaRuntimeListResponse} from '../../packages/contracts/src/annual-agenda-runtime'

test('only signed final archive can download with scoped empty POST and exact safe local names',async({page})=>{
  const workspace='ui-visual',mandate='ui-owner',finalId='final-sensitive-id'
  const prefix=annualAgendaRuntimeListPath(workspace)
  const pending:number[]=[]
  const revoked:string[]=[]
  await page.exposeFunction('trackAnnualRevocation',(url:string)=>revoked.push(url))
  await page.addInitScript(()=>{
    const revoke=URL.revokeObjectURL.bind(URL)
    URL.revokeObjectURL=(url:string)=>{
      const tracked=window as Window & {trackAnnualRevocation?:(url:string)=>Promise<number>}
      void tracked.trackAnnualRevocation?.(url)
      revoke(url)
    }
  })
  const capturedAt='2026-12-21T03:00:00.000Z'
  const common={source:'native_office_agenda_at_capture',timezone:'Asia/Jakarta',capturedAt,closedAtCapture:true,
    monthly:[3,0,0,0,0,0,0,0,0,0,0,1],allowedActions:[]}
  let listEnabled=true
  let attempts=0
  await page.route('**'+prefix+'?*',route=>route.fulfill(listEnabled?{
    json:annualAgendaRuntimeListResponse.parse({entries:[
      {...common,id:'draft',year:2024,state:'draft',finalizedAt:null},
      {...common,id:finalId,year:2025,state:'final',finalizedAt:'2026-12-21T05:00:00.000Z'},
    ],hasMore:false,role:'owner'}),
  }:{status:404,json:{error:{code:'not_found'}}}))
  await page.route('**'+prefix+'/**/download/**',async route=>{
    const url=new URL(route.request().url())
    const format=url.pathname.endsWith('/pdf')?'pdf':'xlsx'
    expect(url.pathname+url.search).toBe(annualAgendaDownloadPath(workspace,finalId,format,mandate))
    expect(route.request().method()).toBe('POST')
    expect(route.request().postData()).toBeNull()
    expect(route.request().headers().origin).toBe(url.origin)
    attempts++
    if(attempts===1)return route.fulfill({status:404,json:{error:{code:'not_found'}}})
    if(attempts===2)return route.fulfill({status:503,json:{error:{code:'unavailable'}}})
    if(attempts===3)return route.fulfill({status:200,contentType:'text/html',body:'Private sign-in page'})
    return route.fulfill({
      status:200,
      contentType:format==='pdf'?'application/pdf':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      headers:{'Content-Disposition':'attachment; filename="untrusted-private-name.bin"'},
      body:format==='pdf'?'%PDF-synthetic':'PK-synthetic',
    })
  })
  page.on('download',()=>pending.push(attempts))
  await page.clock.install()
  await page.goto('/#executive-report-title')
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  const archive=page.getByRole('region',{name:'Arsip tahunan Agenda'})
  const draft=archive.getByRole('article',{name:/Tangkapan 2024/})
  const final=archive.getByRole('article',{name:/Tangkapan 2025/})
  await expect(draft.getByRole('button',{name:/Unduh/})).toHaveCount(0)
  const pdf=final.getByRole('button',{name:'Unduh PDF'})
  const xlsx=final.getByRole('button',{name:'Unduh XLSX'})
  await pdf.click()
  await expect(final.getByRole('alert')).toContainText('Unduhan tidak tersedia')
  await pdf.click()
  await expect(final.getByRole('alert')).toContainText('Layanan unduhan belum tersedia')
  await xlsx.click()
  await expect(final.getByRole('alert')).toContainText('Format berkas tidak sesuai')
  expect(pending).toHaveLength(0)
  const pdfSaved=page.waitForEvent('download')
  await pdf.click()
  expect((await pdfSaved).suggestedFilename()).toBe('ayn-agenda-tahunan-2025.pdf')
  const xlsxSaved=page.waitForEvent('download')
  await xlsx.click()
  expect((await xlsxSaved).suggestedFilename()).toBe('ayn-agenda-tahunan-2025.xlsx')
  await expect(final.getByRole('status')).toHaveText('Unduhan XLSX dimulai.')
  await page.clock.fastForward(15_100)
  await expect.poll(()=>revoked.length).toBeGreaterThanOrEqual(2)
  listEnabled=false
  await page.reload()
  await expect(archive).toHaveCount(0)
  expect(pending).toEqual([4,5])
})
