import { expect,it } from 'vitest'
import { SESSION_PATH, letterAssignees, lettersPage, secretariatPath } from '../../packages/contracts/src/index'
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
    if(body) headers.set('Content-Type','application/json')
    return harness.app.request(origin+path,{headers,method,body:body?JSON.stringify(body):undefined},harness.bindings)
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
  } finally { await harness.runtime.dispose() }
},20000)
