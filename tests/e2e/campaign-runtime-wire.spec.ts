import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { expect,test } from '@playwright/test'
import { sessionCookie } from '../../apps/api/src/access/auth'
import { hashToken } from '../../apps/api/src/access/repository'
import { campaignRuntimeRoutes } from '../../apps/api/src/campaign/runtime-routes'
import { postgresCampaignRegister } from '../../apps/api/src/campaign/postgres-campaign-register'
import { scopePostgres } from '../../apps/api/src/postgres/request-scope'

const migrations=['0001_iam_foundation','0003_iam_lifecycle','0005_agenda','0009_staging_iam_agenda_role',
  '0022_staging_request_scope','0038_campaign_register_runtime']
const origin='https://campaign-runtime.example.invalid'
const subject='fixture-operator',workspace='fixture-workspace',mandateId='fixture-owner-mandate',eventId='fixture-access-event'
const session='1'.repeat(64)
const expiresAt=Math.floor(Date.now()/1000)+3600
const actor={id:mandateId,workspaceId:workspace,workspaceName:'Kantor latihan',role:'owner',
  eventId:null,eventName:null,divisionId:null,divisionName:null,expiresAt:new Date(expiresAt*1000).toISOString()}

/** Build the standalone component, not a fake campaign panel or a Worker. */
async function bundlePanel() {
  const office=resolve('apps/office')
  const entry=resolve(office,'campaign-wire-entry.tsx')
  const requireOffice=createRequire(resolve(office,'package.json'))
  const {build}=await import(pathToFileURL(requireOffice.resolve('vite')).href)
  const {default:react}=await import(pathToFileURL(requireOffice.resolve('@vitejs/plugin-react')).href)
  const output=await build({
    configFile:false,root:office,logLevel:'silent',define:{'process.env.NODE_ENV':JSON.stringify('production')},
    plugins:[react(),{
      name:'campaign-runtime-wire-test',
      resolveId(id:string){if(id===entry)return entry},
      load(id:string){if(id===entry)return `
        import {createRoot} from 'react-dom/client'
        import {CampaignRuntimePanel} from './src/campaign-runtime-panel'
        createRoot(document.getElementById('root')!).render(
          <CampaignRuntimePanel mandate={${JSON.stringify(actor)}} enabled={location.search!=='?disabled=1'}/>)
      `},
    }],
    build:{write:false,lib:{entry,name:'CampaignWireHarness',formats:['iife']}},
  }) as {output:{type:string;code?:string}[]}|{output:{type:string;code?:string}[]}[]
  const chunks=(Array.isArray(output)?output:[output]).flatMap(x=>x.output)
  const script=chunks.find(x=>x.type==='chunk')?.code
  if(!script)throw new Error('Campaign runtime fixture bundle missing')
  return script
}

