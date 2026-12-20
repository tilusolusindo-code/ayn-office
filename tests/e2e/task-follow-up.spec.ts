import {expect,test} from '@playwright/test'
import {startExecutiveFixture} from '../support/executive-fixture'

test('tindak lanjut diperiksa manual dan retry mengirim payload identik',async({page})=>{
  const fixture=await startExecutiveFixture()
  const sent:string[]=[]
  try {
    const token=await fixture.assertion('ui-owner')
    await page.route('**/api/v1/**',async route=>{
      const req=route.request()
      const body=req.postDataBuffer()
      const headers=new Headers(await req.allHeaders())
      headers.set('Cf-Access-Jwt-Assertion',token)
      const response=await fixture.app.request(req.url(),{method:req.method(),headers,body:body?new Uint8Array(body):undefined},fixture.bindings)
      if (req.method()==='POST'&&new URL(req.url()).pathname==='/api/v1/team/ui-owner/tasks') {
        sent.push(req.postData()??'')
        if (sent.length===1&&response.ok) {await route.abort();return}
      }
      await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())})
    })
    await page.goto('/#team-office-title')
    await page.getByRole('button',{name:'Masuk',exact:true}).click()
    const original=page.getByRole('button',{name:/Tinjau konsep jadwal kunjungan/})
    await original.click()
    await page.getByRole('button',{name:'Buat tindak lanjut'}).click()
    const draft=page.getByRole('dialog',{name:'Tugas tindak lanjut'})
    await expect(draft.getByLabel('Judul tugas')).toHaveValue('Tindak lanjut: Tinjau konsep jadwal kunjungan')
    await expect(draft.getByLabel('Anggota penerima')).toHaveValue('')
    await expect(draft.getByLabel('Rincian tugas')).toHaveValue('')
    await expect(draft.getByLabel('Tenggat (waktu perangkat)')).toHaveValue('')
    expect(sent).toHaveLength(0)
    await draft.getByLabel('Anggota penerima').selectOption('ui-pa')
    const due=await page.evaluate(()=>{
      const date=new Date(Date.now()+3_600_000)
      return new Date(+date-date.getTimezoneOffset()*60_000).toISOString().slice(0,16)
    })
    await draft.getByLabel('Tenggat (waktu perangkat)').fill(due)
    await draft.getByLabel('Judul tugas').fill('Tindak lanjut fixture telah diperiksa')
    await draft.getByRole('button',{name:'Simpan tugas'}).click()
    const retry=draft.getByRole('button',{name:'Coba ulang pengiriman'})
    await expect(retry).toBeVisible()
    await expect(draft.getByLabel('Judul tugas')).toHaveCount(0)
    await retry.click()
    await expect(draft).toHaveCount(0)
    expect(sent).toHaveLength(2)
    expect(sent[0]).toBe(sent[1])
    const result=await fixture.database.prepare("SELECT count(*) AS count FROM team_tasks WHERE title = ?")
      .bind('Tindak lanjut fixture telah diperiksa').first<{count:number}>()
    expect(result?.count).toBe(1)
  } finally {
    await fixture.runtime.dispose()
  }
})
