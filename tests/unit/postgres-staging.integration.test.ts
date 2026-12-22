import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {createLocalJWKSet,exportJWK,generateKeyPair,SignJWT} from 'jose'
import {afterAll,beforeAll,describe,expect,it,vi} from 'vitest'
import {ACCESS_NOTIFICATIONS_PATH,ACCEPT_INVITATION_PATH,SESSION_PATH,GOOGLE_COMPLETE_PATH,agendaPath,delegationPath,googleCalendarPath} from '../../packages/contracts/src/index'
import {createAccessVerifier} from '../../apps/api/src/access/identity'
import type {QueryClient} from '../../apps/api/src/access/postgres-delegation'
import {hashToken} from '../../apps/api/src/access/repository'
import {googleClient} from '../../apps/api/src/google/client'
import {createPostgresStaging} from '../../apps/api/src/postgres-staging'
import type {PostgresStagingBindings} from '../../apps/api/src/postgres-staging'
import {googleFixture,ownedCalendar,sharedCalendar} from '../support/google'

const origin = 'https://office-preview.example.invalid'
const team = 'ayn-test.cloudflareaccess.com'
const audience = 'a'.repeat(64)
const env = {APP_MODE:'development',ACCESS_TEAM_DOMAIN:team,ACCESS_AUDIENCE:audience,
  AYN_HYPERDRIVE:{connectionString:'isolated-fixture'}}

it('rejects upstream OAuth redirects without sending credentials to another origin',async()=>{
  const request=vi.fn<typeof fetch>(async()=>new Response(null,{status:307,headers:{Location:'https://redirect.example.invalid'}}))
  const google=googleClient({clientId:'synthetic',secret:'synthetic',redirect:origin+'/',tokenKey:'fixture'},request)
  await expect(google.exchange('synthetic-code','synthetic-verifier')).rejects.toMatchObject({reason:'unavailable'})
  expect(request).toHaveBeenCalledExactlyOnceWith('https://oauth2.googleapis.com/token',expect.objectContaining({redirect:'manual'}))
})

