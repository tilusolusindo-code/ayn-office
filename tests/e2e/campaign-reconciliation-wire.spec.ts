import {createRequire} from 'node:module'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {expect,test} from '@playwright/test'

const origin='https://campaign-reconciliation.example.invalid'
const workspaceId='fixture-office'
const mandateId='fixture-owner'
const campaignId='00000000-0000-4000-8000-000000000021'
const entryId='00000000-0000-4000-8000-000000000041'
const from='2026-12-10',toExclusive='2026-12-11'
const props={workspaceId,mandateId,campaignId,from,toExclusive,kind:'visit'}
const routePath='/api/v1/workspaces/'+workspaceId+'/mandates/'+mandateId+'/campaigns/'+campaignId+'/reconciliation'

async function bundlePanel(){
  const office=resolve('apps/office')
  const entry=resolve(office,'campaign-reconciliation-wire-entry.tsx')
  const requireOffice=createRequire(resolve(office,'package.json'))
  const {build}=await import(pathToFileURL(requireOffice.resolve('vite')).href)
  const {default:react}=await import(pathToFileURL(requireOffice.resolve('@vitejs/plugin-react')).href)
  const output=await build({
    configFile:false,root:office,logLevel:'silent',define:{'process.env.NODE_ENV':JSON.stringify('production')},
    plugins:[react(),{
      name:'campaign-reconciliation-wire-test',
      resolveId(id:string){if(id===entry)return entry},
      load(id:string){if(id===entry)return `
        import {createRoot} from 'react-dom/client'
        import {useState} from 'react'
        import {CampaignReconciliationPanel} from './src/campaign-reconciliation-panel'
        function Harness(){
          const [next,setNext]=useState(false)
          const [detail,setDetail]=useState(false)
          const initial=${JSON.stringify(props)}
          return <><button type="button" onClick={()=>setNext(true)}>Pilih rentang berikutnya</button>
            <button type="button" onClick={()=>{setDetail(true);setNext(false)}}>Pilih entri register</button>
            <CampaignReconciliationPanel {...initial} {...(next?{from:'2026-12-11',toExclusive:'2026-12-12'}:{})}
              entryId={detail?${JSON.stringify(entryId)}:undefined}/></>
        }
        createRoot(document.getElementById('root')!).render(<Harness/>)
      `},
    }],build:{write:false,lib:{entry,name:'CampaignReconciliationWireHarness',formats:['iife']}},
  }) as {output:{type:string;code?:string}[]}|{output:{type:string;code?:string}[]}[]
  const script=(Array.isArray(output)?output:[output]).flatMap(x=>x.output).find(x=>x.type==='chunk')?.code
  if(!script)throw new Error('Campaign reconciliation fixture bundle missing')
  return script
}

