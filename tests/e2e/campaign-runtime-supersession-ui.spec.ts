import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect,test } from '@playwright/test'

const origin='https://campaign-supersede.example.invalid'
const id=(n:number)=>'aaaaaaaa-aaaa-4aaa-8aaa-'+String(n).padStart(12,'0')
const selected={workspaceId:'fixture-workspace',mandateId:'fixture-mandate',campaignId:id(1),entry:{id:id(2),kind:'visit',title:'Rencana lama',status:'planned',version:1,
  startsAt:'2026-01-02T17:00:00.000Z',endsAt:'2026-01-02T18:00:00.000Z',actual:null}}
const endpoint='/api/v1/workspaces/fixture-workspace/mandates/fixture-mandate/campaigns/'+id(1)+'/register/'+id(2)

async function bundlePanel() {
  const office=resolve('apps/office')
  const entry=resolve(office,'campaign-supersession-wire.tsx')
  const requireOffice=createRequire(resolve(office,'package.json'))
  const {build}=await import(pathToFileURL(requireOffice.resolve('vite')).href)
  const {default:react}=await import(pathToFileURL(requireOffice.resolve('@vitejs/plugin-react')).href)
  const output=await build({
    configFile:false,root:office,logLevel:'silent',define:{'process.env.NODE_ENV':JSON.stringify('production')},
    plugins:[react(),{
      name:'campaign-supersession-wire-test',
      resolveId(id:string){if(id===entry)return entry},
      load(id:string){if(id===entry)return `
        import {createRoot} from 'react-dom/client'
        import {CampaignRuntimeSupersession} from './src/campaign-runtime-supersession'
        createRoot(document.getElementById('root')!).render(
          <CampaignRuntimeSupersession {...${JSON.stringify(selected)}} canEdit={location.search!=='?readOnly=1'}/>)
      `},
    }],
    build:{write:false,lib:{entry,name:'CampaignSupersessionWireHarness',formats:['iife']}},
  }) as {output:{type:string;code?:string}[]}|{output:{type:string;code?:string}[]}[]
  const chunks=(Array.isArray(output)?output:[output]).flatMap(x=>x.output)
  const script=chunks.find(x=>x.type==='chunk')?.code
  if(!script)throw new Error('Campaign supersession fixture bundle missing')
  return script
}

test('Campaign supersession confirms WIB edit and retries the exact mutation beside retained history',async({page})=>{
  const script=await bundlePanel()
  let reads=0,deny=false,successorId:string|null=null
  type Edit={successorId:string;requestId:string;startsAt:string;endsAt:string;expectedVersion:number;reasonCode:string}
  const posts:Edit[]=[]
  await page.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url())
    if(url.origin!==origin){await route.abort();return}
    if(url.pathname==='/'){
      await route.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><html lang="id"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div><script src="/panel.js"></script></html>'})
      return
    }
    if(url.pathname==='/panel.js'){await route.fulfill({contentType:'application/javascript; charset=utf-8',body:script});return}
    if(url.pathname===endpoint+'/successor'){
      expect(req.method()).toBe('GET')
      reads++
      if(deny){await route.fulfill({status:404,json:{error:{code:'not_found'}}});return}
      await route.fulfill({status:200,json:{originalEntryId:selected.entry.id,successor:successorId?
        {id:successorId,reasonCode:'schedule_changed',supersededAt:'2026-12-20T06:00:00.000Z'}:null}})
      return
    }
    if(url.pathname!==endpoint+'/supersede'){await route.fulfill({status:404,body:''});return}
    expect(req.method()).toBe('POST')
    expect((await req.allHeaders()).origin).toBe(origin)
    const body=req.postDataJSON() as Edit
    posts.push(body)
    if(!successorId){
      successorId=body.successorId
      await route.fulfill({status:503,json:{error:{code:'unavailable'}}})
      return
    }
    await route.fulfill({status:200,json:{status:'replayed'}})
  })

  await page.goto(origin+'/')
  await expect(page.getByText('Ganti rencana',{exact:true})).toBeVisible()
  expect(reads).toBe(0)
  await page.getByText('Ganti rencana',{exact:true}).click()
  const form=page.getByRole('form',{name:'Rencana pengganti'})
  await expect(form.getByLabel('Judul rencana baru')).toHaveValue('Rencana lama')
  expect(reads).toBe(1)
  await form.getByLabel('Alasan penggantian').selectOption('schedule_changed')
  await form.getByLabel('Judul rencana baru').fill('Rencana dipindahkan')
  await form.getByLabel('Waktu mulai baru (WIB)').fill('2026-01-04T09:00')
  await form.getByLabel('Waktu selesai baru (WIB)').fill('2026-01-04T10:00')
  await form.getByRole('button',{name:'Tinjau rencana pengganti'}).click()
  expect(posts).toHaveLength(0)
  await expect(page.getByText('Rencana lama tetap tersimpan sebagai riwayat.',{exact:false})).toBeVisible()
  await expect(page.getByText('Tautan sumber tidak disalin.',{exact:false})).toBeVisible()
  await page.getByRole('button',{name:'Konfirmasi penggantian'}).click()
  await expect(page.getByText('Hasil belum dapat dipastikan.',{exact:false})).toBeVisible()
  expect(posts).toHaveLength(1)
  await page.getByRole('button',{name:'Coba lagi dengan permintaan yang sama'}).click()
  await expect(page.getByText('Rencana pengganti ini sudah tercatat.')).toBeVisible()
  await expect(page.locator('code')).toHaveText(posts[0]!.successorId)
  expect(posts).toHaveLength(2)
  expect(posts[0]).toEqual(posts[1])
  expect(posts[0]).toMatchObject({startsAt:'2026-01-04T02:00:00.000Z',endsAt:'2026-01-04T03:00:00.000Z',
    expectedVersion:1,reasonCode:'schedule_changed'})
  await expect(form).toHaveCount(0)

  await page.goto(origin+'/?readOnly=1')
  await page.getByText('Riwayat penggantian',{exact:true}).click()
  await expect(page.locator('code')).toBeVisible()
  await expect(form).toHaveCount(0)
  deny=true
  await page.getByText('Riwayat penggantian',{exact:true}).click()
  await expect(page.locator('code')).toHaveCount(0)
  await page.getByText('Riwayat penggantian',{exact:true}).click()
  await expect(page.getByText('Riwayat penggantian belum tersedia untuk pilihan ini.')).toBeVisible()
  await expect(page.locator('code')).toHaveCount(0)
})
