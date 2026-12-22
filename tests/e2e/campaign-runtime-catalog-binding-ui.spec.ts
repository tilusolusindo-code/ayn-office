import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect,test } from '@playwright/test'

const origin='https://campaign-catalog-binding.example.invalid'
const id=(n:number)=>'aaaaaaaa-aaaa-4aaa-8aaa-'+String(n).padStart(12,'0')
const selected={workspaceId:'fixture-workspace',mandateId:'fixture-mandate',campaignId:id(1),entryId:id(2)}
const endpoint='/api/v1/workspaces/fixture-workspace/mandates/fixture-mandate/campaigns/'+id(1)+'/register/'+id(2)+'/location-binding'

async function bundlePanel() {
  const office=resolve('apps/office')
  const entry=resolve(office,'campaign-catalog-binding-wire.tsx')
  const requireOffice=createRequire(resolve(office,'package.json'))
  const {build}=await import(pathToFileURL(requireOffice.resolve('vite')).href)
  const {default:react}=await import(pathToFileURL(requireOffice.resolve('@vitejs/plugin-react')).href)
  const output=await build({
    configFile:false,root:office,logLevel:'silent',define:{'process.env.NODE_ENV':JSON.stringify('production')},
    plugins:[react(),{
      name:'campaign-catalog-binding-wire-test',
      resolveId(id:string){if(id===entry)return entry},
      load(id:string){if(id===entry)return `
        import {createRoot} from 'react-dom/client'
        import {CampaignRuntimeCatalogBinding} from './src/campaign-runtime-catalog-binding'
        createRoot(document.getElementById('root')!).render(
          <CampaignRuntimeCatalogBinding {...${JSON.stringify(selected)}} enabled={location.search!=='?disabled=1'}/>)
      `},
    }],
    build:{write:false,lib:{entry,name:'CampaignPoraContextWireHarness',formats:['iife']}},
  }) as {output:{type:string;code?:string}[]}|{output:{type:string;code?:string}[]}[]
  const chunks=(Array.isArray(output)?output:[output]).flatMap(x=>x.output)
  const script=chunks.find(x=>x.type==='chunk')?.code
  if(!script)throw new Error('Campaign PORA context fixture bundle missing')
  return script
}

test('location confirmation is explicit, safely retried, re-reviewed after stale data and scoped',async({page})=>{
  const script=await bundlePanel()
  let reads=0,version='9007199254740993',mode:'stale'|'saved'|'denied'='stale',mismatch=false
  const posts:unknown[]=[]
  await page.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url())
    if(url.origin!==origin){await route.abort();return}
    if(url.pathname==='/'){await route.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><html lang="id"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div><script src="/panel.js"></script></html>'});return}
    if(url.pathname==='/panel.js'){await route.fulfill({contentType:'application/javascript; charset=utf-8',body:script});return}
    if(url.pathname!==endpoint){await route.fulfill({status:404,body:''});return}
    if(req.method()==='POST'){
      posts.push(req.postDataJSON())
      if(posts.length===1){await route.abort();return}
      if(mode==='stale'){version='9007199254740994';await route.fulfill({status:409,json:{error:{code:'conflict'}}});return}
      await route.fulfill({status:201,json:{status:'recorded'}});return
    }
    expect(req.method()).toBe('GET');reads++
    if(mode==='denied'){await route.fulfill({status:403,json:{error:{code:'forbidden'}}});return}
    await route.fulfill({status:200,json:{
      campaignId:selected.campaignId,entryId:mismatch?id(3):selected.entryId,
      source:'campaign_owned_pora_event',locationCatalog:'synthetic',interpretation:'confirmed_catalog_binding_not_visit_evidence',
      current:{eventId:'fixture-event',sourceVersion:mode==='saved'?'9007199254740995':version,catalogId:mode==='saved'?'taman-selatan':'arena-utara',canBind:mode!=='saved'},
      recorded:mode==='saved'?{eventId:'fixture-event',sourceVersion:version,catalogId:'arena-utara',planVersion:1,confirmedAt:'2026-12-20T00:00:00.000Z'}:null,
    }})
  })
  const summary=page.getByText('Konfirmasi katalog lokasi',{exact:true})
  await page.goto(origin+'/?disabled=1')
  await expect(summary).toHaveCount(0)
  await page.goto(origin+'/')
  await expect(summary).toBeVisible()
  expect(reads).toBe(0)
  await summary.click()
  await expect(page.getByText(/Katalog PORA saat ini.*9007199254740993/)).toBeVisible()
  await page.getByRole('button',{name:'Tinjau pengaitan'}).click()
  expect(posts).toHaveLength(0)
  await page.getByRole('button',{name:'Konfirmasi pengaitan',exact:true}).click()
  await page.getByRole('button',{name:'Coba konfirmasi lagi'}).click()
  await expect(page.getByText(/Katalog atau status rencana berubah/)).toBeVisible()
  expect(posts[1]).toEqual(posts[0])
  await page.getByRole('button',{name:'Muat ulang'}).click()
  await expect(page.getByText(/Katalog PORA saat ini.*9007199254740994/)).toBeVisible()
  await expect(page.getByRole('button',{name:'Konfirmasi pengaitan',exact:true})).toHaveCount(0)
  mode='saved'
  await page.getByRole('button',{name:'Tinjau pengaitan'}).click()
  await page.getByRole('button',{name:'Konfirmasi pengaitan',exact:true}).click()
  expect(posts[2]).toEqual(expect.objectContaining({sourceVersion:'9007199254740994',confirmed:true}))
  expect(posts[2]).not.toEqual(posts[0])
  await expect(page.getByText(/Katalog PORA saat ini: Taman Kegiatan Selatan.*9007199254740995/)).toBeVisible()
  await expect(page.getByText(/Tercatat saat konfirmasi: Arena Olahraga Utara.*9007199254740994/)).toBeVisible()
  const missing=page.getByText('Pengaitan lokasi tidak tersedia untuk pilihan ini.')
  await summary.click()
  mismatch=true
  await summary.click()
  await expect(missing).toBeVisible()
  await expect(page.getByText(/Tercatat saat konfirmasi/)).toHaveCount(0)
  await summary.click()
  mode='denied'
  await summary.click()
  await expect(missing).toBeVisible()
  expect(posts).toHaveLength(3)
})