test('Campaign reconciliation explicitly reads one exact scope and separates authorized zero, inconsistent evidence and absence',async({page})=>{
  test.setTimeout(90_000)
  const script=await bundlePanel()
  let mode:'zero'|'unavailable'|'inconsistent'|'wrong_period'|'wrong_campaign'|'bad_contract'|
    'wrong_entry'|'completed_entry'|'inconsistent_entry'='zero'
  const requests:{url:URL;method:string}[]=[]
  const errors:string[]=[]
  page.on('pageerror',error=>errors.push(error.message))
  await page.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url())
    if(url.origin!==origin){await route.abort();return}
    if(url.pathname==='/'){
      await route.fulfill({contentType:'text/html; charset=utf-8',
        body:'<!doctype html><html lang="id"><meta charset="utf-8"><div id="root"></div><script src="/panel.js"></script></html>'})
      return
    }
    if(url.pathname==='/panel.js'){
      await route.fulfill({contentType:'application/javascript; charset=utf-8',body:script})
      return
    }
    if(url.pathname!==routePath){await route.fulfill({status:404,body:''});return}
    requests.push({url,method:request.method()})
    if(mode==='unavailable'){await route.fulfill({status:404,json:{error:{code:'not_found'}}});return}
    const counts=mode==='inconsistent'?{scheduled:4,open:1,completed:1,cancelled:1,inconsistent:1}
      :mode==='completed_entry'||mode==='wrong_entry'?{scheduled:1,open:0,completed:1,cancelled:0,inconsistent:0}
      :mode==='inconsistent_entry'?{scheduled:1,open:0,completed:0,cancelled:0,inconsistent:1}
      :{scheduled:0,open:0,completed:0,cancelled:0,inconsistent:mode==='bad_contract'?1:0}
    const source=mode==='completed_entry'||mode==='inconsistent_entry'||mode==='wrong_entry'?{
      entryId:mode==='wrong_entry'?'00000000-0000-4000-8000-000000000042':entryId,
      kind:'visit',state:mode==='inconsistent_entry'?'inconsistent':'completed',
      plannedAt:'2026-12-09T17:00:00.000Z',plannedEndsAt:'2026-12-09T18:00:00.000Z',
      actualAt:mode==='inconsistent_entry'?null:'2026-12-11T03:00:00.000Z',
    }:null
    await route.fulfill({json:{
      campaignId:mode==='wrong_campaign'?'00000000-0000-4000-8000-000000000022':campaignId,
      timezone:'Asia/Jakarta',basis:'planned_start',scope:'current_matching_register_entries',
      observedAt:'2026-12-20T03:00:00.000Z',
      period:{
        from:mode==='wrong_period'?from:url.searchParams.get('from'),
        toExclusive:mode==='wrong_period'?toExclusive:url.searchParams.get('toExclusive'),
      },
      dataQuality:counts.inconsistent?'inconsistent_sources':'classified',counts,source,
    }})
  })
  await page.goto(origin)
  const open=page.getByRole('button',{name:'Buka rekonsiliasi'})
  const close=page.getByRole('button',{name:'Tutup rekonsiliasi'})
  const list=page.getByRole('list',{name:'Hitungan rekonsiliasi register'})
  // Definition lists are exposed as generic in some Chromium versions.
  const counters=page.locator('dl[aria-label="Hitungan rekonsiliasi register"]')
  await expect.poll(async()=>errors[0]??await open.getAttribute('aria-expanded')).toBe('false')
  expect(requests).toHaveLength(0)
  await open.click()
  await expect(page.getByText('Tidak ada rencana yang cocok pada cakupan ini.')).toBeVisible()
  await expect(counters.locator('dd')).toHaveText(['0','0','0','0','0'])
  expect(requests[0]?.url.searchParams.toString()).toBe('from='+from+'&toExclusive='+toExclusive+'&kind=visit')
  await close.click()
  mode='unavailable'
  await open.click()
  await expect(page.getByText('Rekonsiliasi tidak tersedia untuk mandat ini.')).toBeVisible()
  await expect(counters).toHaveCount(0)
  await expect(list).toHaveCount(0)
  await close.click()
  mode='inconsistent'
  await open.click()
  await expect(page.getByText(/Catatan sumber tidak lengkap atau bertentangan/)).toBeVisible()
  await expect(counters.locator('dd')).toHaveText(['4','1','1','1','1'])
  const requestCount=requests.length
  mode='wrong_period'
  await page.getByRole('button',{name:'Pilih rentang berikutnya'}).click()
  await expect(open).toHaveAttribute('aria-expanded','false')
  expect(requests).toHaveLength(requestCount)
  await open.click()
  await expect(page.getByRole('alert')).toContainText('tidak cocok dengan pilihan')
  await expect(counters).toHaveCount(0)
  mode='wrong_campaign'
  await page.getByRole('button',{name:'Coba lagi'}).click()
  await expect(page.getByRole('alert')).toContainText('tidak cocok dengan pilihan')
  await expect(counters).toHaveCount(0)
  mode='bad_contract'
  await page.getByRole('button',{name:'Coba lagi'}).click()
  await expect(page.getByRole('alert')).toContainText('belum dapat dimuat')
  await expect(counters).toHaveCount(0)
  await close.click()
  mode='completed_entry'
  await open.click()
  await expect(page.getByRole('alert')).toContainText('tidak cocok dengan pilihan')
  await expect(counters).toHaveCount(0)
  const preSelect=requests.length
  await page.getByRole('button',{name:'Pilih entri register',exact:true}).click()
  const detailOpen=page.getByRole('button',{name:'Buka sumber rekonsiliasi'})
  const detailClose=page.getByRole('button',{name:'Tutup sumber rekonsiliasi'})
  const facts=page.locator('dl[aria-label="Sumber rekonsiliasi entri"]')
  await expect(detailOpen).toHaveAttribute('aria-expanded','false')
  expect(requests).toHaveLength(preSelect)
  await detailOpen.click()
  await expect(facts.getByText('Terealisasi',{exact:true})).toBeVisible()
  await expect(facts.getByText('Mulai rencana',{exact:true})).toBeVisible()
  await expect(facts.getByText('Waktu realisasi',{exact:true})).toBeVisible()
  expect(requests.at(-1)?.url.searchParams.get('entryId')).toBe(entryId)
  await expect(counters).toHaveCount(0)
  await detailClose.click()
  mode='wrong_entry'
  await detailOpen.click()
  await expect(page.getByRole('alert')).toContainText('tidak cocok dengan pilihan')
  await expect(facts).toHaveCount(0)
  await detailClose.click()
  mode='inconsistent_entry'
  await detailOpen.click()
  await expect(facts.getByText('Belum dapat dipastikan',{exact:true})).toBeVisible()
  await expect(facts.getByText('Waktu realisasi',{exact:true})).toHaveCount(0)
  await detailClose.click()
  mode='unavailable'
  await detailOpen.click()
  await expect(page.getByText('Rekonsiliasi tidak tersedia untuk mandat ini.')).toBeVisible()
  await expect(facts).toHaveCount(0)
  await expect(counters).toHaveCount(0)
  expect(requests.every(r=>r.method==='GET')).toBe(true)
})
