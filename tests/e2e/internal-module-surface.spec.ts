import {expect,test} from '@playwright/test'
import {startExecutiveFixture} from '../support/executive-fixture'

const views=[
  ['agenda','agenda-title','Agenda pimpinan'],
  ['tugas','team-office-title','Tugas'],
  ['persetujuan','approval-title','Persetujuan administratif'],
  ['pora','pora-title','PORA Office'],
  ['peta','gis-title','Peta wilayah'],
  ['keuangan','finance-title','Keuangan'],
  ['penggantian','reimbursement-title','Penggantian biaya'],
  ['sekretariat','secretariat-title','Sekretariat'],
  ['cms','cms-title','CMS Website'],
  ['undangan','invitation-title','Undangan tim'],
  ['notifikasi','access-notifications-title','Notifikasi'],
  ['push','push-demo-title','Pengaturan notifikasi simulasi'],
  ['profil','workspace-account','Profil dan pengaturan'],
] as const

test('surface modul internal memakai tema dan tetap terbaca pada mobile dan desktop',async({page},info)=>{
  test.setTimeout(75_000)
  const harness=await startExecutiveFixture()
  const assertion=await harness.assertion('ui-owner')
  try {
    await page.route('**/api/v1/**',async route=>{
      const req=route.request()
      const headers=new Headers(await req.allHeaders())
      headers.set('Cf-Access-Jwt-Assertion',assertion)
      const body=req.postDataBuffer()
      const response=await harness.app.request(req.url(),{
        method:req.method(),headers,body:body?new Uint8Array(body):undefined,
      },harness.bindings)
      await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())})
    })
    await page.setViewportSize(info.project.name==='mobile'?{width:390,height:844}:{width:1440,height:1000})
    await page.goto('/')
    await page.getByRole('button',{name:'Masuk',exact:true}).click()
    await expect(page.getByRole('heading',{name:'Ringkasan hari ini'})).toBeVisible()
    for (const scheme of ['light','dark'] as const) {
      await page.emulateMedia({colorScheme:scheme})
      await expect(page.locator('html')).toHaveAttribute('data-theme',scheme)
      for (const [id,hash,title] of views) {
        await page.evaluate(value=>{window.location.hash=value},hash)
        const heading=page.getByRole('heading',{name:title,exact:true})
        await expect(heading).toBeVisible()
        const styles=await heading.evaluate(element=>{
          const theme=element.closest('.desk-theme')
          const css=theme&&getComputedStyle(theme)
          return css?.getPropertyValue('--desk-paper').trim()
        })
        expect(styles,id).toBe(scheme==='dark'?'#131212':'#f8f7f5')
        await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1)).toBe(true)
        if (id==='keuangan') {
          const open=page.getByRole('button',{name:'Buka buku kas',exact:true})
          if (await open.isVisible()) await open.click()
          await expect(page.getByRole('term').filter({hasText:'Saldo buku kas'})).toBeVisible()
          await expect(page.getByText('Logistik rapat sintetis',{exact:true})).toBeVisible()
        }
        if (id==='sekretariat') {
          const open=page.getByRole('button',{name:'Buka register surat',exact:true})
          if (await open.isVisible()) await open.click()
          await expect(page.getByRole('heading',{name:'Ringkasan persuratan'})).toBeVisible()
          await expect(page.getByText('Permohonan koordinasi wilayah',{exact:true})).toBeVisible()
        }
        if (id==='peta') {
          const map=page.getByRole('region',{name:'Peta administratif sintetis'})
          await map.getByRole('button',{name:/Daftar lokasi/}).click()
          const list=page.getByRole('dialog',{name:'Daftar lokasi',exact:true})
          await list.getByRole('button',{name:/Balai Kegiatan Utara/}).click()
          const detail=page.getByRole('dialog',{name:'Balai Kegiatan Utara',exact:true})
          await expect(detail.getByText('Koordinasi wilayah Utara',{exact:true})).toBeVisible()
          await detail.getByRole('button',{name:'Tutup panel'}).click()
          const canvas=map.getByRole('region',{name:'Peta wilayah dan lokasi sintetis',includeHidden:true})
          await expect(canvas).toHaveAttribute('data-map-state','schematic')
          await expect(canvas.locator('[data-map-region]')).toHaveCount(2)
          await expect(canvas.getByRole('button',{name:'Buka lokasi Balai Kegiatan Utara'})).toBeVisible()
          await expect(canvas.getByText('Wilayah Utara',{exact:true})).toBeVisible()
          if (scheme==='dark') {
            await canvas.getByRole('button',{name:'Perbesar peta'}).click()
            const zoomed=canvas.getByRole('group',{name:/Area peta diperbesar/})
            const boundary=zoomed.locator('[data-map-region=north]')
            const before=await boundary.getAttribute('d')
            await zoomed.press('ArrowRight')
            await expect(boundary).not.toHaveAttribute('d',before!)
            await canvas.getByRole('button',{name:'Pusatkan peta'}).click()
            await expect(zoomed).toHaveCount(0)
          }

        }
        if (['persetujuan','keuangan','sekretariat','peta','profil'].includes(id)) {
          await page.mouse.move(1,1)
          await page.evaluate(()=>window.scrollTo(0,0))
          await page.screenshot({path:info.outputPath(scheme+'-'+id+'.png'),animations:'disabled'})
        }
      }
    }
  } finally {await harness.runtime.dispose()}
})
