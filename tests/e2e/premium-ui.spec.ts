import {expect,test} from '@playwright/test'
import {startAccessHarness} from '../support/access'

test.use({launchOptions:{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:["--enable-unsafe-swiftshader"]}})

test('render ruang kerja berisi data sintetis pada tema dan viewport utama',async({page},info)=>{
  test.setTimeout(110_000)
  const h=await startAccessHarness()
  const date=new Date()
  date.setHours(9,0,0,0)
  const start=date.getTime()
  const program=crypto.randomUUID()
  try {
    const rows=[
      h.database.prepare("INSERT INTO workspaces VALUES ('ui-visual','AYN Office · Simulasi')"),
      h.database.prepare(`INSERT INTO identities VALUES ('ui-owner','ui-owner@example.invalid',unixepoch()),
        ('ui-pa','ui-pa@example.invalid',unixepoch())`),
      h.database.prepare(`INSERT INTO mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at) VALUES
        ('ui-owner','ui-owner','ui-visual','owner',NULL,unixepoch()-10,unixepoch()+86400),
        ('ui-pa','ui-pa','ui-visual','assistant','ui-owner',unixepoch()-10,unixepoch()+3600)`),
      ...[
        ['Rapat koordinasi program','Balai Kegiatan Utara',start],
        ['Tinjauan anggaran kegiatan','Balai Kegiatan Utara',start+3_600_000],
        ['Peninjauan venue','Gelanggang Pemuda Selatan',start+86_400_000],
      ].map(([title,place,at])=>h.database.prepare(`INSERT INTO agenda_entries(workspace_id,id,owner_subject,visibility,title,location,
        notes,starts_at,ends_at,status,version,created_at,updated_at,updated_by)
        VALUES ('ui-visual',?,'ui-owner','office',?,?,'',?,?,'scheduled',1,unixepoch(),unixepoch(),'ui-owner')`)
        .bind(crypto.randomUUID(),title,place,at,Number(at)+2_700_000)),
      h.database.prepare(`INSERT INTO team_tasks(id,assignee_mandate_id,created_by_mandate_id,updated_by_mandate_id,
        title,description,due_at,created_at) VALUES (?,'ui-pa','ui-owner','ui-owner',
        'Tinjau konsep jadwal kunjungan','Pastikan ruang dan jadwal tim tersedia.',unixepoch()+1800,unixepoch())`).bind(crypto.randomUUID()),
      h.database.prepare(`INSERT INTO approval_requests(id,requester_mandate_id,reviewer_mandate_id,title,description,
        updated_by_mandate_id,created_at,updated_at) VALUES (?,'ui-pa','ui-owner','Penyesuaian jadwal koordinasi',
        'Ajukan perubahan jadwal koordinasi tim ke hari berikutnya.','ui-pa',unixepoch(),unixepoch())`).bind(crypto.randomUUID()),
      h.database.prepare(`INSERT INTO finance_entries(workspace_id,id,direction,amount_idr,occurred_on,memo,
        submitted_by,updated_by,status,updated_at) VALUES ('ui-visual',?,'income',3750000,date('now'),
        'Penerimaan kegiatan sintetis','ui-pa','ui-owner','approved',unixepoch())`).bind(crypto.randomUUID()),
      h.database.prepare(`INSERT INTO pora_programs(workspace_id,id,name,description,created_by_mandate_id,updated_by_mandate_id,created_at,updated_at)
        VALUES ('ui-visual',?,'Program wilayah sintetis','','ui-owner','ui-owner',unixepoch(),unixepoch())`).bind(program),
      h.database.prepare(`INSERT INTO pora_events(workspace_id,id,program_id,name,description,venue,starts_at_ms,ends_at_ms,
        created_by_mandate_id,updated_by_mandate_id,created_at,updated_at,synthetic_location_id)
        VALUES ('ui-visual',?,?,'Koordinasi wilayah Utara','','Balai Kegiatan Utara',?,?,
        'ui-owner','ui-owner',unixepoch(),unixepoch(),'balai-utara')`).bind(crypto.randomUUID(),program,start,start+3_600_000),
    ]
    await h.database.batch(rows)
    const token=await h.assertion('ui-owner')
    await page.route('**/api/v1/**',async route=>{
      const req=route.request()
      const headers=new Headers(await req.allHeaders())
      headers.set('Cf-Access-Jwt-Assertion',token)
      const body=req.postDataBuffer()
      const response=await h.app.request(req.url(),{method:req.method(),headers,body:body?new Uint8Array(body):undefined},h.bindings)
      await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())})
    })
    await page.setViewportSize(info.project.name==='mobile'?{width:390,height:844}:{width:1440,height:1000})
    await page.goto('/')
    await page.getByRole('button',{name:'Masuk',exact:true}).click()
    await expect(page.getByRole('heading',{name:'Ringkasan kantor'})).toBeVisible()
    const screens=[
      ['beranda','','Ringkasan kantor','Rapat koordinasi program'],
      ['agenda','agenda-title','Agenda pimpinan','Rapat koordinasi program'],
      ['tugas','team-office-title','Tugas','Tinjau konsep jadwal kunjungan'],
      ['persetujuan','approval-title','Persetujuan administratif','Penyesuaian jadwal koordinasi'],
      ['menu','workspace-menu','Ruang kerja','Peta wilayah'],
      ['gis','gis-title','Peta wilayah','Koordinasi wilayah Utara'],
      ['pengaturan','workspace-account','Profil dan pengaturan','Tema aplikasi'],
    ] as const
    for (const scheme of ['light','dark'] as const) {
      await page.emulateMedia({colorScheme:scheme})
      for (const [id,hash,title,content] of screens) {
        await page.evaluate(hash=>{window.location.hash=hash},hash)
        await expect(page.getByRole('heading',{name:title,exact:true})).toBeVisible()
        await expect(page.getByText(content,{exact:true}).filter({visible:true}).first()).toBeVisible()
        if (id==='agenda') {
          await page.getByRole('combobox',{name:'Periode'}).selectOption('month')
          await expect(page.getByLabel('Kalender bulanan')).toBeVisible()
        }
        if (id==='gis') {
          await expect(page.locator('[data-map-state]')).toHaveAttribute('data-map-state','ready')
          const venue=page.getByRole('button',{name:'Balai Kegiatan Utara',exact:true})
          await venue.click()
          await expect(venue).toHaveAttribute('aria-pressed','true')
        }
        await page.mouse.move(1,1)
        await page.evaluate(()=>window.scrollTo(0,0))
        await page.screenshot({path:info.outputPath(scheme+'-'+id+'.png'),fullPage:true,animations:'disabled'})
        for (const width of [360,390,430,768,1440]) {
          await page.setViewportSize({width,height:844})
          expect(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),
            id+' '+scheme+' '+width).toBe(true)
        }
        await page.setViewportSize(info.project.name==='mobile'?{width:390,height:844}:{width:1440,height:1000})
      }
    }
    await page.getByRole('radio',{name:'Terang'}).check()
    await expect(page.locator('html')).toHaveAttribute('data-theme','light')
    await page.reload()
    await expect(page.locator('html')).toHaveAttribute('data-theme','light')
    await expect(page.getByRole('heading',{name:'Profil dan pengaturan'})).toBeVisible()
  } finally { await h.runtime.dispose() }
})
