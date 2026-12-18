import { expect,it } from 'vitest'
import { SESSION_PATH, documentDetail, documentHistory, documentList, letterAssignees, lettersPage, secretariatPath } from '../../packages/contracts/src/index'
import { startAccessHarness } from '../support/access'

it('mencatat, mendisposisikan dan mengarsipkan surat dalam workspace yang sama',async()=>{
  const harness = await startAccessHarness()
  const db = harness.database
  const origin = 'https://ayn-office.example.invalid'
  type Actor = {jwt:string;cookie?:string}
  async function request(path:string,actor?:Actor,method='GET',body?:object,requestOrigin=origin) {
    const headers = new Headers({Origin:requestOrigin})
    if(actor) headers.set('Cf-Access-Jwt-Assertion',actor.jwt)
    if(actor?.cookie) headers.set('Cookie',actor.cookie)
    if(body && !(body instanceof FormData)) headers.set('Content-Type','application/json')
    return harness.app.request(origin+path,{headers,method,body:body instanceof FormData?body:body?JSON.stringify(body):undefined},harness.bindings)
  }
  async function login(subject:string) {
    const jwt = await harness.assertion(subject)
    const opened = await request(SESSION_PATH,{jwt},'POST')
    expect(opened.status).toBe(204)
    return {jwt,cookie:opened.headers.get('set-cookie')!.split(';')[0]!}
  }
  try {
    await db.batch([
      db.prepare("INSERT INTO workspaces VALUES ('secretariat','Sekretariat sintetis'),('outside','Luar')"),
      db.prepare(`INSERT INTO identities VALUES ('chief','chief@example.invalid',unixepoch()),('assistant','assistant@example.invalid',unixepoch()),
        ('peer','peer@example.invalid',unixepoch()),('treasurer','treasurer@example.invalid',unixepoch()),
        ('other','other@example.invalid',unixepoch()),('other-pa','other-pa@example.invalid',unixepoch())`),
      db.prepare(`INSERT INTO mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at) VALUES
        ('chief','chief','secretariat','owner',NULL,unixepoch(),unixepoch()+7200),
        ('assistant','assistant','secretariat','assistant','chief',unixepoch(),unixepoch()+3600),
        ('peer','peer','secretariat','assistant','chief',unixepoch(),unixepoch()+3600),
        ('treasurer','treasurer','secretariat','treasurer','chief',unixepoch(),unixepoch()+3600),
        ('other','other','outside','owner',NULL,unixepoch(),unixepoch()+7200),
        ('other-pa','other-pa','outside','assistant','other',unixepoch(),unixepoch()+3600)`),
    ])
    const [chief,pa,peer,treasurer,outsider] = await Promise.all([login('chief'),login('assistant'),login('peer'),login('treasurer'),login('other')])
    const path = (mandate:string) => secretariatPath(mandate)+'/letters'
    const input = {id:crypto.randomUUID(),direction:'incoming',reference:'SYN-001',letterDate:'2027-01-02',
      counterparty:'Instansi sintetis',subject:'Undangan simulasi',summary:'Ringkasan sintetis'}
    expect((await request(path('chief'))).status).toBe(401)
    expect((await request(path('treasurer'),treasurer)).status).toBe(404)
    expect((await request(path('chief'),pa)).status).toBe(404)
    expect((await request(path('assistant'),pa,'POST',input,'https://wrong.example.invalid')).status).toBe(403)
    expect((await request(path('assistant'),pa,'POST',input)).status).toBe(201)
    expect((await request(path('assistant'),pa,'POST',input)).status).toBe(200)
    expect((await request(path('assistant'),pa,'POST',{...input,id:crypto.randomUUID()})).status).toBe(409)
    const candidates = await request(secretariatPath('chief')+'/assignees',chief)
    expect(letterAssignees.parse(await candidates.json()).entries.map(({id})=>id)).toEqual(['assistant','peer'])
    const assign = (pathBase:string,actor:Actor,assigneeId:string) =>
      request(pathBase+'/'+input.id+'/assign',actor,'POST',{version:1,assigneeId,instruction:'Tindak lanjuti'})
    expect((await assign(path('assistant'),pa,'peer')).status).toBe(409)
    expect((await assign(path('other'),outsider,'other-pa')).status).toBe(404)
    expect((await assign(path('chief'),chief,'other-pa')).status).toBe(409)
    const both = await Promise.all([assign(path('chief'),chief,'assistant'),assign(path('chief'),chief,'assistant')])
    expect(both.map(({status})=>status).sort()).toEqual([204,409])
    expect((await request(path('peer')+'/'+input.id+'/archive',peer,'POST',{version:2})).status).toBe(409)
    expect((await request(path('assistant')+'/'+input.id+'/archive',pa,'POST',{version:2})).status).toBe(204)
    const result = await request(path('chief'),chief)
    expect(result.headers.get('Cache-Control')).toBe('no-store')
    expect(lettersPage.parse(await result.json()).entries).toEqual([
      expect.objectContaining({status:'archived',version:3,assigneeEmail:'assistant@example.invalid',canArchive:false,canAssign:false}),
    ])
    expect(lettersPage.parse(await (await request(path('other'),outsider)).json()).entries).toEqual([])
    expect((await db.prepare('SELECT status FROM secretariat_letter_audit WHERE letter_id=? ORDER BY version').bind(input.id).all()).results)
      .toEqual([{status:'registered'},{status:'assigned'},{status:'archived'}])

    const docs = (mandate:string)=>secretariatPath(mandate)+'/documents'
    const privateTemplate = {id:crypto.randomUUID(),kind:'template',category:'minutes',confidentiality:'confidential',
      title:'Template rahasia sintetis',content:'Teks rahasia sintetis'}
    const template = {...privateTemplate,id:crypto.randomUUID(),title:'Template internal',content:'Isi asal — rapat koordinasi',confidentiality:'office'}
    expect((await request(docs('assistant'),pa,'POST',privateTemplate)).status).toBe(404)
    expect((await request(docs('chief'),chief,'POST',privateTemplate,'https://wrong.example.invalid')).status).toBe(403)
    expect((await request(docs('chief'),chief,'POST',privateTemplate)).status).toBe(201)
    expect((await request(docs('assistant'),pa,'POST',template)).status).toBe(201)
    const paList = await request(docs('assistant')+'?kind=template',pa)
    expect(paList.headers.get('Cache-Control')).toBe('no-store')
    expect(documentList.parse(await paList.json()).entries.map(({id})=>id)).toEqual([template.id])
    for (const suffix of ['', '?version=1', '/history']) {
      expect((await request(docs('assistant')+'/'+privateTemplate.id+suffix,pa)).status).toBe(404)
      expect((await request(docs('other')+'/'+template.id+suffix,outsider)).status).toBe(404)
    }
    const copied = {id:crypto.randomUUID(),kind:'document',category:'minutes',confidentiality:'office',source:{id:template.id,version:1}}
    expect((await request(docs('chief'),chief,'POST',{...copied,source:{id:privateTemplate.id,version:1}})).status).toBe(404)
    expect((await request(docs('other'),outsider,'POST',copied)).status).toBe(404)
    expect((await request(docs('assistant'),pa,'POST',copied)).status).toBe(201)
    expect((await request(docs('assistant'),pa,'POST',copied)).status).toBe(200)
    const fileId = crypto.randomUUID()
    const evidence = (id=fileId,content='Lampiran sintetis privat')=>{
      const form=new FormData()
      form.set('id',id)
      form.set('file',new File([content],'lampiran.txt',{type:'text/plain'}))
      return form
    }
    const attachment = (mandate:string,doc:string,version:number,suffix='')=>
      docs(mandate)+'/'+doc+'/attachments'+suffix+'?version='+version
    const privateDoc={...privateTemplate,id:crypto.randomUUID(),kind:'document'}
    expect((await request(docs('chief'),chief,'POST',privateDoc)).status).toBe(201)
    expect((await request(attachment('chief',privateDoc.id,1),chief,'POST',evidence())).status).toBe(201)
    expect((await request(attachment('assistant',privateDoc.id,1),pa)).status).toBe(404)
    expect((await request(attachment('assistant',privateDoc.id,1,'/'+fileId+'/download'),pa)).status).toBe(404)
    expect((await request(attachment('other',copied.id,1),outsider,'POST',evidence())).status).toBe(404)
    const uploads=await Promise.all([request(attachment('assistant',copied.id,1),pa,'POST',evidence()),
      request(attachment('assistant',copied.id,1),pa,'POST',evidence())])
    expect(uploads.map(({status})=>status).sort()).toEqual([201,204])
    expect((await request(attachment('assistant',copied.id,1),pa,'POST',evidence(fileId,'Isi berbeda'))).status).toBe(409)
    const edit = {version:1,title:'Template revisi',content:'Isi baru'}
    const revisions = await Promise.all([request(docs('assistant')+'/'+template.id,pa,'PATCH',edit),
      request(docs('assistant')+'/'+template.id,pa,'PATCH',edit)])
    expect(revisions.map(({status})=>status).sort()).toEqual([204,409])
    expect((await request(docs('assistant')+'/'+copied.id+'/finalize',pa,'POST',{version:1})).status).toBe(409)
    expect((await request(docs('chief')+'/'+copied.id+'/finalize',chief,'POST',{version:1})).status).toBe(204)
    expect((await request(docs('chief')+'/'+copied.id,chief,'PATCH',{...edit,version:2})).status).toBe(409)
    expect((await request(attachment('chief',copied.id,2),chief,'POST',evidence(crypto.randomUUID()))).status).toBe(409)
    expect(await (await request(attachment('chief',copied.id,2),chief)).json()).toMatchObject({
      entries:[{id:fileId,version:1}],canUpload:false,canDownload:true,
    })
    const downloaded=await request(attachment('chief',copied.id,2,'/'+fileId+'/download'),chief)
    expect(downloaded.status).toBe(200)
    expect(downloaded.headers.get('Cache-Control')).toBe('no-store')
    expect(await downloaded.text()).toBe('Lampiran sintetis privat')
    expect(await db.prepare("SELECT COUNT(*) AS n FROM archive_attachment_reads WHERE target_id=? AND actor_mandate_id='chief'").bind(copied.id).first('n')).toBe(1)
    const final = documentDetail.parse(await (await request(docs('chief')+'/'+copied.id,chief)).json())
    expect(final).toMatchObject({status:'final',content:'Isi asal — rapat koordinasi',source:copied.source,canEdit:false,canFinalize:false})
    const old = documentDetail.parse(await (await request(docs('assistant')+'/'+template.id+'?version=1',pa)).json())
    expect(old).toMatchObject({content:'Isi asal — rapat koordinasi',canEdit:false,canFinalize:false})
    const history = documentHistory.parse(await (await request(docs('chief')+'/'+copied.id+'/history',chief)).json())
    expect(history.entries.map(({version,status})=>({version,status}))).toEqual([{version:2,status:'final'},{version:1,status:'draft'}])
    expect((await db.prepare('SELECT actor_mandate_id FROM secretariat_document_versions WHERE id=? ORDER BY version').bind(copied.id).all()).results)
      .toEqual([{actor_mandate_id:'assistant'},{actor_mandate_id:'chief'}])
    const pdf = (mandate:string, id:string, actor:Actor, version:number) =>
      request(docs(mandate)+'/'+id+'/pdf',actor,'POST',{version})
    expect((await pdf('assistant',privateTemplate.id,pa,1)).status).toBe(404)
    expect((await pdf('other',copied.id,outsider,2)).status).toBe(404)
    expect((await pdf('chief',copied.id,chief,1)).status).toBe(409)
    const exported = await pdf('assistant',copied.id,pa,2)
    expect(exported.status).toBe(200)
    expect(exported.headers.get('Content-Type')).toBe('application/pdf')
    expect(exported.headers.get('Cache-Control')).toBe('no-store')
    expect(new TextDecoder().decode((await exported.arrayBuffer()).slice(0,8))).toBe('%PDF-1.7')
    expect((await db.prepare('SELECT version,actor_mandate_id FROM secretariat_document_exports WHERE document_id=?').bind(copied.id).all()).results)
      .toEqual([{version:2,actor_mandate_id:'assistant'}])
    await db.prepare("UPDATE mandates SET revoked_at=unixepoch() WHERE id='assistant'").run()
    expect((await request(docs('assistant')+'/'+copied.id,pa)).status).toBe(404)
    expect((await pdf('assistant',copied.id,pa,2)).status).toBe(404)
  } finally { await harness.runtime.dispose() }
},20000)
