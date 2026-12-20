import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { SESSION_PATH, budgetPage, financeEvents, financePage, financePath, financeProofView } from '../../packages/contracts/src/index'
import { startAccessHarness } from '../support/access'

// One synthetic workflow; isolate deadlines without repeating the seeded databases.
describe('Buku kas: alur Keuangan dengan D1 simulator',()=>{
  let harness:Awaited<ReturnType<typeof startAccessHarness>>
  let db:Awaited<ReturnType<typeof startAccessHarness>>['database']
  const origin = 'https://ayn-office.example.invalid'
  type Actor = { jwt: string; cookie?: string }
  async function request(path: string, actor?: Actor, method = 'GET', body?: object, requestOrigin = origin) {
    const headers = new Headers({ Origin: requestOrigin })
    if (actor) headers.set('Cf-Access-Jwt-Assertion',actor.jwt)
    if (actor?.cookie) headers.set('Cookie',actor.cookie)
    if (body && !(body instanceof FormData)) headers.set('Content-Type','application/json')
    return harness.app.request(origin + path,{headers,method,body:body instanceof FormData ? body : body ? JSON.stringify(body) : undefined},harness.bindings)
  }
  async function login(subject: string) {
    const jwt = await harness.assertion(subject)
    const response = await request(SESSION_PATH,{jwt},'POST')
    expect(response.status).toBe(204)
    return {jwt,cookie:response.headers.get('set-cookie')!.split(';')[0]!}
  }
  let owner:Actor, cashier:Actor, pa:Actor, outsider:Actor
  const event=crypto.randomUUID()
  const outsideEvent = crypto.randomUUID()
  const program = crypto.randomUUID()
  const outsideProgram = crypto.randomUUID()
  const division = 'finance-team'
  const otherDivision = 'finance-team-luar'
  const entries = (id: string) => financePath(id) + '/entries'
  const payload = {id:crypto.randomUUID(),eventId:event,divisionId:division,direction:'expense',amountIdr:350000,occurredOn:'2027-01-02',memo:'Sewa sintetis'}
  const make = (body:object, actor = owner, path = entries('root')) => request(path,actor,'POST',body)
  const decide = (path: string, actor: Actor, action: string, version: number, note = '') =>
    request(path + '/' + payload.id,actor,'PATCH',{action,version,note})
  const proof = (id:string) => entries(id)+'/'+payload.id+'/proof'
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a/1EAAAAASUVORK5CYII=','base64')
  const proofForm = (content:Uint8Array<ArrayBuffer> = new Uint8Array(png)) => {
    const form = new FormData()
    form.set('file',new File([content],'bukti-sintetis.png',{type:'image/png'}))
    return form
  }
  const read = async (id: string, actor: Actor, eventId?: string) =>
    financePage.parse(await (await request(entries(id)+(eventId?'?eventId='+eventId:''),actor)).json())
  const budgets = (id:string) => financePath(id) + '/budgets'
  const budgetRead = async (query:string)=>
    budgetPage.parse(await (await request(budgets('root')+query,owner)).json())
  const approval = {action:'approve',version:1,note:''}
  const exportUrl = (id:string) => entries(id) + '/export'
  const period = {eventId:event,start:'2027-01-01',end:'2027-01-31'}

  beforeAll(async()=>{
    harness=await startAccessHarness()
    db=harness.database
    await db.batch([
      db.prepare("INSERT INTO workspaces VALUES ('ledger','Ledger sintetis'),('outside','Workspace lain')"),
      db.prepare(`INSERT INTO identities VALUES ('root','root@example.invalid',unixepoch()),('cash','cash@example.invalid',unixepoch()),
        ('pa','pa@example.invalid',unixepoch()),('other','other@example.invalid',unixepoch()),('co-owner','co-owner@example.invalid',unixepoch())`),
      db.prepare(`INSERT INTO mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at) VALUES
        ('root','root','ledger','owner',NULL,unixepoch(),unixepoch()+7200),('cash','cash','ledger','treasurer','root',unixepoch(),unixepoch()+3600),
        ('own-treasurer','root','ledger','treasurer','root',unixepoch(),unixepoch()+3600),
        ('pa','pa','ledger','assistant','root',unixepoch(),unixepoch()+3600),
        ('other','other','outside','owner',NULL,unixepoch(),unixepoch()+7200),
        ('co-owner','co-owner','ledger','owner',NULL,unixepoch(),unixepoch()+7200)`),
      db.prepare(`INSERT INTO pora_programs(workspace_id,id,name,description,created_by_mandate_id,updated_by_mandate_id,created_at,updated_at) VALUES
        ('ledger',?,'Program','','root','root',unixepoch(),unixepoch()),('outside',?,'Program luar','','other','other',unixepoch(),unixepoch())`).bind(program,outsideProgram),
      db.prepare(`INSERT INTO pora_events(workspace_id,id,program_id,name,description,venue,starts_at_ms,ends_at_ms,
        created_by_mandate_id,updated_by_mandate_id,created_at,updated_at) VALUES
        ('ledger',?,?,'Kegiatan sintetis','','',1,2,'root','root',unixepoch(),unixepoch()),
        ('outside',?,?,'Kegiatan luar','','',1,2,'other','other',unixepoch(),unixepoch())`).bind(event,program,outsideEvent,outsideProgram),
      db.prepare("INSERT INTO access_divisions(workspace_id,event_id,id,name) VALUES ('ledger',?,?,'Tim acara'),('outside',?,?,'Tim luar')")
        .bind(event,division,outsideEvent,otherDivision),
    ])
    const [chief,treasurer,assistant,external]=await Promise.all([login('root'),login('cash'),login('pa'),login('other')])
    owner=chief;cashier=treasurer;pa=assistant;outsider=external
  },20_000)
  afterAll(async()=>{await harness?.runtime.dispose()},15_000)

  it('mengunci bukti, duplikasi, persetujuan lintas identitas dan rekonsiliasi rekening event',async()=>{
    expect((await request(entries('root'))).status).toBe(401)
    expect((await request(entries('pa'),pa)).status).toBe(404)
    expect((await request(entries('cash'),owner)).status).toBe(404)
    expect((await make({...payload,eventId:outsideEvent})).status).toBe(404)
    expect((await make({...payload,amountIdr:12.5})).status).toBe(400)
    expect((await make({...payload,divisionId:otherDivision})).status).toBe(409)
    expect((await make({...payload,direction:'income'})).status).toBe(400)
    expect((await request(entries('root'),owner,'POST',payload,'https://wrong.example.invalid')).status).toBe(403)
    expect(financeEvents.parse(await (await request(financePath('cash')+'/events',cashier)).json()).entries).toEqual([{id:event,name:'Kegiatan sintetis'}])
    const submissions = await Promise.all([make(payload),make(payload)])
    expect(submissions.map(({status})=>status).sort()).toEqual([200,201])
    expect(financeProofView.parse(await (await request(proof('root'),owner)).json())).toEqual({
      file:null,canUpload:true,canDownload:false,
    })
    expect((await request(proof('cash'),cashier,'POST',proofForm())).status).toBe(409)
    expect((await request(proof('other'),outsider,'POST',proofForm())).status).toBe(404)
    expect((await request(proof('root'),owner,'POST',proofForm(),'https://wrong.example.invalid')).status).toBe(403)
    expect((await request(proof('root'),owner,'POST',proofForm(new TextEncoder().encode('file palsu')))).status).toBe(400)
    const uploads = await Promise.all([request(proof('root'),owner,'POST',proofForm()),request(proof('root'),owner,'POST',proofForm())])
    expect(uploads.map(({status})=>status).sort()).toEqual([201,204])
    const altered = new Uint8Array(png)
    altered[altered.length-1] = 1
    expect((await request(proof('root'),owner,'POST',proofForm(altered))).status).toBe(409)
    expect((await request(proof('other')+'/download',outsider)).status).toBe(404)
    expect((await request(proof('pa'),pa)).status).toBe(404)
    const metadata = await (await request(proof('cash'),cashier)).json()
    expect(metadata).toEqual({file:{name:'bukti-sintetis.png',contentType:'image/png',size:png.length},canUpload:false,canDownload:true})
    const proofFile = await request(proof('cash')+'/download',cashier)
    expect(proofFile.status).toBe(200)
    expect(proofFile.headers.get('content-type')).toBe('application/octet-stream')
    expect(proofFile.headers.get('cache-control')).toBe('no-store')
    expect(Buffer.from(await proofFile.arrayBuffer())).toEqual(png)
    const production = await harness.app.request(origin+proof('cash')+'/download',{
      headers:{'Cf-Access-Jwt-Assertion':cashier.jwt,Cookie:cashier.cookie!},
    },{...harness.bindings,APP_MODE:'production'})
    expect(production.status).toBe(503)

    const key = await db.prepare('SELECT storage_key FROM finance_proofs WHERE entry_id=?').bind(payload.id).first<string>('storage_key')
    expect(key).toBeTruthy()
    await harness.bindings.TASK_ATTACHMENTS.put(key!,altered)
    expect((await request(proof('cash')+'/download',cashier)).status).toBe(503)
    await harness.bindings.TASK_ATTACHMENTS.put(key!,new Uint8Array(png))
    expect(await db.prepare('SELECT count(*) AS n FROM finance_proof_reads WHERE entry_id=?').bind(payload.id).first('n')).toBe(1)
    expect((await make({...payload,memo:'Payload berbeda'})).status).toBe(409)
    expect((await decide(entries('root'),owner,'approve',1)).status).toBe(409)
    expect((await decide(entries('own-treasurer'),owner,'approve',1)).status).toBe(409)
    expect((await decide(entries('other'),outsider,'approve',1)).status).toBe(404)
    expect((await read('cash',cashier)).entries).toEqual([])
    expect((await read('cash',cashier,event)).expense).toBe('0')
    expect((await decide(entries('cash'),cashier,'reject',1)).status).toBe(400)
    const approvals = await Promise.all([decide(entries('cash'),cashier,'approve',1),decide(entries('cash'),cashier,'approve',1)])
    expect(approvals.map(({status})=>status).sort()).toEqual([204,409])
    expect((await read('cash',cashier,event)).expense).toBe('350000')
    expect((await decide(entries('cash'),cashier,'reconcile',2,'Bukti sintetis-001')).status).toBe(204)
    expect((await read('root',owner,event)).entries[0]).toMatchObject({status:'reconciled',version:3,note:'Bukti sintetis-001',allowedActions:[]})
    expect((await db.prepare('SELECT status FROM finance_entry_audit WHERE entry_id=? ORDER BY version').bind(payload.id).all()).results)
      .toEqual([{status:'pending'},{status:'approved'},{status:'reconciled'}])
  },20_000)

  it('membatasi RAB, ekspor dan audit menurut program, event, divisi dan cakupan volume',async()=>{
    const plan = {id:crypto.randomUUID(),eventId:event,label:'Anggaran sintetis',quantity:2,unitPriceIdr:250000}
    expect((await request(budgets('root'),owner,'POST',{...plan,unitPriceIdr:1_000_000_000_000})).status).toBe(400)
    expect((await request(budgets('root'),owner,'POST',{...plan,eventId:outsideEvent})).status).toBe(404)
    expect((await request(budgets('root'),owner,'POST',plan)).status).toBe(201)
    expect((await request(budgets('root'),owner,'POST',plan)).status).toBe(200)
    expect((await request(budgets('own-treasurer')+'/'+plan.id,owner,'PATCH',approval)).status).toBe(409)
    expect((await request(budgets('other')+'/'+plan.id,outsider,'PATCH',approval)).status).toBe(404)
    expect((await request(budgets('cash')+'/'+plan.id,cashier,'PATCH',approval)).status).toBe(204)
    const totals = budgetPage.parse(await (await request(budgets('root')+'?eventId='+event,owner)).json())
    expect(totals).toMatchObject({approvedBudget:'500000',actualExpense:'350000',entries:[{totalIdr:500000,status:'approved'}]})
    expect(budgetPage.parse(await (await request(budgets('root'),owner)).json()).approvedBudget).toBe('0')
    expect(await db.prepare('SELECT count(*) AS n FROM finance_budget_audit WHERE line_id=?').bind(plan.id).first('n')).toBe(2)
    const programLine = {...plan,id:crypto.randomUUID(),eventId:null,programId:program,label:'RAB program',quantity:1,unitPriceIdr:900000}
    const divisionLine = {...plan,id:crypto.randomUUID(),divisionId:division,label:'=RAB divisi',quantity:1,unitPriceIdr:400000}
    expect((await request(budgets('root'),owner,'POST',{...programLine,eventId:event})).status).toBe(400)
    expect((await request(budgets('root'),owner,'POST',{...programLine,programId:outsideProgram})).status).toBe(404)
    expect((await request(budgets('root'),owner,'POST',{...divisionLine,divisionId:otherDivision})).status).toBe(404)
    for (const line of [programLine,divisionLine]) {
      expect((await request(budgets('root'),owner,'POST',line)).status).toBe(201)
      expect((await request(budgets('cash')+'/'+line.id,cashier,'PATCH',approval)).status).toBe(204)
    }
    expect(await budgetRead('?programId='+program)).toMatchObject({approvedBudget:'900000',actualExpense:'350000',entries:[{id:programLine.id}]})
    expect(await budgetRead('?eventId='+event+'&divisionId='+division)).toMatchObject({
      approvedBudget:'400000',actualExpense:'350000',entries:[{id:divisionLine.id}],
    })
    expect(await budgetRead('?eventId='+event)).toMatchObject({approvedBudget:'900000',actualExpense:'350000'})
    expect((await request(budgets('root')+'?eventId='+event+'&divisionId='+otherDivision,owner)).status).toBe(404)
    expect(await (await request(financePath('cash')+'/budget-scopes?eventId='+event,cashier)).json()).toMatchObject({entries:[{id:division}]})
    const scope = {eventId:event,divisionId:division}
    expect((await request(budgets('other')+'/export',outsider,'POST',scope)).status).toBe(404)
    const divisionCsv = await request(budgets('cash')+'/export',cashier,'POST',scope)
    expect(divisionCsv.status).toBe(200)
    const divisionText = await divisionCsv.text()
    expect(divisionText).toContain(`"'${divisionLine.label}",1,400000,400000,approved`)
    expect(divisionText).not.toContain(plan.id)
    expect((await db.prepare('SELECT division_id,row_count FROM finance_budget_exports').all()).results)
      .toEqual([{division_id:division,row_count:1}])
    expect((await request(exportUrl('root'),owner,'POST',period,'https://wrong.example.invalid')).status).toBe(403)
    expect((await request(exportUrl('pa'),pa,'POST',period)).status).toBe(404)
    expect((await request(exportUrl('other'),outsider,'POST',period)).status).toBe(404)
    expect((await request(exportUrl('cash'),cashier,'POST',{...period,start:'2027-02-01'})).status).toBe(400)
    expect((await make({...payload,id:crypto.randomUUID(),memo:'Draf belum disetujui'})).status).toBe(201)
    await db.prepare('UPDATE finance_entries SET memo=? WHERE id=?').bind('=Contoh "teks", sintetis',payload.id).run()
    const file = await request(exportUrl('cash'),cashier,'POST',period)
    expect(file.status).toBe(200)
    expect(file.headers.get('Content-Type')).toContain('text/csv')
    expect(file.headers.get('Cache-Control')).toContain('no-store')
    expect(file.headers.get('Content-Disposition')).toContain('attachment')
    const contents = await file.text()
    expect(contents).toContain(`,expense,350000,"'=Contoh ""teks"", sintetis",reconciled,"Bukti sintetis-001"`)
    expect(contents).not.toContain('Draf belum disetujui')
    const empty = await request(exportUrl('root'),owner,'POST',{...period,eventId:null})
    expect((await empty.text()).trim().split('\r\n')).toHaveLength(1)
    await db.prepare(`WITH RECURSIVE series(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM series WHERE n<1001)
      INSERT INTO finance_entries(workspace_id,id,event_id,direction,amount_idr,occurred_on,memo,submitted_by,updated_by,updated_at,status)
      SELECT 'ledger','volume-'||n,?,'income',1,'2027-01-01','Data sintetis','root','root',unixepoch(),'approved' FROM series`)
      .bind(event).run()
    expect((await request(exportUrl('cash'),cashier,'POST',period)).status).toBe(422)
    expect((await db.prepare('SELECT actor_mandate_id,row_count FROM finance_export_audit ORDER BY row_count').all()).results)
      .toEqual([{actor_mandate_id:'root',row_count:0},{actor_mandate_id:'cash',row_count:1}])
  },20_000)

  it('memisahkan penggantian biaya dan buku pribadi serta menegakkan pencabutan akses',async()=>{
    const claims = (id:string)=>financePath(id)+'/reimbursements'
    const claim = {id:crypto.randomUUID(),eventId:null,amountIdr:125000,occurredOn:'2025-03-04',memo:'Perjalanan PA sintetis'}
    expect((await request(claims('pa'),pa,'POST',{...claim,eventId:outsideEvent})).status).toBe(404)
    expect((await request(claims('pa'),pa,'POST',claim,'https://wrong.example.invalid')).status).toBe(403)
    expect((await request(claims('pa'),pa,'POST',claim)).status).toBe(201)
    expect((await request(claims('pa'),pa,'POST',claim)).status).toBe(200)
    expect(await (await request(claims('pa'),pa)).json()).toMatchObject({entries:[{id:claim.id,status:'pending'}]})
    expect(await (await request(claims('root'),owner)).json()).toMatchObject({entries:[]})
    const claimEntry=(id:string)=>entries(id)+'/'+claim.id
    expect((await request(claimEntry('pa'),pa,'PATCH',{action:'approve',version:1,note:''})).status).toBe(404)
    expect((await request(claimEntry('other'),outsider,'PATCH',{action:'approve',version:1,note:''})).status).toBe(404)
    expect((await request(claimEntry('pa')+'/proof',pa,'POST',proofForm())).status).toBe(201)
    expect((await request(claimEntry('cash'),cashier,'PATCH',{action:'approve',version:1,note:''})).status).toBe(204)
    expect((await read('root',owner)).expense).toBe('0')
    const payment={action:'reconcile',version:2,note:'Pembayaran sintetis 001'}
    expect((await request(claimEntry('cash'),cashier,'PATCH',payment)).status).toBe(409)
    expect((await request(claimEntry('cash'),cashier,'PATCH',{...payment,paidOn:'2025-01-01'})).status).toBe(409)
    const payments=await Promise.all([request(claimEntry('cash'),cashier,'PATCH',{...payment,paidOn:'2025-03-06'}),
      request(claimEntry('cash'),cashier,'PATCH',{...payment,paidOn:'2025-03-06'})])
    expect(payments.map(({status})=>status).sort()).toEqual([204,409])
    const ledger = await read('root',owner)
    expect(ledger.expense).toBe('125000')
    expect(ledger.entries).toMatchObject([{id:claim.id,kind:'reimbursement',paidOn:'2025-03-06'}])
    expect(await (await request(claims('pa'),pa)).json()).toMatchObject({entries:[{id:claim.id,status:'reconciled',paidOn:'2025-03-06'}]})
    expect((await request(claimEntry('pa')+'/proof/download',pa)).status).toBe(200)
    const paidCsv = await request(exportUrl('root'),owner,'POST',{eventId:null,start:'2025-03-06',end:'2025-03-06'})
    expect(await paidCsv.text()).toContain('2025-03-06,expense,125000')
    const incurredCsv = await request(exportUrl('root'),owner,'POST',{eventId:null,start:'2025-03-04',end:'2025-03-04'})
    expect(await incurredCsv.text()).not.toContain(claim.id)
    const clerk = await login('co-owner')
    const privateEntry={id:crypto.randomUUID(),eventId:null,book:'personal',direction:'expense',amountIdr:73000,
      occurredOn:'2025-03-11',memo:'Catatan pribadi sintetis'}
    expect((await make(privateEntry,cashier,entries('cash'))).status).toBe(404)
    expect((await make({...privateEntry,eventId:event})).status).toBe(400)
    expect((await make(privateEntry)).status).toBe(201)
    expect((await make(privateEntry)).status).toBe(200)
    const bookPath=(id:string,kind:string)=>entries(id)+'?book='+kind
    expect((await request(bookPath('cash','personal'),cashier)).status).toBe(404)
    expect(await (await request(bookPath('co-owner','personal'),clerk)).json()).toMatchObject({entries:[],expense:'0'})
    expect(await (await request(bookPath('root','personal'),owner)).json()).toMatchObject({
      entries:[{id:privateEntry.id,book:'personal',status:'reconciled',allowedActions:[]}],expense:'73000',
    })
    const privateProof=(id:string)=>entries(id)+'/'+privateEntry.id+'/proof'
    expect((await request(privateProof('root'),owner,'POST',proofForm())).status).toBe(201)
    expect((await request(privateProof('co-owner')+'/download',clerk)).status).toBe(404)
    expect((await request(privateProof('cash')+'/download',cashier)).status).toBe(404)
    const query={eventId:null,book:'personal',start:'2025-03-11',end:'2025-03-11'}
    expect((await request(exportUrl('cash'),cashier,'POST',query)).status).toBe(404)
    expect(await (await request(exportUrl('co-owner'),clerk,'POST',query)).text()).not.toContain(privateEntry.id)
    expect(await (await request(exportUrl('root'),owner,'POST',query)).text()).toContain(privateEntry.id)

    for(const book of ['merchandise','aid']) {
      const entry={...privateEntry,id:crypto.randomUUID(),book,memo:'Dana sintetis '+book}
      expect((await make(entry)).status).toBe(201)
      expect((await request(entries('root')+'/'+entry.id,owner,'PATCH',approval)).status).toBe(409)
      expect((await request(entries('cash')+'/'+entry.id,cashier,'PATCH',approval)).status).toBe(204)
      expect(await (await request(bookPath('cash',book),cashier)).json()).toMatchObject({entries:[{id:entry.id,book}],expense:'73000'})
      expect(await (await request(exportUrl('root'),owner,'POST',{...query,book})).text()).toContain(entry.memo)
    }
    expect((await read('root',owner)).expense).toBe('125000')
    expect((await budgetRead('')).actualExpense).toBe('125000')
    expect(await (await request(exportUrl('root'),owner,'POST',{...query,book:'organization'})).text()).not.toContain(privateEntry.id)
    await db.prepare("UPDATE mandates SET revoked_at=unixepoch() WHERE id='cash'").run()
    expect((await request(proof('cash')+'/download',cashier)).status).toBe(404)
    expect((await request(entries('cash'),cashier)).status).toBe(404)
    expect((await request(exportUrl('cash'),cashier,'POST',period)).status).toBe(404)
  },20_000)
})
