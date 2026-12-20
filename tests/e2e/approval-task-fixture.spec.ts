import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {expect,test} from '@playwright/test'
import {fixtureApprovalTaskRoutes} from '../../apps/api/src/approvals/fixture-approval-task-routes'
import {hashToken} from '../../apps/api/src/access/repository'
import {scopePostgres} from '../../apps/api/src/postgres/request-scope'
import {sessionCookie} from '../../apps/api/src/access/auth'

test('approved rehearsal creates a single audited task after explicit browser confirmation',async({page})=>{
  test.setTimeout(85_000)
  test.skip(process.env.AYN_APPROVAL_TASK_REHEARSAL!=='1','Use playwright.approval-rehearsal.config.ts for the disposable loopback fixture')
  const db=new PGlite()
  const now=Math.floor(Date.now()/1000),expiry=now+86_400,token='4'.repeat(64)
  const approval=crypto.randomUUID()
  const officeOrigin='http://127.0.0.1'
  const requests:unknown[]=[]
  try{
    const files=['0001_iam_foundation','0003_iam_lifecycle','0004_pora_events','0005_agenda','0009_staging_iam_agenda_role',
      '0011_staging_delegation_role','0012_team_task_attachments','0013_staging_attachments_role','0014_team_core',
      '0016_team_collaboration','0020_administrative_approvals','0022_staging_request_scope','0024_staging_approvals_scoped',
      '0025_staging_team_scoped','proposals/approval_task_follow_up_fixture']
    for(const file of files)await db.exec(await readFile('database/postgres/'+file+'.sql','utf8'))
    await db.exec(`INSERT INTO ayn_office.workspaces VALUES ('fixture-office','Synthetic');
      INSERT INTO ayn_office.identities(subject,email,created_at) VALUES
        ('ui-owner','ui-owner@example.invalid',1),('ui-pa','ui-pa@example.invalid',1);
      INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at) VALUES
        ('ui-owner','ui-owner','fixture-office','owner',NULL,1,${expiry}),
        ('ui-pa','ui-pa','fixture-office','assistant','ui-owner',1,${expiry});`)
    await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES ($1,$2,$3,$4)',
      [await hashToken(token),'ui-owner',now-1,expiry])
    await db.query(`INSERT INTO ayn_office.approval_requests(id,requester_mandate_id,reviewer_mandate_id,title,description,status,version,
      updated_by_mandate_id,created_at,updated_at) VALUES ($1,'ui-pa','ui-owner','Persetujuan simulasi selesai',
      'Rincian rahasia simulasi','approved',2,'ui-owner',$2,$2)`,[approval,now])
    await db.exec('SET ROLE ayn_staging_iam_agenda')
    const native={query:db.query.bind(db),transaction:db.transaction.bind(db)}
    const app=fixtureApprovalTaskRoutes(async assertion=>assertion==='synthetic'?
      {subject:'ui-owner',email:'ui-owner@example.invalid',expiresAt:expiry}:undefined,
      (_env,mandate)=>scopePostgres(native,'ui-owner',token,mandate))
    // Session presentation is local to the rehearsal. No worker or provider logins are used.
    let signedIn=false
    await page.route('**/api/v1/health',route=>route.fulfill({json:{status:'ok',appName:'AYN Office rehearsal'}}))
    await page.route('**/api/v1/auth/session',route=>{
      if(route.request().method()==='POST') signedIn=true
      return signedIn?route.fulfill({json:{email:'ui-owner@example.invalid',mandates:[{
        id:'ui-owner',workspaceId:'fixture-office',workspaceName:'Synthetic',role:'owner',
        eventId:null,eventName:null,divisionId:null,divisionName:null,expiresAt:new Date(expiry*1000).toISOString(),
      }]}}):route.fulfill({status:401,json:{error:{code:'unauthorized'}}})
    })
    // Only presentation is bridged: the confirmed write goes to the actual restricted-role Hono/PGlite fixture.
    await page.route('**/api/v1/approvals/ui-owner',route=>route.fulfill({json:{canSubmit:false,next:null,entries:[{
      id:approval,title:'Persetujuan simulasi selesai',description:'Rincian rahasia simulasi',
      source:'administrative',requesterMandateId:'ui-pa',requesterEmail:'ui-pa@example.invalid',reviewerEmail:'ui-owner@example.invalid',
      status:'approved',decisionNote:'Catatan keputusan privat',createdAt:new Date(now*1000).toISOString(),
      updatedAt:new Date(now*1000).toISOString(),version:2,reviewAvailable:true,allowedActions:[],
    }]}}))
    await page.route('**/fixture-task-follow-up',async route=>{
      const incoming=route.request()
      const url=new URL(incoming.url())
      expect(url.origin.startsWith(officeOrigin+':')).toBe(true)
      expect(url.pathname).toBe('/api/v1/approvals/ui-owner/'+approval+'/fixture-task-follow-up')
      requests.push(incoming.postDataJSON())
      const response=await app.request(url,{
        method:incoming.method(),headers:{Origin:incoming.headers().origin??'','Content-Type':incoming.headers()['content-type']??'',
          'Cf-Access-Jwt-Assertion':'synthetic',Cookie:sessionCookie+'='+token},
        body:incoming.postData(),
      },{APP_MODE:'development',ACCESS_TEAM_DOMAIN:'fixture.cloudflareaccess.com',ACCESS_AUDIENCE:'a'.repeat(64)})
      // Simulate lost response after the actual transaction commits, then verify retry deduplication end to end.
      if(requests.length===1){expect(response.status).toBe(201);await route.abort();return}
      expect(response.status).toBe(200)
      await route.fulfill({status:response.status,contentType:'application/json',body:await response.text()})
    })
    await page.goto('/')
    await page.getByRole('button',{name:'Masuk',exact:true}).click()
    await expect(page.getByRole('heading',{name:'Ringkasan hari ini'})).toBeVisible({timeout:20000})
    await page.evaluate(()=>{location.hash='approval-title'})
    await page.getByRole('button',{name:'Lihat detail pengajuan'}).click()
    const detail=page.getByRole('dialog')
    const begin=detail.getByRole('button',{name:'Siapkan tindak lanjut simulasi'})
    await expect(begin).toHaveCount(0)
    await page.evaluate(()=>{
      const marker=document.createElement('meta')
      marker.name='ayn-local-approval-follow-up'
      marker.content='ui-owner'
      document.head.append(marker)
    })
    await page.keyboard.press('Escape')
    await expect(detail).toHaveCount(0)
    await page.getByRole('button',{name:'Lihat detail pengajuan'}).click()
    await begin.click()
    const form=detail.locator('form')
    await expect(form.getByLabel('Judul tugas')).toHaveValue('')
    await form.getByLabel('Judul tugas').fill('Tugas uji ditulis sendiri')
    const wib=new Date((now+7200+7*3600)*1000).toISOString().slice(0,16)
    await form.getByLabel('Tenggat (WIB)').fill(wib)
    await form.getByRole('button',{name:'Buat tugas simulasi'}).click()
    expect(requests).toHaveLength(0)
    await form.getByRole('checkbox').check()
    await form.getByRole('button',{name:'Buat tugas simulasi'}).click()
    await expect(form.getByRole('alert')).toHaveText('Hasil belum terkonfirmasi. Coba lagi dengan permintaan yang sama.')
    await form.getByRole('button',{name:'Coba lagi'}).click()
    await expect(detail.getByRole('status')).toHaveText('Tugas simulasi tercatat untuk pengaju.')
    expect(requests).toHaveLength(2)
    expect(requests[1]).toEqual(requests[0])
    expect(requests[0]).toEqual({id:expect.any(String),title:'Tugas uji ditulis sendiri',
      dueAt:new Date(wib+':00+07:00').toISOString(),sourceVersion:2,confirm:true})
    await db.exec('RESET ROLE')
    expect((await db.query('SELECT title,description,assignee_mandate_id FROM ayn_office.team_tasks')).rows)
      .toEqual([{title:'Tugas uji ditulis sendiri',description:'',assignee_mandate_id:'ui-pa'}])
    expect((await db.query('SELECT task_id FROM ayn_workflow_rehearsal.approval_task_receipts')).rows).toHaveLength(1)
    expect((await db.query('SELECT task_id FROM ayn_office.team_task_audit')).rows).toHaveLength(1)
  }finally{await db.close()}
})
