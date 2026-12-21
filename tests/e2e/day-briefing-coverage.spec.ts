import {expect,test} from '../support/office-test'

test('Briefing memeriksa agenda tersisa saat halaman awal hanya berisi agenda yang sudah lewat',async({page})=>{
  await page.clock.setFixedTime(new Date('2026-12-20T05:00:00Z'))
  const startsAt='2026-12-20T02:00:00.000Z'
  const past={id:'10000000-0000-4000-8000-000000000001',title:'Agenda pagi sintetis',startsAt,
    endsAt:'2026-12-20T03:00:00.000Z',location:'',notes:'',status:'scheduled',visibility:'office',version:1,hasConflict:false}
  await page.route(/\/api\/v1\/workspaces\/[^/]+\/agenda\?/,route=>
    route.fulfill({json:{entries:[past],next:{id:past.id,start:startsAt}}}))
  let requests=0
  await page.route(/\/api\/v1\/workspaces\/[^/]+\/agenda\/briefing\?/,async route=>{
    const query=new URL(route.request().url()).searchParams
    expect(query.get('from')).toBe('2026-12-19T17:00:00.000Z')
    expect(query.get('to')).toBe('2026-12-20T17:00:00.000Z')
    if(++requests===1) return route.fulfill({status:503})
    return route.fulfill({json:{scheduled:2,cancelled:0,conflicts:1,upcoming:[{
      id:'10000000-0000-4000-8000-000000000002',title:'Agenda siang sintetis',
      startsAt:'2026-12-20T07:00:00.000Z',endsAt:'2026-12-20T08:00:00.000Z',hasConflict:true,
    }]}})
  })
  await page.goto('/')
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  const briefing=page.getByRole('region',{name:'Briefing agenda'})
  await expect(briefing.getByRole('alert')).toContainText('Agenda tersisa belum dapat dikonfirmasi')
  await expect(briefing.getByText('Tidak ada agenda tersisa.')).toHaveCount(0)
  await briefing.getByRole('button',{name:'Coba lagi'}).click()
  await expect(briefing.getByRole('heading',{name:'Agenda siang sintetis'})).toBeVisible()
  await expect(briefing.getByText('Agenda berikutnya')).toBeVisible()
  await expect(briefing.getByText('Jadwal berbenturan')).toBeVisible()
  const timeline=page.getByRole('region',{name:'Jadwal hari ini'})
  await expect(timeline.getByText('Agenda pagi sintetis')).toBeVisible()
  await expect(timeline.getByText('Sebagian agenda ditampilkan.',{exact:false})).toBeVisible()
  expect(requests).toBe(2)

  await page.evaluate(()=>{location.hash='agenda-title'})
  const agenda=page.getByRole('region',{name:'Agenda pimpinan'})
  const disclosure=agenda.getByText('Briefing hari ini',{exact:true})
  await expect(disclosure).toBeVisible()
  expect(requests).toBe(2)
  await disclosure.click()
  await expect(agenda.getByRole('list',{name:'Agenda berikutnya'})).toContainText('Agenda siang sintetis')
  expect(requests).toBe(3)
})
