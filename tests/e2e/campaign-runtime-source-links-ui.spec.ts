import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect,test } from '@playwright/test'

const origin='https://campaign-links.example.invalid'
const id=(n:number)=>'aaaaaaaa-aaaa-4aaa-8aaa-'+String(n).padStart(12,'0')
const selected={workspaceId:'fixture-workspace',mandateId:'fixture-mandate',campaignId:id(1),entryId:id(2)}
const officeAgenda=id(3),task=id(4)
const endpoint='/api/v1/workspaces/fixture-workspace/mandates/fixture-mandate/campaigns/'+id(1)+'/register/'+id(2)+'/links'
const pointer=(kind:'agenda'|'task',source:string)=>({kind,id:source,provenance:'explicit_operational_association',
  linkedAt:'2026-12-20T06:00:00.000Z'})

async function bundlePanel() {
  const office=resolve('apps/office')
  const entry=resolve(office,'campaign-source-links-wire.tsx')
  const requireOffice=createRequire(resolve(office,'package.json'))
  const {build}=await import(pathToFileURL(requireOffice.resolve('vite')).href)
  const {default:react}=await import(pathToFileURL(requireOffice.resolve('@vitejs/plugin-react')).href)
  const output=await build({
    configFile:false,root:office,logLevel:'silent',define:{'process.env.NODE_ENV':JSON.stringify('production')},
    plugins:[react(),{
      name:'campaign-source-links-wire-test',
      resolveId(id:string){if(id===entry)return entry},
      load(id:string){if(id===entry)return `
        import {createRoot} from 'react-dom/client'
        import {CampaignRuntimeSourceLinks} from './src/campaign-runtime-source-links'
        createRoot(document.getElementById('root')!).render(
          <CampaignRuntimeSourceLinks {...${JSON.stringify(selected)}} canAttach={location.search!=='?readOnly=1'}/>)
      `},
    }],
    build:{write:false,lib:{entry,name:'CampaignSourceLinksWireHarness',formats:['iife']}},
  }) as {output:{type:string;code?:string}[]}|{output:{type:string;code?:string}[]}[]
  const chunks=(Array.isArray(output)?output:[output]).flatMap(x=>x.output)
  const script=chunks.find(x=>x.type==='chunk')?.code
  if(!script)throw new Error('Campaign source links fixture bundle missing')
  return script
}

test('Campaign source links load explicitly, retain an idempotent retry, and clear inaccessible results',async({page})=>{
  const script=await bundlePanel()
  let access:'allowed'|'denied'|'mismatch'='allowed',recorded=false,reads=0
  const posts: {requestId:string;kind:string;sourceId:string}[]=[]
  await page.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url())
    if(url.origin!==origin){await route.abort();return}
    if(url.pathname==='/'){
      await route.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><html lang="id"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div><script src="/panel.js"></script></html>'})
      return
    }
    if(url.pathname==='/panel.js'){await route.fulfill({contentType:'application/javascript; charset=utf-8',body:script});return}
    if(url.pathname!==endpoint){await route.fulfill({status:404,body:''});return}
    if(req.method()==='GET'){
      reads++
      if(access==='denied'){await route.fulfill({status:404,json:{error:{code:'not_found'}}});return}
      await route.fulfill({status:200,json:{
        campaignId:access==='mismatch'?id(999):selected.campaignId,entryId:selected.entryId,
        links:[pointer('agenda',officeAgenda),...(recorded?[pointer('task',task)]:[])],
      }})
      return
    }
    expect(req.method()).toBe('POST')
    expect((await req.allHeaders()).origin).toBe(origin)
    posts.push(req.postDataJSON())
    if(access==='denied'){await route.fulfill({status:403,json:{error:{code:'forbidden'}}});return}
    if(!recorded){
      recorded=true
      await route.fulfill({status:503,json:{error:{code:'unavailable'}}})
      return
    }
    await route.fulfill({status:200,json:{status:'replayed'}})
  })
  await page.goto(origin+'/')
  const summary=page.getByText('Tautan sumber',{exact:true})
  await expect(summary).toBeVisible()
  expect(reads).toBe(0)
  await summary.click()
  await expect(page.getByText(officeAgenda,{exact:true})).toBeVisible()
  expect(reads).toBe(1)
  const form=page.getByRole('form',{name:'Tautkan sumber yang sudah ada'})
  await form.getByLabel('Jenis sumber').selectOption('task')
  await form.getByLabel('UUID sumber yang sudah ada').fill('not-a-native-uuid')
  await form.getByRole('button',{name:'Tinjau tautan'}).click()
  await expect(page.getByText('Masukkan UUID sumber yang valid.')).toBeVisible()
  expect(posts).toHaveLength(0)
  await form.getByLabel('UUID sumber yang sudah ada').fill(task.toUpperCase())
  await form.getByRole('button',{name:'Tinjau tautan'}).click()
  expect(posts).toHaveLength(0)
  await page.getByRole('button',{name:'Konfirmasi tautan'}).click()
  await expect(page.getByText('Hasil belum dapat dipastikan.',{exact:false})).toBeVisible()
  expect(posts).toHaveLength(1)
  await page.getByRole('button',{name:'Coba lagi dengan permintaan yang sama'}).click()
  await expect(page.getByText('Permintaan ini sudah tercatat.')).toBeVisible()
  await expect(page.getByRole('list',{name:'Daftar tautan sumber'}).getByText(task,{exact:true})).toBeVisible()
  expect(posts).toHaveLength(2)
  expect(posts[0]).toEqual(posts[1])
  expect(posts[0]).toMatchObject({kind:'task',sourceId:task})

  access='denied'
  await form.getByLabel('UUID sumber yang sudah ada').fill(id(5))
  await form.getByRole('button',{name:'Tinjau tautan'}).click()
  await page.getByRole('button',{name:'Konfirmasi tautan'}).click()
  const unavailable=page.getByText('Tautan sumber belum tersedia untuk pilihan ini.')
  await expect(unavailable).toBeVisible()
  await expect(page.getByRole('list',{name:'Daftar tautan sumber'})).toHaveCount(0)
  const beforeCheck=reads
  await page.getByRole('button',{name:'Periksa lagi'}).click()
  await expect.poll(()=>reads).toBe(beforeCheck+1)
  await expect(unavailable).toBeVisible()

  access='mismatch'
  const beforeReopen=reads
  await summary.click()
  await expect(unavailable).toHaveCount(0)
  await summary.click()
  await expect.poll(()=>reads).toBe(beforeReopen+1)
  await expect(unavailable).toBeVisible()
  await expect(page.getByRole('list',{name:'Daftar tautan sumber'})).toHaveCount(0)
  await expect(form).toHaveCount(0)

  access='allowed'
  await page.goto(origin+'/?readOnly=1')
  await summary.click()
  await expect(page.getByText(officeAgenda,{exact:true})).toBeVisible()
  await expect(form).toHaveCount(0)
})
