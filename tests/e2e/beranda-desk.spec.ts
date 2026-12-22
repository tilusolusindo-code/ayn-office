import {expect,test} from '@playwright/test'
import type {Page} from '@playwright/test'
import {agendaInstant,dateInput} from '../../apps/office/src/agenda-period'
import {startExecutiveFixture} from '../support/executive-fixture'

async function useHome(page:Page,subject:'ui-owner'|'ui-pa'|'ui-empty-owner',run:()=>Promise<void>){
  const h=await startExecutiveFixture()
  try{
    const token=await h.assertion(subject)
    await page.clock.setFixedTime(agendaInstant(dateInput(new Date())+'T08:00'))
    await page.route('**/api/v1/**',async route=>{
      const request=route.request(),headers=new Headers(await request.allHeaders()),body=request.postDataBuffer()
      headers.set('Cf-Access-Jwt-Assertion',token)
      const response=await h.app.request(request.url(),{method:request.method(),headers,body:body?new Uint8Array(body):undefined},h.bindings)
      await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())})
    })
    await run()
  } finally{await h.runtime.dispose()}
}

async function signIn(page:Page){
  await page.goto('/')
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  await expect(page.getByRole('heading',{name:'Ringkasan hari ini',exact:true})).toBeVisible()
}

test('Beranda menampilkan briefing dan agenda WIB secara kronologis pada layar sempit dan lebar',async({page},info)=>useHome(page,'ui-owner',async()=>{
  await signIn(page)
  await expect(page.getByText(/AYN Office · Simulasi · Pimpinan/).filter({visible:true}).first()).toBeVisible()
  const hero=page.getByRole('region',{name:'Briefing agenda',exact:true})
  await expect(hero.getByRole('heading',{name:'Rapat koordinasi pimpinan',exact:true})).toBeVisible()
  await expect(hero.locator('time').first()).toHaveText('09:00')
  const actions=page.getByRole('region',{name:'Perlu ditindak',exact:true})
  await expect(actions.getByText('Penyesuaian jadwal koordinasi',{exact:true})).toBeVisible()
  const schedule=page.getByRole('region',{name:'Jadwal hari ini',exact:true})
  await expect(schedule.getByRole('listitem')).toHaveText([
    /Rapat koordinasi pimpinan/,/Tinjauan anggaran PORA/,/Peninjauan venue/,/Pemeriksaan perlengkapan/,
  ])
  await expect(schedule.getByText('Briefing tim pelaksana',{exact:true})).toHaveCount(0)
  await expect(page.getByRole('region',{name:'Kas organisasi',exact:true}).getByText(/2\.900\.000/)).toBeVisible()
  const logo=page.getByAltText('Adiyoga Nusyirwan',{exact:true})
  await expect(logo).toHaveAttribute('src','/brand/adiyoga-nusjirwan-compact.webp')
  await expect.poll(()=>logo.evaluate(node=>(node as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
  for(const scheme of ['light','dark'] as const){
    await page.emulateMedia({colorScheme:scheme})
    await expect(page.locator('html')).toHaveAttribute('data-theme',scheme)
    for(const width of info.project.name==='mobile'?[360,390]:[1440]){
      await page.setViewportSize({width,height:880})
      await expect(page.getByRole('navigation',{name:width<600?'Navigasi utama mobile':'Navigasi desktop'})).toBeVisible()
      await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1)).toBe(true)
      await page.screenshot({path:info.outputPath('beranda-'+width+'-'+scheme+'.png'),animations:'disabled',fullPage:true})
    }
  }
  await hero.getByRole('link',{name:'Buka agenda'}).click()
  await expect(page.getByRole('heading',{name:'Agenda pimpinan'})).toBeVisible()
}))

test('Beranda asisten menampilkan agenda tetapi bukan posisi kas organisasi',async({page})=>useHome(page,'ui-pa',async()=>{
  await signIn(page)
  await expect(page.getByText(/Asisten atau tim inti/).filter({visible:true}).first()).toBeVisible()
  await expect(page.getByRole('region',{name:'Jadwal hari ini'}).getByText('Rapat koordinasi pimpinan',{exact:true})).toBeVisible()
  await expect(page.getByRole('region',{name:'Kas organisasi'})).toHaveCount(0)
}))

test('Beranda kosong tetap jelas dan dapat memuat ulang antrean yang gagal',async({page})=>useHome(page,'ui-empty-owner',async()=>{
  let first=true
  await page.route('**/api/v1/approvals/**',async route=>{
    if(first&&route.request().method()==='GET'){first=false;await route.fulfill({status:503,body:'Unavailable'});return}
    await route.fallback()
  })
  await signIn(page)
  await expect(page.getByRole('region',{name:'Jadwal hari ini'}).getByText('Tidak ada agenda aktif hari ini.')).toBeVisible()
  const actions=page.getByRole('region',{name:'Perlu ditindak',exact:true})
  await expect(actions.getByRole('alert')).toContainText('Sebagian antrean belum dimuat')
  await actions.getByRole('button',{name:'Coba lagi',exact:true}).click()
  await expect(actions.getByText('Tidak ada keputusan pada daftar ini')).toBeVisible()
}))