describe('restricted native staging HTTP',()=>{
  let db:PGlite
  beforeAll(async()=>{
    db=new PGlite()
    for (const name of ['0001_iam_foundation','0003_iam_lifecycle','0004_pora_events',
      '0005_agenda','0006_google_oauth','0007_agenda_google_outbox','0008_google_reconciliation',
      '0009_staging_iam_agenda_role','0010_staging_google_role','0011_staging_delegation_role',
      '0012_team_task_attachments','0013_staging_attachments_role','0014_team_core',
      '0016_team_collaboration',
      '0018_pora_report_metadata','0020_administrative_approvals','0022_staging_request_scope','0023_staging_pora_scoped',
      '0024_staging_approvals_scoped','0025_staging_team_scoped','0026_finance_cash_ledger','0027_finance_budgets','0028_pora_finance_snapshot',
      '0029_finance_reimbursements','0030_finance_proofs','0031_secretariat_letters','0032_secretariat_documents','0033_archive_attachments','0034_cms_editorial','0035_commerce_demo','0036_push_queue','0037_agenda_catalog_location','0048_pora_report_finalized_at_ms']) {
      await db.exec(await readFile(new URL('../../database/postgres/'+name+'.sql',import.meta.url),'utf8'))
    }
  },25_000)
  afterAll(async()=>{await db?.close()},20_000)

  it('runs invite, session, delegation, inbox, agenda and Google HTTP flows using only the restricted PostgreSQL role',async()=>{
    const invite='a'.repeat(64), outsideInvite='b'.repeat(64), now=Math.floor(Date.now()/1000)
    await db.exec(`
      INSERT INTO ayn_office.workspaces VALUES ('office','Synthetic'),('other','Separate');
      INSERT INTO ayn_office.invitations(id,token_hash,email,workspace_id,role,issued_at,expires_at,membership_expires_at)
        VALUES ('owner-invite','${await hashToken(invite)}','owner@example.invalid','office','owner',
          ${now-1},${now+600},${now+1800}),
        ('outside-invite','${await hashToken(outsideInvite)}','outside@example.invalid','other','owner',
          ${now-1},${now+600},${now+1800});
      SET ROLE ayn_staging_iam_agenda;
    `)
    await expect(db.query('SELECT * FROM ayn_office.google_calendar_audit')).rejects.toMatchObject({code:'42501'})
    expect((await db.query('SELECT results FROM ayn_office.pora_event_reports')).rows).toEqual([])
    await expect(db.query("UPDATE ayn_office.workspaces SET id='changed' WHERE id='office'")).rejects.toMatchObject({code:'42501'})
    const pair=await generateKeyPair('RS256')
    const keys=createLocalJWKSet({keys:[{...await exportJWK(pair.publicKey),kid:'test'}]})
    const close=vi.fn(async()=>{})
    const connect=vi.fn(()=>({query:db.query.bind(db),transaction:db.transaction.bind(db),close}))
    const pinnedCalendar={...ownedCalendar,id:'fixture-staging-uat@group.calendar.google.com'}
    const google=googleFixture(origin,'owner','owner@example.invalid',pinnedCalendar)
    const storageBindings={ATTACHMENT_PROVIDER:'supabase',SUPABASE_PROJECT_REF:'abcdefghijklmnopqrst',
      SUPABASE_STORAGE_SECRET_KEY:'sb_secret_fixture'}
    const objects=new Map<string,ArrayBuffer>()
    const archiveKeys=()=>[...objects.keys()].filter(key=>key.startsWith('archive/'))
    const storage=vi.fn<typeof fetch>(async (input,init)=>{
      const url=new URL(String(input))
      const key=url.pathname.split('/ayn-office-private/')[1]!
      expect(url.origin).toBe('https://abcdefghijklmnopqrst.supabase.co')
      expect(new Headers(init?.headers).get('apikey')).toBe(storageBindings.SUPABASE_STORAGE_SECRET_KEY)
      if (init?.method==='POST') {
        expect(new Headers(init.headers).get('x-upsert')).toBe('false')
        objects.set(key,init.body as ArrayBuffer)
        return new Response(null,{status:201})
      }
      if (init?.method==='DELETE') {
        for (const object of (JSON.parse(String(init.body)) as {prefixes:string[]}).prefixes) objects.delete(object)
        return new Response(null,{status:200})
      }
      return objects.has(key)?new Response(objects.get(key)):new Response(null,{status:404})
    })
    const verifier=createAccessVerifier(()=>keys)
    const worker=createPostgresStaging(verifier,connect,google.provider,storage)
    const assertion=(who:string,aud=audience)=>new SignJWT({email:who+'@example.invalid'})
      .setProtectedHeader({alg:'RS256',kid:'test'}).setIssuer('https://'+team).setSubject(who)
      .setAudience(aud).setIssuedAt().setExpirationTime('5m').sign(pair.privateKey)
    const owner=await assertion('owner'),evil=await assertion('other'),incorrect=await assertion('owner','b'.repeat(64))
    let cookie=''
    const send=(path:string,{token=owner,method='GET',body,from=origin,bindings={...env,...google.bindings,...storageBindings,
      ENABLE_POSTGRES_STAGING_GOOGLE:'true',GOOGLE_ALLOWED_CALENDAR_ID:pinnedCalendar.id}}:{
      token?:string;method?:string;body?:unknown;from?:string;bindings?:PostgresStagingBindings
    }={})=>worker.fetch(new Request(origin+path,{method,headers:{
      Origin:from,'Cf-Access-Jwt-Assertion':token,Cookie:cookie,
      ...(body===undefined||body instanceof FormData?{}:{'Content-Type':'application/json'}),
    },body:body===undefined||body instanceof FormData?body:JSON.stringify(body)}),bindings)

    expect((await send(SESSION_PATH,{token:''})).status).toBe(401)
    expect((await send(SESSION_PATH,{token:incorrect})).status).toBe(401)
    expect((await send(SESSION_PATH,{bindings:{...env,APP_MODE:'production'}})).status).toBe(503)
    expect((await send(SESSION_PATH,{bindings:{...env,TASK_ATTACHMENTS:{} as NonNullable<PostgresStagingBindings['TASK_ATTACHMENTS']>}})).status).toBe(503)
    expect(connect).not.toHaveBeenCalled()
    expect((await send(ACCEPT_INVITATION_PATH,{token:evil,method:'POST',body:{token:invite}})).status).toBe(403)
    expect((await send(ACCEPT_INVITATION_PATH,{method:'POST',body:{token:invite}})).status).toBe(204)
    expect((await send(ACCEPT_INVITATION_PATH,{method:'POST',body:{token:invite}})).status).toBe(403)
    const started=await send(SESSION_PATH,{method:'POST'})
    expect(started.status).toBe(204)
    const setCookie=started.headers.get('Set-Cookie')!
    expect(setCookie.split('; ')).toEqual(expect.arrayContaining(['Secure','HttpOnly','SameSite=Strict','Path=/']))
    cookie=setCookie.split(';')[0]!
    expect((await send(SESSION_PATH,{token:evil})).status).toBe(401)
    expect(await (await send(SESSION_PATH)).json()).toMatchObject({mandates:[{workspaceId:'office',role:'owner'}]})
    const inbox = await (await send(ACCESS_NOTIFICATIONS_PATH)).json() as {entries:{id:string;kind:string}[]}
    expect(inbox.entries[0]?.kind).toBe('granted')
    const read = await send(ACCESS_NOTIFICATIONS_PATH+'/'+inbox.entries[0]?.id+'/read',{method:'PATCH'})
    expect(await read.json()).toEqual({readAt:expect.any(String)})
    const delegation=delegationPath('owner-invite')
    expect((await send(delegationPath('wrong')+'/scopes')).status).toBe(404)
    expect(await (await send(delegation+'/scopes')).json()).toMatchObject({
      roles:expect.arrayContaining([{role:'assistant',scope:'workspace'}]),next:null,
    })
    const expiresAt=new Date((now+900)*1000).toISOString()
    const assistant={email:'other@example.invalid',role:'assistant',scopeId:null,membershipExpiresAt:expiresAt}
    const issue=await send(delegation+'/invitations',{method:'POST',body:assistant})
    expect(issue.status).toBe(201)
    const invitation=await issue.json() as {id:string;token:string}
    expect((await send(delegation+'/invitations',{method:'POST',body:assistant})).status).toBe(409)
    const issuedList=await (await send(delegation+'/invitations')).json()
    expect(issuedList).toMatchObject({entries:[{id:invitation.id,email:assistant.email,status:'active'}],next:null})
    expect(JSON.stringify(issuedList)).not.toContain(invitation.token)
    expect((await send(ACCEPT_INVITATION_PATH,{token:evil,method:'POST',body:{token:invitation.token}})).status).toBe(204)
    expect(await (await send(delegation+'/mandates')).json()).toMatchObject({
      entries:[{id:invitation.id,email:assistant.email,expiresAt}],next:null,
    })
    const renew={expectedExpiresAt:expiresAt,expiresAt:new Date((now+1100)*1000).toISOString()}
    const member=delegation+'/mandates/'+invitation.id
    expect((await send(member,{method:'PATCH',body:renew})).status).toBe(204)
    expect((await send(member,{method:'PATCH',body:renew})).status).toBe(409)
    const ownerTasks='/api/v1/team/owner-invite/tasks'
    const assistantTasks='/api/v1/team/'+invitation.id+'/tasks'
    const taskDraft={id:crypto.randomUUID(),assigneeMandateId:invitation.id,title:'Synthetic checklist task',
      description:'Fixture',dueAt:new Date((now+500)*1000).toISOString()}
    expect(await (await send('/api/v1/team/owner-invite/members')).json()).toMatchObject({entries:[{mandateId:invitation.id}],next:null})
    expect((await send(ownerTasks,{method:'POST',body:taskDraft})).status).toBe(201)
    expect((await send(ownerTasks,{method:'POST',body:taskDraft})).status).toBe(200)
    expect((await send(ownerTasks,{method:'POST',body:{...taskDraft,title:'Conflict'}})).status).toBe(409)
    expect((await send(ownerTasks,{method:'POST',body:{...taskDraft,id:crypto.randomUUID(),assigneeMandateId:'owner-invite'}})).status).toBe(404)
    const item={id:crypto.randomUUID(),label:'Pack synthetic documents',version:1}
    const ownerTask=ownerTasks+'/'+taskDraft.id
    expect((await send(ownerTask+'/checklist',{method:'POST',body:item})).status).toBe(201)
    expect((await send(ownerTask+'/checklist',{method:'POST',body:{...item,id:crypto.randomUUID()}})).status).toBe(409)
    const managingCookie=cookie
    const assistantSession=await send(SESSION_PATH,{token:evil,method:'POST'})
    expect(assistantSession.status).toBe(204)
    cookie=assistantSession.headers.get('Set-Cookie')!.split(';')[0]!
    const assistantCookie=cookie
    const officeLetters='/api/v1/secretariat/owner-invite'
    const assistantLetters='/api/v1/secretariat/'+invitation.id
    const letter={id:crypto.randomUUID(),direction:'incoming',reference:'YN-FIXTURE-01',letterDate:'2026-01-10',
      counterparty:'Synthetic sender',subject:'Synthetic letter',summary:'Synthetic summary'}
    const assignLetter={version:1,assigneeId:invitation.id,instruction:'Review the synthetic letter'}
    expect((await send(assistantLetters+'/letters',{token:evil,method:'POST',body:letter})).status).toBe(201)
    expect((await send(assistantLetters+'/letters',{token:evil,method:'POST',body:letter})).status).toBe(200)
    expect((await send(assistantLetters+'/letters',{token:evil,method:'POST',body:{...letter,id:crypto.randomUUID()}})).status).toBe(409)
    expect((await send(assistantLetters+'/letters/'+letter.id+'/archive',{token:evil,method:'POST',body:{version:1}})).status).toBe(409)
    expect((await send(assistantLetters+'/assignees',{token:evil})).status).toBe(404)
    expect((await send(officeLetters+'/letters',{token:evil})).status).toBe(404)
    cookie=managingCookie
    expect(await (await send(officeLetters+'/assignees')).json()).toMatchObject({entries:[{id:invitation.id,email:assistant.email}],next:null})
    expect((await send(officeLetters+'/letters/'+letter.id+'/assign',{method:'POST',body:{...assignLetter,assigneeId:'outside-invite'}})).status).toBe(409)
    expect((await send(officeLetters+'/letters/'+letter.id+'/assign',{method:'POST',body:assignLetter,from:'https://foreign.example.invalid'})).status).toBe(403)
    expect((await send(officeLetters+'/letters/'+letter.id+'/assign',{method:'POST',body:assignLetter})).status).toBe(204)
    expect((await send(officeLetters+'/letters/'+letter.id+'/assign',{method:'POST',body:assignLetter})).status).toBe(409)
    expect((await db.query('SELECT id FROM ayn_office.secretariat_letters')).rows).toEqual([])
    await expect(db.query('SELECT status FROM ayn_office.secretariat_letter_audit')).rejects.toMatchObject({code:'42501'})
    const ownerDocs=officeLetters+'/documents'
    const assistantDocs=assistantLetters+'/documents'
    const privateTemplate={id:crypto.randomUUID(),kind:'template',category:'minutes',confidentiality:'confidential',
      title:'Synthetic private template',content:'Private text'}
    expect((await send(ownerDocs,{method:'POST',body:privateTemplate})).status).toBe(201)
    const template={...privateTemplate,id:crypto.randomUUID(),confidentiality:'office',title:'Synthetic minutes',content:'Template version one'}
    expect((await send(ownerDocs,{method:'POST',body:template})).status).toBe(201)
    expect((await send(ownerDocs+'/'+template.id,{method:'PATCH',body:{version:1,title:template.title,content:'Template version two'}})).status).toBe(204)
    const document={id:crypto.randomUUID(),kind:'document',category:'minutes',confidentiality:'office',source:{id:template.id,version:1}}
    cookie=assistantCookie
    expect((await send(assistantDocs+'/'+privateTemplate.id,{token:evil})).status).toBe(404)
    expect((await send(assistantDocs,{token:evil,method:'POST',body:{...document,source:{id:privateTemplate.id,version:1}}})).status).toBe(404)
    expect((await send(assistantDocs,{token:evil,method:'POST',body:document})).status).toBe(201)
    expect((await send(assistantDocs,{token:evil,method:'POST',body:document})).status).toBe(200)
    expect(await (await send(assistantDocs+'/'+document.id,{token:evil})).json())
      .toMatchObject({content:template.content,source:document.source,version:1,canEdit:true,canFinalize:false})
    const archiveForm=(id:string,content='Synthetic private archive')=>{
      const form=new FormData()
      form.set('id',id)
      form.set('file',new File([content],'archive.txt',{type:'text/plain'}))
      return form
    }
    const archiveId=crypto.randomUUID()
    const documentFiles=assistantDocs+'/'+document.id+'/attachments'
    const firstArchiveV=documentFiles+'?version=1'
    expect((await send(firstArchiveV,{token:evil,method:'POST',body:archiveForm(archiveId)})).status).toBe(201)
    expect((await send(firstArchiveV,{token:evil,method:'POST',body:archiveForm(archiveId)})).status).toBe(204)
    expect((await send(firstArchiveV,{token:evil,method:'POST',body:archiveForm(archiveId,'Different fixture')})).status).toBe(409)
    expect(archiveKeys()).toHaveLength(1)
    const rollbackArchiveWorker=createPostgresStaging(verifier,()=>({query:db.query.bind(db),close:async()=>{},
      transaction:operation=>db.transaction(async tx=>operation({query:async <Row>(sql:string,params?:Parameters<QueryClient['query']>[1])=>{
        const result=await tx.query<Row>(sql,params)
        if (sql.includes('INSERT INTO ayn_office.archive_attachments')) throw new Error('Synthetic archive rollback')
        return result
      }})),
    }),google.provider,storage)
    const failedArchiveId=crypto.randomUUID()
    const rolledBackArchive=await rollbackArchiveWorker.fetch(new Request(origin+firstArchiveV,{
      method:'POST',body:archiveForm(failedArchiveId),headers:{Origin:origin,'Cf-Access-Jwt-Assertion':evil,Cookie:assistantCookie},
    }),{...env,...storageBindings})
    expect(rolledBackArchive.status).toBe(503)
    expect(archiveKeys()).toHaveLength(1)
    expect(await (await send(firstArchiveV,{token:evil})).json()).toMatchObject({entries:[{id:archiveId,version:1}],canUpload:true})
    expect((await send(assistantDocs+'/'+document.id+'/finalize',{token:evil,method:'POST',body:{version:1}})).status).toBe(409)
    cookie=managingCookie
    expect((await send(ownerDocs+'/'+document.id+'/finalize',{method:'POST',body:{version:1}})).status).toBe(204)
    expect((await send(ownerDocs+'/'+document.id,{method:'PATCH',body:{version:2,title:'Too late',content:'No changes'}})).status).toBe(409)
    expect(await (await send(ownerDocs+'/'+document.id+'/history')).json()).toMatchObject({
      entries:[{version:2,status:'final'},{version:1,status:'draft'}],next:null,
    })
    cookie=assistantCookie
    const documentPdfResponse=await send(assistantDocs+'/'+document.id+'/pdf',{token:evil,method:'POST',body:{version:2}})
    expect(documentPdfResponse.status).toBe(200)
    expect(documentPdfResponse.headers.get('Cache-Control')).toBe('no-store')
    expect((await documentPdfResponse.text()).startsWith('%PDF')).toBe(true)
    expect(await (await send(documentFiles+'?version=2',{token:evil})).json()).toMatchObject({entries:[{id:archiveId,version:1}],canUpload:false})
    expect((await send(documentFiles+'?version=2',{token:evil,method:'POST',body:archiveForm(crypto.randomUUID())})).status).toBe(409)
    const archiveDownload=documentFiles+'/'+archiveId+'/download?version=2'
    expect(await (await send(archiveDownload,{token:evil})).text()).toBe('Synthetic private archive')
    const archiveKey=archiveKeys()[0]!
    const goodArchive=objects.get(archiveKey)!
    const badArchive=goodArchive.slice(0)
    const corruptByte=new DataView(badArchive)
    corruptByte.setUint8(0,corruptByte.getUint8(0)^1)
    objects.set(archiveKey,badArchive)
    expect((await send(archiveDownload,{token:evil})).status).toBe(503)
    objects.set(archiveKey,goodArchive)
    storage.mockClear()
    await expect(db.query('SELECT id FROM ayn_office.secretariat_document_exports')).rejects.toMatchObject({code:'42501'})
    cookie=assistantCookie
    expect(await (await send(assistantLetters+'/letters',{token:evil})).json()).toMatchObject({
      entries:[{id:letter.id,version:2,status:'assigned',canAssign:false,canArchive:true,assigneeEmail:assistant.email}],next:null,
    })
    expect((await send(assistantLetters+'/letters/'+letter.id+'/archive',{token:evil,method:'POST',body:{version:2}})).status).toBe(204)
    expect(await (await send(assistantLetters+'/letters',{token:evil})).json()).toMatchObject({
      entries:[{id:letter.id,version:3,status:'archived',canArchive:false}],next:null,
    })
    const ownerCms='/api/v1/cms/owner-invite/drafts'
    const assistantCms='/api/v1/cms/'+invitation.id+'/drafts'
    const article={id:crypto.randomUUID(),slug:'synthetic-editorial',title:'Synthetic article',content:'Private editorial text'}
    expect((await send(assistantCms,{token:evil,method:'POST',body:article})).status).toBe(201)
    expect((await send(assistantCms,{token:evil,method:'POST',body:article})).status).toBe(200)
    expect((await send(assistantCms,{token:evil,method:'POST',body:{...article,id:crypto.randomUUID()}})).status).toBe(409)
    expect((await send(assistantCms+'/'+article.id+'/submit',{token:evil,method:'POST',body:{version:1}})).status).toBe(204)
    expect((await send(assistantCms+'/'+article.id+'/decision',{token:evil,method:'POST',body:{version:2,decision:'approve'}})).status).toBe(409)
    cookie=managingCookie
    expect(await (await send(ownerCms)).json()).toMatchObject({entries:[{id:article.id,status:'in_review',canDecide:true}],canExport:false})
    expect((await send(ownerCms+'/'+article.id+'/decision',{method:'POST',body:{version:2,decision:'request_changes',reason:'Revise the fixture'}})).status).toBe(204)
    cookie=assistantCookie
    expect((await send(assistantCms+'/'+article.id,{token:evil,method:'PATCH',body:{version:3,title:article.title,content:'Revised synthetic content'}})).status).toBe(204)
    expect((await send(assistantCms+'/'+article.id+'/submit',{token:evil,method:'POST',body:{version:4}})).status).toBe(204)
    cookie=managingCookie
    expect((await send(ownerCms+'/'+article.id+'/decision',{method:'POST',body:{version:5,decision:'approve'}})).status).toBe(204)
    expect((await send(ownerCms+'/'+article.id+'/decision',{method:'POST',body:{version:5,decision:'approve'}})).status).toBe(409)
    const exportPath=ownerCms+'/'+article.id+'/export-demo'
    expect((await send(exportPath,{method:'POST',body:{version:6}})).status).toBe(404)
    const cmsDemoBindings={...env,...storageBindings,ENABLE_DEMO:'true'}
    const exportedArticle=await send(exportPath,{method:'POST',body:{version:6},bindings:cmsDemoBindings})
    expect(exportedArticle.status).toBe(200)
    expect(await exportedArticle.json()).toEqual({schema:1,slug:article.slug,title:article.title,content:'Revised synthetic content'})
    expect((await db.query('SELECT id FROM ayn_office.cms_draft_revisions')).rows).toEqual([])
    await expect(db.query('SELECT export_id FROM ayn_office.cms_snapshot_exports')).rejects.toMatchObject({code:'42501'})
    cookie=assistantCookie
    const ownerCommerce='/api/v1/commerce-demo/owner-invite'
    const assistantCommerce='/api/v1/commerce-demo/'+invitation.id
    const card={id:crypto.randomUUID(),credits:50}
    const checkout={id:crypto.randomUUID(),giftId:card.id,items:[{sku:'workshop',quantity:1}]}
    expect((await send(assistantCommerce,{token:evil})).status).toBe(404)
    expect((await send(assistantCommerce+'/gifts',{token:evil,method:'POST',body:card,bindings:cmsDemoBindings})).status).toBe(404)
    cookie=managingCookie
    expect((await send(ownerCommerce+'/gifts',{method:'POST',body:card,bindings:cmsDemoBindings})).status).toBe(201)
    expect((await send(ownerCommerce+'/gifts',{method:'POST',body:card,bindings:cmsDemoBindings})).status).toBe(200)
    cookie=assistantCookie
    const buy=(body:typeof checkout)=>send(assistantCommerce+'/orders',{token:evil,method:'POST',body,bindings:cmsDemoBindings})
    expect((await buy(checkout)).status).toBe(201)
    expect((await buy(checkout)).status).toBe(200)
    expect((await buy({...checkout,id:crypto.randomUUID()})).status).toBe(409)
    expect(await (await send(assistantCommerce,{token:evil,bindings:cmsDemoBindings})).json()).toMatchObject({
      canIssue:false,cards:[{id:card.id,balance:10}],orders:[{id:checkout.id,total:40}],
    })
    const deviceId=crypto.randomUUID()
    const devicePath='/api/v1/push-demo/device'
    const simulatedPush={...env,ENABLE_DEMO:'true',ENABLE_PUSH_SIMULATION:'true'}
    expect((await send(devicePath+'?deviceId='+deviceId,{token:evil})).status).toBe(404)
    expect((await send(devicePath,{token:evil,method:'PUT',body:{deviceId},bindings:simulatedPush})).status).toBe(204)
    expect(await (await send(devicePath+'?deviceId='+deviceId,{token:evil,bindings:simulatedPush})).json()).toMatchObject({enabled:true})
    expect((await send('/api/v1/push-demo/preferences',{token:evil,method:'PUT',bindings:simulatedPush,
      body:{access:true,tasks:false,approvals:false,quietStart:null,quietEnd:null,offsetMinutes:0}})).status).toBe(204)
    cookie=managingCookie
    expect(await (await send(devicePath+'?deviceId='+deviceId,{bindings:simulatedPush})).json()).toMatchObject({enabled:false})
    expect((await send(devicePath,{method:'DELETE',body:{deviceId},bindings:simulatedPush})).status).toBe(404)
    cookie=assistantCookie
    const approval={id:crypto.randomUUID(),title:'Synthetic administrative decision',description:'Synthetic request'}
    const assistantApprovals='/api/v1/approvals/'+invitation.id
    const ownerApprovals='/api/v1/approvals/owner-invite'
    expect((await send(assistantApprovals,{token:evil,method:'POST',body:approval})).status).toBe(201)
    expect((await send(assistantApprovals,{token:evil,method:'POST',body:approval})).status).toBe(200)
    const approve={version:1,action:'approve',note:''}
    expect((await send(assistantApprovals+'/'+approval.id,{token:evil,method:'PATCH',body:approve})).status).toBe(409)
    cookie=managingCookie
    expect(await (await send(ownerApprovals)).json()).toMatchObject({entries:[{id:approval.id,status:'pending',allowedActions:['approve','reject']}]})
    const approvalInbox=await (await send(ACCESS_NOTIFICATIONS_PATH)).json() as {entries:{id:string;kind:string;approval?:{title:string}}[]}
    const approvalNotice=approvalInbox.entries.find(entry=>entry.kind==='approval_requested')!
    expect(approvalNotice.approval?.title).toBe(approval.title)
    expect((await send(ACCESS_NOTIFICATIONS_PATH+'/'+approvalNotice.id+'/read',{method:'PATCH'})).status).toBe(200)
    expect((await send(ownerApprovals+'/'+approval.id,{method:'PATCH',body:approve})).status).toBe(204)
    expect((await send(ownerApprovals+'/'+approval.id,{method:'PATCH',body:approve})).status).toBe(409)
    cookie=assistantSession.headers.get('Set-Cookie')!.split(';')[0]!
    expect(await (await send(assistantApprovals,{token:evil})).json()).toMatchObject({entries:[{id:approval.id,status:'approved',allowedActions:[]}]})
    const assistantTask=assistantTasks+'/'+taskDraft.id
    const assignedInbox=await (await send(ACCESS_NOTIFICATIONS_PATH,{token:evil})).json() as {entries:{id:string;kind:string;task?:{title:string}}[]}
    const assignedNotice=assignedInbox.entries.find(entry=>entry.kind==='task_assigned')!
    expect(assignedNotice.task?.title).toBe(taskDraft.title)
    expect(await (await send(ACCESS_NOTIFICATIONS_PATH+'/'+assignedNotice.id+'/read',{token:evil,method:'PATCH'})).json())
      .toMatchObject({readAt:expect.any(String)})
    expect((await send(ownerTasks,{token:evil})).status).toBe(404)
    expect((await send(assistantTask,{token:evil,method:'PATCH',body:{version:2,status:'in_progress'}})).status).toBe(204)
    expect((await send(assistantTask,{token:evil,method:'PATCH',body:{version:3,status:'submitted'}})).status).toBe(409)
    expect((await send(assistantTask+'/checklist/'+item.id,{token:evil,method:'PATCH',body:{version:3,action:'complete'}})).status).toBe(204)
    expect((await send(assistantTask,{token:evil,method:'PATCH',body:{version:4,status:'submitted'}})).status).toBe(204)
    cookie=managingCookie
    expect((await send(ACCESS_NOTIFICATIONS_PATH+'/'+assignedNotice.id+'/read',{method:'PATCH'})).status).toBe(404)
    expect(await (await send(ownerTasks)).json()).toMatchObject({entries:[{id:taskDraft.id,status:'submitted',version:5,
      checklist:[{id:item.id,completed:true}],allowedStatuses:['in_progress','completed']}]})
    expect((await send(ownerTask,{method:'PATCH',body:{version:5,status:'completed'}})).status).toBe(204)
    const transferable={...taskDraft,id:crypto.randomUUID(),title:'Synthetic reassignment'}
    const reassignment=ownerTasks+'/'+transferable.id
    expect((await send(ownerTasks,{method:'POST',body:transferable})).status).toBe(201)
    const comment={id:crypto.randomUUID(),body:'Synthetic review note',assignmentGeneration:1}
    expect((await send(reassignment+'/comments',{method:'POST',body:comment})).status).toBe(201)
    expect((await send(reassignment+'/comments',{method:'POST',body:comment})).status).toBe(200)
    const beforeTransfer=(await (await send(reassignment+'/comments')).json()) as {entries:{id:string}[]}
    expect(beforeTransfer.entries).toMatchObject([{id:comment.id}])
    const currentAssistant=assistantSession.headers.get('Set-Cookie')!.split(';')[0]!
    cookie=currentAssistant
    const commentInbox=await (await send(ACCESS_NOTIFICATIONS_PATH,{token:evil})).json() as {entries:{id:string;kind:string}[]}
    const commentNotice=commentInbox.entries.find(entry=>entry.kind==='task_commented')!
    expect(JSON.stringify(commentInbox)).not.toContain(comment.body)
    expect((await send(ACCESS_NOTIFICATIONS_PATH+'/'+commentNotice.id+'/read',{token:evil,method:'PATCH'})).status).toBe(200)
    cookie=managingCookie
    const handover=await send(member+'/handover',{method:'POST',body:{email:'successor@example.invalid',expectedExpiresAt:renew.expiresAt}})
    expect(handover.status).toBe(201)
    const transfer=await handover.json() as {id:string;token:string}
    expect((await send(ACCEPT_INVITATION_PATH,{token:await assertion('successor'),method:'POST',body:{token:transfer.token}})).status).toBe(204)
    expect(await (await send(reassignment+'/transfer-options')).json()).toMatchObject({version:1,entries:[{mandateId:transfer.id}]})
    const move={version:1,newAssigneeMandateId:transfer.id,dueAt:transferable.dueAt,reason:'Synthetic handover'}
    expect((await send(reassignment+'/transfer',{method:'POST',body:move})).status).toBe(204)
    expect((await send(reassignment+'/transfer',{method:'POST',body:move})).status).toBe(409)
    expect((await send(reassignment+'/comments',{method:'POST',body:{...comment,id:crypto.randomUUID()}})).status).toBe(409)
    const successorToken=await assertion('successor')
    const successorSession=await send(SESSION_PATH,{token:successorToken,method:'POST'})
    expect(successorSession.status).toBe(204)
    cookie=successorSession.headers.get('Set-Cookie')!.split(';')[0]!
    expect(await (await send('/api/v1/team/'+transfer.id+'/tasks/'+transferable.id+'/comments',{token:successorToken})).json())
      .toMatchObject({assignmentGeneration:2,entries:[{id:comment.id,assignmentGeneration:1}]})
    const successorInbox=await (await send(ACCESS_NOTIFICATIONS_PATH,{token:successorToken})).json()
    expect(successorInbox).toMatchObject({entries:expect.arrayContaining([{id:expect.any(String),kind:'task_reassigned',
      task:{title:transferable.title,dueAt:transferable.dueAt},readAt:null,createdAt:expect.any(String),
      scope:{workspaceName:'Synthetic',eventName:null,divisionName:null}}])})
    cookie=currentAssistant
    expect((await send(assistantTasks+'/'+transferable.id+'/comments',{token:evil})).status).toBe(404)
    expect((await send(ACCESS_NOTIFICATIONS_PATH+'/'+commentNotice.id+'/read',{token:evil,method:'PATCH'})).status).toBe(404)
    cookie=managingCookie
    expect((await send(member,{method:'DELETE'})).status).toBe(404)
    expect((await send(delegation+'/mandates/'+transfer.id,{method:'DELETE'})).status).toBe(204)
    expect(await (await send(delegation+'/mandates')).json()).toEqual({entries:[],next:null})
    const pending=await send(delegation+'/invitations',{method:'POST',body:{...assistant,email:'cancelled@example.invalid'}})
    expect(pending.status).toBe(201)
    const cancelled=await pending.json() as {id:string;token:string}
    expect((await send(delegation+'/invitations/'+cancelled.id,{method:'DELETE'})).status).toBe(204)
    expect((await send(ACCEPT_INVITATION_PATH,{token:await assertion('cancelled'),method:'POST',body:{token:cancelled.token}})).status).toBe(403)
    const agenda=agendaPath('office')
    const data={id:crypto.randomUUID(),title:'Synthetic appointment',location:'Fixture',notes:'',visibility:'office',
      startsAt:'2027-01-05T12:00:00.000Z',endsAt:'2027-01-05T13:00:00.000Z'}
    expect((await send(agenda,{method:'POST',body:data,from:'https://outside.example.invalid'})).status).toBe(403)
    expect((await send(agendaPath('other'),{method:'POST',body:data})).status).toBe(404)
    expect((await send(agenda,{method:'POST',body:data})).status).toBe(201)
    expect(await (await send(agenda+'/'+data.id)).json()).toMatchObject({title:data.title,version:1})
    const calendar=googleCalendarPath('office')
    expect((await send(googleCalendarPath('other'))).status).toBe(404)
    const kickoff=await send(calendar+'/start',{method:'POST'})
    expect(kickoff.status).toBe(200)
    const consent=google.consent('staging',(await kickoff.json() as {url:string}).url)
    expect((await send(GOOGLE_COMPLETE_PATH,{method:'POST',body:consent})).status).toBe(200)
    expect((await send(GOOGLE_COMPLETE_PATH,{method:'POST',body:consent})).status).toBe(400)
    expect((await send(calendar+'/calendar',{method:'PUT',body:{id:sharedCalendar.id}})).status).toBe(404)
    expect((await send(calendar+'/calendar',{method:'PUT',body:{id:pinnedCalendar.id}})).status).toBe(200)
    const sync=await send(agenda+'/'+data.id+'/google',{method:'POST',body:{consent:true,meet:true}})
    expect(sync.status).toBe(200)
    expect(await sync.json()).toMatchObject({sync:{state:'synced',meet:'pending'}})
    expect(google.eventWrites.map(write=>write.method)).toEqual(['POST'])
    const imported={id:'synthetic-import',etag:'"source-1"',summary:'Synthetic import',status:'confirmed',
      start:{dateTime:data.startsAt},end:{dateTime:data.endsAt}}
    google.changePage(null,null,Response.json({items:[imported],nextSyncToken:'first'}))
    expect((await send(calendar+'/changes/pull',{method:'POST'})).status).toBe(200)
    const selection={id:imported.id,etag:imported.etag,consent:true}
    const add=await send(calendar+'/changes/import',{method:'POST',body:selection})
    expect(add.status).toBe(201)
    const {agendaId}=await add.json() as {agendaId:string}
    expect((await send(calendar+'/changes/import',{method:'POST',body:selection})).status).toBe(200)
    expect(await (await send(agenda+'/'+agendaId)).json()).toMatchObject({title:imported.summary,version:1})
    await db.exec('UPDATE ayn_office.google_calendar_pull SET next_at=0')
    google.changePage('first',null,Response.json({items:[{...imported,etag:'"source-2"',summary:'Updated import'}],nextSyncToken:'second'}))
    expect((await send(calendar+'/changes/pull',{method:'POST'})).status).toBe(200)
    const {reviews}=await (await send(calendar+'/changes')).json() as {reviews:{revision:string}[]}
    expect(reviews).toHaveLength(1)
    const decision={agendaId,revision:reviews[0]!.revision,localVersion:1,choice:'google'}
    expect((await send(calendar+'/changes/reconcile',{method:'POST',body:decision})).status).toBe(200)
    expect((await send(calendar+'/changes/reconcile',{method:'POST',body:decision})).status).toBe(409)
    expect(await (await send(agenda+'/'+agendaId)).json()).toMatchObject({title:'Updated import',version:2})
    expect((await send(calendar,{method:'DELETE'})).status).toBe(204)
    expect(google.revoked).toEqual(['synthetic-refresh-staging'])
    const task=crypto.randomUUID(),fileId=crypto.randomUUID()
    await db.exec(`RESET ROLE;
      INSERT INTO ayn_office.team_tasks(id,assignee_mandate_id,created_by_mandate_id,updated_by_mandate_id,title,description,due_at,created_at)
        VALUES ('${task}','owner-invite','owner-invite','owner-invite','Synthetic task','',${now+600},${now});
      SET ROLE ayn_staging_iam_agenda`)
    const files='/api/v1/team/owner-invite/tasks/'+task+'/attachments'
    const form=new FormData()
    form.set('id',fileId)
    form.set('assignmentGeneration','1')
    form.set('file',new File(['synthetic attachment'],'fixture.txt',{type:'text/plain'}))
    const inactiveProvider={...env,...storageBindings,SUPABASE_STORAGE_SECRET_KEY:undefined}
    expect(await (await send(files,{bindings:inactiveProvider})).json()).toMatchObject({canUpload:false})
    expect((await send(files,{method:'POST',body:form,bindings:inactiveProvider})).status).toBe(503)
    expect((await send(files,{method:'POST',body:form,from:'https://outside.example.invalid'})).status).toBe(403)
    expect((await send(files.replace('owner-invite','wrong'),{method:'POST',body:form})).status).toBe(404)
    expect(storage).not.toHaveBeenCalled()
    expect((await send(files,{method:'POST',body:form})).status).toBe(201)
    expect((await send(files,{method:'POST',body:form})).status).toBe(200)
    expect(objects.size-archiveKeys().length).toBe(1)
    expect(await (await send(files)).json()).toMatchObject({entries:[{id:fileId,name:'fixture.txt'}]})
    const download=files+'/'+fileId+'/download?generation=1'
    const content=await send(download)
    expect(content.headers.get('Content-Disposition')).toContain('attachment;')
    expect(content.headers.get('Cache-Control')).toBe('no-store')
    expect(await content.text()).toBe('synthetic attachment')
    const rollbackFileId=crypto.randomUUID()
    const rollbackForm=new FormData()
    rollbackForm.set('id',rollbackFileId)
    rollbackForm.set('assignmentGeneration','1')
    rollbackForm.set('file',new File(['synthetic rollback'],'rollback.txt',{type:'text/plain'}))
    const rollbackWorker=createPostgresStaging(verifier,()=>({query:db.query.bind(db),close:async()=>{},
      transaction:operation=>db.transaction(async tx=>{
        await operation(tx)
        throw new Error('Synthetic forced rollback')
      }),
    }),google.provider,storage)
    const rolledBack=await rollbackWorker.fetch(new Request(origin+files,{method:'POST',body:rollbackForm,headers:{
      Origin:origin,'Cf-Access-Jwt-Assertion':owner,Cookie:cookie,
    }}),{...env,...storageBindings})
    expect(rolledBack.status).toBe(503)
    expect(objects.size-archiveKeys().length).toBe(1)
    expect((await db.query('SELECT id FROM ayn_office.team_task_attachments WHERE id=$1',[rollbackFileId])).rows).toEqual([])
    expect((await send(download.replace('generation=1','generation=2'))).status).toBe(409)
    expect((await send(download.replace('owner-invite','wrong'))).status).toBe(404)
    const ownerCookie=cookie, outsideToken=await assertion('outside')
    expect((await send(ACCEPT_INVITATION_PATH,{token:outsideToken,method:'POST',body:{token:outsideInvite}})).status).toBe(204)
    const outsideSession=await send(SESSION_PATH,{token:outsideToken,method:'POST'})
    expect(outsideSession.status).toBe(204)
    cookie=outsideSession.headers.get('Set-Cookie')!.split(';')[0]!
    const beforeDenied=storage.mock.calls.length
    expect((await send(download.replace('owner-invite','outside-invite'),{token:outsideToken})).status).toBe(404)
    expect(storage).toHaveBeenCalledTimes(beforeDenied)
    expect((await send('/api/v1/approvals/outside-invite/'+approval.id,{token:outsideToken,method:'PATCH',body:approve})).status).toBe(404)
    const outsideLetters='/api/v1/secretariat/outside-invite/letters'
    expect(await (await send(outsideLetters,{token:outsideToken})).json()).toEqual({entries:[],next:null})
    expect((await send(outsideLetters+'/'+letter.id+'/archive',{token:outsideToken,method:'POST',body:{version:3}})).status).toBe(404)
    expect((await send('/api/v1/secretariat/outside-invite/documents/'+document.id+'?version=2',{token:outsideToken})).status).toBe(404)
    const beforePrivateRead=storage.mock.calls.length
    expect((await send(archiveDownload.replace(invitation.id,'outside-invite'),{token:outsideToken})).status).toBe(404)
    expect(storage).toHaveBeenCalledTimes(beforePrivateRead)

    expect(await (await send('/api/v1/cms/outside-invite/drafts',{token:outsideToken})).json()).toMatchObject({entries:[]})
    const outsideCommerce='/api/v1/commerce-demo/outside-invite'
    expect(await (await send(outsideCommerce,{token:outsideToken,bindings:cmsDemoBindings})).json()).toEqual({canIssue:true,cards:[],orders:[]})
    expect((await send(outsideCommerce+'/orders',{token:outsideToken,method:'POST',body:{...checkout,id:crypto.randomUUID()},bindings:cmsDemoBindings})).status).toBe(409)
    const outsidePora='/api/v1/pora/outside-invite'
    const ownerPora='/api/v1/pora/owner-invite'
    const program={id:crypto.randomUUID(),name:'PORA synthetic',description:'Fixture'}
    const event={id:crypto.randomUUID(),programId:program.id,name:'Synthetic event',description:'Fixture',venue:'Fixture',
      startsAt:new Date(now*1000-7_200_000).toISOString(),endsAt:new Date(now*1000-3_600_000).toISOString(),locationId:'balai-utara'}
    expect((await send(outsidePora+'/programs',{token:outsideToken,method:'POST',body:program})).status).toBe(201)
    expect((await send(outsidePora+'/events',{token:outsideToken,method:'POST',body:event})).status).toBe(201)
    cookie=ownerCookie
    expect((await send(ownerPora+'/programs',{method:'POST',body:program})).status).toBe(201)
    expect((await send(ownerPora+'/events',{method:'POST',body:event})).status).toBe(201)
    const eventUrl=ownerPora+'/events/'+event.id
    const divisionId=crypto.randomUUID()
    expect((await send(eventUrl+'/committee/divisions',{method:'POST',body:{id:divisionId,name:'Synthetic division'}})).status).toBe(201)
    expect(await (await send(eventUrl+'/committee/divisions')).json()).toMatchObject({canManage:true,entries:[{id:divisionId}]})
    const {name,description,venue,startsAt,endsAt,locationId}=event
    const editable={name,description,venue,startsAt,endsAt,locationId}
    expect((await send(eventUrl,{method:'PATCH',body:{...editable,status:'active',version:1}})).status).toBe(204)
    expect((await send(eventUrl,{method:'PATCH',body:{...editable,status:'completed',version:2}})).status).toBe(204)
    expect(await (await send(eventUrl+'/committee/history')).json()).toEqual({entries:[],next:null})
    expect(await (await send(eventUrl+'/report')).json()).toMatchObject({report:null,finance:null})
    cookie=outsideSession.headers.get('Set-Cookie')!.split(';')[0]!
    expect(await (await send(outsidePora+'/programs',{token:outsideToken})).json()).toMatchObject({entries:[{id:program.id,finalReports:0}]})
    expect(await (await send(outsidePora+'/events',{token:outsideToken})).json()).toMatchObject({entries:[{id:event.id,status:'planned'}]})
    cookie=ownerCookie
    const cash='/api/v1/finance/owner-invite/entries'
    const entry={id:crypto.randomUUID(),eventId:event.id,divisionId,direction:'expense',amountIdr:275000,
      occurredOn:'2026-12-19',memo:'Synthetic cash entry'}
    expect((await send(cash,{method:'POST',body:entry})).status).toBe(201)
    expect((await send(cash,{method:'POST',body:entry})).status).toBe(200)
    const cashApproval={version:1,action:'approve',note:''}
    expect((await send(cash+'/'+entry.id,{method:'PATCH',body:cashApproval})).status).toBe(409)
    const treasurerInvite=await send(delegation+'/invitations',{method:'POST',body:{email:'cash-reviewer@example.invalid',
      role:'treasurer',scopeId:null,membershipExpiresAt:expiresAt}})
    expect(treasurerInvite.status).toBe(201)
    const treasurer=await treasurerInvite.json() as {id:string;token:string}
    const reviewerAssertion=await assertion('cash-reviewer')
    expect((await send(ACCEPT_INVITATION_PATH,{token:reviewerAssertion,method:'POST',body:{token:treasurer.token}})).status).toBe(204)
    const reviewerSession=await send(SESSION_PATH,{token:reviewerAssertion,method:'POST'})
    expect(reviewerSession.status).toBe(204)
    cookie=reviewerSession.headers.get('Set-Cookie')!.split(';')[0]!
    const reviewerCash='/api/v1/finance/'+treasurer.id+'/entries'
    expect((await send(reviewerCash+'/'+entry.id,{token:reviewerAssertion,method:'PATCH',body:cashApproval})).status).toBe(204)
    expect(await (await send(reviewerCash+'?eventId='+event.id,{token:reviewerAssertion})).json())
      .toMatchObject({expense:'275000',entries:[{amountIdr:275000,status:'approved',occurredOn:entry.occurredOn}]})
    const exported=await send(reviewerCash+'/export',{token:reviewerAssertion,method:'POST',body:{eventId:event.id,start:entry.occurredOn,end:entry.occurredOn}})
    expect(exported.status).toBe(200)
    expect(await exported.text()).toContain('275000')
    cookie=outsideSession.headers.get('Set-Cookie')!.split(';')[0]!
    expect((await send('/api/v1/finance/outside-invite/entries/'+entry.id,{token:outsideToken,method:'PATCH',body:cashApproval})).status).toBe(404)
    cookie=ownerCookie
    const budgets='/api/v1/finance/owner-invite/budgets'
    const budget={id:crypto.randomUUID(),eventId:event.id,divisionId,label:'Synthetic equipment',quantity:2,unitPriceIdr:200000}
    const programBudget={id:crypto.randomUUID(),programId:program.id,label:'Synthetic program',quantity:1,unitPriceIdr:900000}
    expect((await send(budgets,{method:'POST',body:budget})).status).toBe(201)
    expect((await send(budgets,{method:'POST',body:budget})).status).toBe(200)
    expect((await send(budgets,{method:'POST',body:programBudget})).status).toBe(201)
    expect((await send(budgets+'/'+budget.id,{method:'PATCH',body:cashApproval})).status).toBe(409)
    const authorInvite=await send(delegation+'/invitations',{method:'POST',body:{email:'lpj-author@example.invalid',
      role:'assistant',scopeId:null,membershipExpiresAt:expiresAt}})
    expect(authorInvite.status).toBe(201)
    const author=await authorInvite.json() as {id:string;token:string}
    const authorAssertion=await assertion('lpj-author')
    expect((await send(ACCEPT_INVITATION_PATH,{token:authorAssertion,method:'POST',body:{token:author.token}})).status).toBe(204)
    const authorSession=await send(SESSION_PATH,{token:authorAssertion,method:'POST'})
    expect(authorSession.status).toBe(204)
    const authorCookie=authorSession.headers.get('Set-Cookie')!.split(';')[0]!
    const authorReport='/api/v1/pora/'+author.id+'/events/'+event.id+'/report'
    cookie=authorCookie
    expect((await send(authorReport,{token:authorAssertion,method:'PUT',body:{version:0,results:'Synthetic activity',
      evaluation:'Synthetic evaluation',followUp:''}})).status).toBe(204)
    const reportAttachmentId=crypto.randomUUID()
    expect((await send(authorReport+'/attachments?version=1',{token:authorAssertion,method:'POST',body:archiveForm(reportAttachmentId)})).status).toBe(201)
    expect((await send(authorReport+'/approve',{token:authorAssertion,method:'POST',body:{version:1}})).status).toBe(409)
    cookie=reviewerSession.headers.get('Set-Cookie')!.split(';')[0]!
    const reviewerBudgets='/api/v1/finance/'+treasurer.id+'/budgets'
    for (const line of [budget,programBudget]) {
      expect((await send(reviewerBudgets+'/'+line.id,{token:reviewerAssertion,method:'PATCH',body:cashApproval})).status).toBe(204)
    }
    expect(await (await send(reviewerBudgets+'?programId='+program.id,{token:reviewerAssertion})).json())
      .toMatchObject({approvedBudget:'900000',entries:[{id:programBudget.id,status:'approved'}]})
    const budgetExport=await send(reviewerBudgets+'/export',{token:reviewerAssertion,method:'POST',body:{eventId:event.id,divisionId}})
    expect(budgetExport.status).toBe(200)
    expect(await budgetExport.text()).toContain('400000')
    cookie=ownerCookie
    expect((await send(eventUrl+'/report/approve',{method:'POST',body:{version:1}})).status).toBe(204)
    const reportFiles=eventUrl+'/report/attachments'
    expect(await (await send(reportFiles+'?version=2')).json()).toMatchObject({entries:[{id:reportAttachmentId,version:1}],canUpload:false})
    expect((await send(reportFiles+'?version=1')).status).toBe(404)
    expect(await (await send(reportFiles+'/'+reportAttachmentId+'/download?version=2')).text()).toBe('Synthetic private archive')
    const financeSnapshot={approvedBudget:'400000',acceptedIncome:'0',acceptedExpense:'275000',reconciledExpense:'0'}
    expect(await (await send(eventUrl+'/report')).json()).toMatchObject({report:{status:'final',version:2},finance:financeSnapshot})
    cookie=authorCookie
    expect(await (await send(authorReport,{token:authorAssertion})).json()).toMatchObject({report:{status:'final'},finance:null})
    cookie=outsideSession.headers.get('Set-Cookie')!.split(';')[0]!
    expect((await send(outsidePora+'/events/'+event.id+'/report',{token:outsideToken})).status).toBe(404)
    expect(await (await send('/api/v1/finance/outside-invite/budgets?eventId='+event.id,{token:outsideToken})).json())
      .toMatchObject({approvedBudget:'0',entries:[]})
    cookie=reviewerSession.headers.get('Set-Cookie')!.split(';')[0]!
    expect((await send(reviewerCash+'/'+entry.id,{token:reviewerAssertion,method:'PATCH',
      body:{version:2,action:'reconcile',note:'Synthetic bank match'}})).status).toBe(204)
    cookie=ownerCookie
    expect(await (await send(eventUrl+'/report')).json()).toMatchObject({finance:financeSnapshot})
    const reportPdf=await send(eventUrl+'/report/pdf',{method:'POST',body:{version:2}})
    expect(reportPdf.status).toBe(200)
    expect(new TextDecoder().decode((await reportPdf.arrayBuffer()).slice(0,4))).toBe('%PDF')
    const claims='/api/v1/finance/'+author.id+'/reimbursements'
    const claim={id:crypto.randomUUID(),eventId:event.id,amountIdr:125000,occurredOn:'2026-01-05',memo:'Synthetic reimbursement'}
    const proof='/api/v1/finance/'+author.id+'/entries/'+claim.id+'/proof'
    cookie=authorCookie
    expect(await (await send(claims+'/events',{token:authorAssertion})).json()).toMatchObject({entries:[{id:event.id}]})
    expect((await send(claims,{token:authorAssertion,method:'POST',body:claim})).status).toBe(201)
    expect((await send(claims,{token:authorAssertion,method:'POST',body:claim})).status).toBe(200)
    expect((await send(claims,{token:authorAssertion,method:'POST',body:{...claim,amountIdr:1}})).status).toBe(409)
    expect((await send('/api/v1/finance/'+author.id+'/entries',{token:authorAssertion})).status).toBe(404)
    const proofForm=new FormData()
    const proofBytes='%PDF-1.4 synthetic receipt'
    proofForm.set('file',new File([proofBytes],'receipt.pdf',{type:'application/pdf'}))
    const rollbackProofWorker=createPostgresStaging(verifier,()=>({query:db.query.bind(db),close:async()=>{},
      transaction:operation=>db.transaction(async tx=>operation({query:async <Row>(sql:string,params?:Parameters<QueryClient['query']>[1])=>{
        const result=await tx.query<Row>(sql,params)
        if (sql.includes('INSERT INTO ayn_office.finance_proofs')) throw new Error('Synthetic proof rollback')
        return result
      }})),
    }),google.provider,storage)
    const failedProof=await rollbackProofWorker.fetch(new Request(origin+proof,{method:'POST',body:proofForm,headers:{
      Origin:origin,'Cf-Access-Jwt-Assertion':authorAssertion,Cookie:authorCookie,
    }}),{...env,...storageBindings})
    expect(failedProof.status).toBe(503)
    expect(objects.size-archiveKeys().length).toBe(1)
    expect(await (await send(proof,{token:authorAssertion})).json()).toMatchObject({file:null,canUpload:true})
    expect((await send(proof,{token:authorAssertion,method:'POST',body:proofForm})).status).toBe(201)
    expect((await send(proof,{token:authorAssertion,method:'POST',body:proofForm})).status).toBe(204)
    expect(objects.size-archiveKeys().length).toBe(2)
    cookie=outsideSession.headers.get('Set-Cookie')!.split(';')[0]!
    const proofReadsBefore=storage.mock.calls.length
    expect((await send(proof.replace(author.id,'outside-invite')+'/download',{token:outsideToken})).status).toBe(404)
    expect(storage).toHaveBeenCalledTimes(proofReadsBefore)
    cookie=reviewerSession.headers.get('Set-Cookie')!.split(';')[0]!
    expect(await (await send(proof.replace(author.id,treasurer.id)+'/download',{token:reviewerAssertion})).text()).toBe(proofBytes)
    const reviewClaim=reviewerCash+'/'+claim.id
    const reviewerQuery={token:reviewerAssertion}
    expect((await send(reviewClaim,{...reviewerQuery,method:'PATCH',body:cashApproval})).status).toBe(204)
    expect(await (await send(reviewerCash+'?eventId='+event.id,reviewerQuery)).json()).toMatchObject({expense:'275000'})
    expect((await send(reviewClaim,{...reviewerQuery,method:'PATCH',body:{action:'reconcile',version:2,
      note:'Synthetic payment',paidOn:'2026-01-06'}})).status).toBe(204)
    expect(await (await send(reviewerCash+'?eventId='+event.id,reviewerQuery)).json()).toMatchObject({expense:'400000'})
    cookie=authorCookie
    expect(await (await send(claims,{token:authorAssertion})).json()).toMatchObject({entries:[{id:claim.id,
      status:'reconciled',paidOn:'2026-01-06',eventName:event.name}]})
    cookie=ownerCookie
    expect(await (await send(eventUrl+'/report')).json()).toMatchObject({finance:financeSnapshot})
    const key=[...objects.keys()].find(value=>!value.includes('/'))!
    objects.set(key,new TextEncoder().encode('corrupt attachment!!').buffer as ArrayBuffer)
    expect((await send(download)).status).toBe(503)
    expect((await send('/api/v1/pora/future')).status).toBe(503)
    expect((await send(SESSION_PATH,{method:'DELETE'})).status).toBe(204)
    expect((await send(agenda+'/'+data.id)).status).toBe(404)
    expect(close).toHaveBeenCalledTimes(connect.mock.calls.length)
    await db.exec('RESET ROLE')
    expect((await db.query('SELECT action FROM ayn_office.agenda_audit ORDER BY version')).rows).toEqual([{action:'created'},{action:'created'},{action:'updated'}])
    expect((await db.query('SELECT action FROM ayn_office.team_task_attachment_audit ORDER BY id')).rows)
      .toEqual([{action:'uploaded'},{action:'downloaded'}])
    expect((await db.query('SELECT state FROM ayn_office.team_checklist_audit ORDER BY version')).rows)
      .toEqual([{state:'open'},{state:'done'}])
    expect((await db.query('SELECT assignment_generation FROM ayn_office.team_task_transfers')).rows)
      .toEqual([{assignment_generation:2}])
    expect((await db.query('SELECT kind FROM ayn_office.archive_attachment_reads ORDER BY kind')).rows)
      .toEqual([{kind:'document'},{kind:'report'}])
    expect((await db.query('SELECT id FROM ayn_office.archive_attachments WHERE id=$1',[failedArchiveId])).rows).toEqual([])
    expect((await db.query('SELECT draft_id FROM ayn_office.cms_snapshot_exports')).rows).toEqual([{draft_id:article.id}])
    expect((await db.query('SELECT document_id FROM ayn_office.secretariat_document_exports')).rows).toEqual([{document_id:document.id}])
    expect((await db.query('SELECT status FROM ayn_office.secretariat_letter_audit ORDER BY version')).rows)
      .toEqual([{status:'registered'},{status:'assigned'},{status:'archived'}])
    expect((await db.query('SELECT status FROM ayn_office.approval_audit ORDER BY version')).rows)
      .toEqual([{status:'pending'},{status:'approved'}])
    expect((await db.query('SELECT row_count FROM ayn_office.finance_export_audit')).rows).toEqual([{row_count:1}])
    expect((await db.query('SELECT row_count FROM ayn_office.finance_budget_exports')).rows).toEqual([{row_count:1}])
    expect((await db.query('SELECT includes_finance FROM ayn_office.pora_report_exports')).rows).toEqual([{includes_finance:true}])
    expect((await db.query('SELECT entry_id FROM ayn_office.finance_proof_reads')).rows).toEqual([{entry_id:claim.id}])
  },25_000)
})

