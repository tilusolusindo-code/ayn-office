import {expect,test} from '@playwright/test'
import {
  annualAgendaArtifactCommand,annualAgendaRuntimeListPath,annualAgendaRuntimeListResponse,
} from '../../packages/contracts/src/annual-agenda-runtime'

const path=annualAgendaRuntimeListPath('ui-visual')
const annualRoutes=/\/api\/v1\/workspaces\/ui-visual\/analytics\/annual-agenda(?:\/[^/?#]+)?\?/
const sectionName='Arsip tahunan Agenda'
type Entry=ReturnType<typeof annualAgendaRuntimeListResponse.parse>['entries'][number]

function item(id:string,year:number,state:Entry['state'],allowedActions:Entry['allowedActions']):Entry {
  return {id,year,source:'native_office_agenda_at_capture',timezone:'Asia/Jakarta',capturedAt:'2026-12-21T03:00:00.000Z',
    closedAtCapture:year<2026,monthly:[2,0,0,0,0,0,0,0,0,0,0,1],state,finalizedAt:null,allowedActions}
}

test('Agenda archive keeps captured facts and requires separate explicit review and finalization',async({page},info)=>{
  if(info.project.name==='mobile')await page.setViewportSize({width:320,height:720})
  const entries:Entry[]=[item('from-assistant',2025,'review_requested',['review']),item('unfinished-year',2026,'approved',[])]
  const writes:string[]=[]
  let reads=0
  let firstReturn=true
  await page.route(annualRoutes,async route=>{
    const request=route.request()
    const url=new URL(request.url())
    expect([...url.searchParams]).toEqual([['mandateId','ui-owner']])
    if(request.method()==='GET') {
      expect(url.pathname).toBe(path)
      reads++
      return route.fulfill({json:annualAgendaRuntimeListResponse.parse({entries,hasMore:true,role:'owner'})})
    }
    expect(request.method()).toBe('POST')
    const id=url.pathname.split('/').at(-1)!
    const command=annualAgendaArtifactCommand.parse(request.postDataJSON())
    writes.push(command.action==='review'?'review:'+command.decision:command.action)
    if(command.action==='capture') {
      expect(id).toMatch(/^[a-f0-9-]{36}$/)
      expect(command.year).toBe(2024)
      entries.unshift(item(id,command.year,'draft',['request_review']))
    } else {
      const entry=entries.find(row=>row.id===id)!
      if(command.action==='request_review'){
        expect(entry.state).toBe('draft')
        entry.state='review_requested'
        entry.allowedActions=[]
      } else if(command.action==='review') {
        expect(id).toBe('from-assistant')
        if(command.decision==='return'&&firstReturn){
          firstReturn=false
          return route.fulfill({status:409,json:{error:{code:'conflict'}}})
        }
        expect(command.decision).toBe('approve')
        entry.state='approved'
        entry.allowedActions=['finalize']
      } else {
        expect(entry.state).toBe('approved')
        entry.state='final'
        entry.finalizedAt='2026-12-21T05:00:00.000Z'
        entry.allowedActions=[]
      }
    }
    return route.fulfill({status:204})
  })

  await page.goto('/#executive-report-title')
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  const archive=page.getByRole('region',{name:sectionName})
  await expect(archive.getByText(/bukan bukti kelengkapan histori/)).toBeVisible()
  await expect(archive.getByText(/tangkapan terbaru saja/)).toBeVisible()
  await expect(archive.getByRole('article',{name:/Tangkapan 2026/}).getByText(/tidak bisa dijadikan arsip final/)).toBeVisible()
  await expect(archive.getByRole('button',{name:'Tetapkan arsip final'})).toHaveCount(0)
  await archive.getByLabel('Tahun Agenda').fill('2024')
  await archive.getByRole('button',{name:'Simpan tangkapan'}).click()
  const draft=archive.getByRole('article',{name:/Tangkapan 2024/})
  await expect(draft.getByText('Agenda 2024 · Draf')).toBeVisible()
  await draft.getByText('Rincian bulanan',{exact:true}).click()
  await expect(draft.getByRole('term').first()).toHaveText('Januari')
  await expect(draft.locator('dd')).toHaveText(['2','0','0','0','0','0','0','0','0','0','0','1'])
  await draft.getByRole('button',{name:'Ajukan tinjauan'}).click()
  await expect(draft.getByText('Agenda 2024 · Menunggu tinjauan')).toBeVisible()
  await expect(draft.getByRole('button',{name:'Setujui tangkapan'})).toHaveCount(0)

  const submitted=archive.getByRole('article',{name:/Tangkapan 2025/})
  await submitted.getByRole('button',{name:'Kembalikan tangkapan'}).click()
  let dialog=page.getByRole('dialog',{name:'Kembalikan tangkapan'})
  await expect(dialog).toBeVisible()
  expect(writes).toEqual(['capture','request_review'])
  await dialog.getByRole('button',{name:'Konfirmasi'}).click()
  await expect(archive.getByRole('alert')).toContainText('Keadaan arsip berubah')
  await expect(submitted.getByText('Agenda 2025 · Menunggu tinjauan')).toBeVisible()

  await submitted.getByRole('button',{name:'Setujui tangkapan'}).click()
  dialog=page.getByRole('dialog',{name:'Setujui tangkapan'})
  await dialog.getByRole('button',{name:'Konfirmasi'}).click()
  await expect(submitted.getByText('Agenda 2025 · Disetujui')).toBeVisible()
  expect(writes).toEqual(['capture','request_review','review:return','review:approve'])
  await submitted.getByRole('button',{name:'Tetapkan arsip final'}).click()
  dialog=page.getByRole('dialog',{name:'Tetapkan arsip final'})
  await expect(dialog.getByText('Agenda sumber tidak diubah.',{exact:false})).toBeVisible()
  expect(writes).toHaveLength(4)
  await dialog.getByRole('button',{name:'Konfirmasi'}).click()
  await expect(submitted.getByText('Agenda 2025 · Arsip final')).toBeVisible()
  await expect(submitted.getByText('3 agenda tercatat dalam tangkapan ini.')).toBeVisible()
  expect(writes.at(-1)).toBe('finalize')
  expect(reads).toBe(6)
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1)
})

test('disabled Agenda archive is absent and a transient failure is not an empty archive',async({page})=>{
  let replies=0
  await page.route(annualRoutes,async route=>{
    expect(route.request().method()).toBe('GET')
    replies++
    return route.fulfill({status:replies===1?503:404,json:{error:{code:'unavailable'}}})
  })
  await page.goto('/#executive-report-title')
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  const archive=page.getByRole('region',{name:sectionName})
  await expect(archive.getByRole('alert')).toContainText('Arsip tahunan Agenda belum dapat dimuat')
  await expect(archive.getByText('Belum ada tangkapan Agenda')).toHaveCount(0)
  await archive.getByRole('button',{name:'Coba lagi'}).click()
  await expect(archive).toHaveCount(0)
  await expect(page.getByRole('region',{name:'Agenda resmi'})).toBeVisible()
  expect(replies).toBe(2)
})