async function openWire() {
  const db=new PGlite()
  try{
    for(const m of migrations)await db.exec(await readFile(new URL('../../database/postgres/'+m+'.sql',import.meta.url),'utf8'))
    await db.query('INSERT INTO ayn_office.workspaces VALUES ($1,$2)',[workspace,'Kantor latihan'])
    await db.query('INSERT INTO ayn_office.access_events VALUES ($1,$2,$3)',[workspace,eventId,'Event latihan'])
    await db.query('INSERT INTO ayn_office.identities VALUES ($1,$2,1)',[subject,'fixture@example.invalid'])
    await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES ($1,$2,1,$3)',
      [await hashToken(session),subject,expiresAt])
    await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,starts_at,expires_at)
      VALUES ($1,$2,$3,'owner',1,$4)`,[mandateId,subject,workspace,expiresAt])
    await db.exec('SET ROLE ayn_staging_iam_agenda')
    const router=campaignRuntimeRoutes(async value=>value===subject?{subject,email:'fixture@example.invalid',expiresAt}:undefined,
      (_env,id,_hash,mandate)=>postgresCampaignRegister(scopePostgres(db,id.subject,session,mandate)),()=>true)
    return {
      fetch:(request:Request)=>router.fetch(request,{APP_MODE:'development'}),
      close:()=>db.close(),
    }
  }catch(error){await db.close();throw error}
}

test('Campaign runtime uses explicit WIB scope, confirms writes and retries exactly one idempotent command',async({page})=>{
  test.setTimeout(90_000)
  const script=await bundlePanel()
  const wire=await openWire()
  type Command={action?:string;occurredAt?:string;requestId?:string}
  const writes:{body:Command;origin:string|null}[]=[]
  let requests=0
  let dropped=false
  const errors:string[]=[]
  page.on('pageerror',error=>errors.push(error.message))
  try{
    await page.route('**/*',async route=>{
      const request=route.request(),url=new URL(request.url())
      if(url.origin!==origin){await route.abort();return}
      if(url.pathname==='/'){
        await route.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><html lang="id"><meta charset="utf-8"><div id="root"></div><script src="/panel.js"></script></html>'})
        return
      }
      if(url.pathname==='/panel.js'){await route.fulfill({contentType:'application/javascript; charset=utf-8',body:script});return}
      if(!url.pathname.startsWith('/api/v1/')){await route.fulfill({status:404,body:''});return}
      requests++
      const headers=new Headers(await request.allHeaders()),write=request.method()==='POST'
      headers.set('Cf-Access-Jwt-Assertion',subject)
      headers.set('Cookie',sessionCookie+'='+session)
      const payload=write?request.postData():null
      const body=payload?JSON.parse(payload) as Command:null
      if(write&&body)writes.push({body,origin:headers.get('Origin')})
      const result=await wire.fetch(new Request(url,{method:request.method(),headers,body:payload}))
      if(body?.action==='complete'&&!dropped){
        expect(result.status).toBe(200)
        dropped=true
        await route.fulfill({status:503,contentType:'application/json',body:'{"error":{"code":"unavailable"}}'})
        return
      }
      await route.fulfill({status:result.status,contentType:'application/json',body:await result.text()})
    })
    await page.goto(origin+'/?disabled=1')
    await expect(page.getByRole('region',{name:'Register kegiatan dan kunjungan'})).toHaveCount(0)
    expect(requests).toBe(0)
    await page.goto(origin+'/')
    await expect.poll(async()=>errors[0]??await page.getByRole('region',{name:'Register kegiatan dan kunjungan'}).count()).toBe(1)
    expect(requests).toBe(0)

    await page.getByText('Daftarkan kampanye',{exact:true}).click()
    const setup=page.getByRole('form',{name:'Daftarkan kampanye'})
    await setup.getByLabel('Nama kampanye').fill('Kampanye latihan')
    await setup.getByLabel('ID event yang sudah ada').fill(eventId)
    await setup.getByRole('button',{name:'Tinjau pendaftaran'}).click()
    expect(writes).toHaveLength(0)
    await page.getByRole('button',{name:'Konfirmasi dan simpan'}).click()
    const filters=page.getByRole('form',{name:'Filter register kampanye'})
    await expect(filters.getByLabel('UUID kampanye')).toHaveValue(/^[a-f0-9-]{36}$/)
    const campaignField=filters.getByLabel('UUID kampanye')
    await campaignField.fill((await campaignField.inputValue()).toUpperCase())
    await filters.getByLabel('Mulai (WIB)').fill('2026-01-03')
    await filters.getByLabel('Sebelum tanggal (WIB)').fill('2026-01-04')
    await filters.getByRole('button',{name:'Muat register'}).click()
    await expect(page.getByText('Tidak ada entri yang cocok pada halaman ini')).toBeVisible()
    await page.getByText('Tambah rencana',{exact:true}).click()
    const plan=page.getByRole('form',{name:'Tambah rencana'})
    await plan.getByLabel('Judul rencana').fill('Rencana uji WIB')
    await plan.getByLabel('Jenis rencana').selectOption('visit')
    await plan.getByLabel('Waktu mulai (WIB)').fill('2026-01-03T00:00')
    await plan.getByLabel('Waktu selesai (WIB)').fill('2026-01-03T01:00')
    await plan.getByRole('button',{name:'Tinjau rencana'}).click()
    expect(writes).toHaveLength(1)
    await page.getByRole('button',{name:'Konfirmasi dan simpan'}).click()
    await expect(page.getByText('Kunjungan · Direncanakan')).toBeVisible()
    await page.getByText('Kelola rencana',{exact:true}).click()
    const actual=page.getByRole('form',{name:'Realisasi Rencana uji WIB'})
    await actual.getByLabel('Waktu realisasi (WIB)').fill('2026-01-03T10:30')
    await actual.getByLabel('Bukti nonpersonal').selectOption('minutes_verified')
    await actual.getByRole('button',{name:'Tinjau realisasi'}).click()
    expect(writes).toHaveLength(2)
    await page.getByRole('button',{name:'Konfirmasi dan simpan'}).click()
    await expect(page.getByText('Hasil penyimpanan belum dapat dipastikan.',{exact:false})).toBeVisible()
    expect(writes).toHaveLength(3)
    await page.getByRole('button',{name:'Coba lagi dengan permintaan yang sama'}).click()
    await expect(page.getByText('Permintaan ini sudah tersimpan.',{exact:false})).toBeVisible()
    await expect(page.getByText('Kunjungan · Selesai')).toBeVisible()
    expect(writes).toHaveLength(4)
    expect(writes[2]?.body).toEqual(writes[3]?.body)
    expect(writes[2]?.body.occurredAt).toBe('2026-01-03T03:30:00.000Z')
    expect(writes.every(x=>x.origin===origin)).toBe(true)
    await expect(page.getByText('Kelola rencana',{exact:true})).toHaveCount(0)
  }finally{await wire.close()}
})