it('requires Access before serving same-origin staging assets without connecting to PostgreSQL',async()=>{
  const verify=vi.fn(async (assertion:string|undefined)=>assertion==='fixture-access'
    ?{subject:'fixture',email:'fixture@example.invalid',expiresAt:Date.now()/1000+60}:undefined)
  const connect=vi.fn(()=>{throw new Error('asset must not connect to PostgreSQL')})
  const assets=vi.fn(async()=>new Response('synthetic office asset',{headers:{'Content-Type':'text/html','Cache-Control':'public, max-age=600'}}))
  const worker=createPostgresStaging(verify,connect)
  const bindings={...env,ASSETS:{fetch:assets}}
  const requests=(path:string,token?:string,method='GET')=>worker.fetch(new Request(origin+path,
    {method,headers:token?{'Cf-Access-Jwt-Assertion':token}:{}}),bindings)
  expect((await requests('/')).status).toBe(401)
  expect(assets).not.toHaveBeenCalled()
  const page=await requests('/','fixture-access')
  expect(await page.text()).toBe('synthetic office asset')
  expect(page.headers.get('Cache-Control')).toBe('no-store')
  expect(page.headers.get('X-Robots-Tag')).toBe('noindex, nofollow')
  expect((await requests('/','fixture-access','POST')).status).toBe(405)
  expect(assets).toHaveBeenCalledOnce()
  expect(connect).not.toHaveBeenCalled()
  expect((await requests('/api/v1/health')).status).toBe(401)
  expect(assets).toHaveBeenCalledOnce()
})
