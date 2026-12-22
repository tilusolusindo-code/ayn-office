import { expect,it } from 'vitest'
import { SESSION_PATH,cmsPage,cmsPath } from '../../packages/contracts/src/index'
import { publicWeb } from '../../apps/public-web/worker'
import { startAccessHarness } from '../support/access'

it('menjaga draf dan keputusan CMS privat, berversi, dan terpisah antar workspace',async()=>{
  const h=await startAccessHarness()
  const db=h.database
  const site='https://office.example.invalid'
  type Actor={jwt:string;cookie?:string}
  async function request(path:string,a?:Actor,method='GET',body?:object,origin=site, mode:'off'|'on'|'production'='off') {
    const headers=new Headers({Origin:origin,'Content-Type':'application/json'})
    if (a) headers.set('Cf-Access-Jwt-Assertion',a.jwt)
    if (a?.cookie) headers.set('Cookie',a.cookie)
    return h.app.request(site+path,{method,headers,body:body?JSON.stringify(body):undefined},{...h.bindings,APP_MODE:mode==='production'?'production':'development',ENABLE_DEMO:mode==='off'?'false':'true'})
  }
  async function login(subject:string) {
    const jwt=await h.assertion(subject)
    const response=await request(SESSION_PATH,{jwt},'POST')
    expect(response.status).toBe(204)
    return {jwt,cookie:response.headers.get('set-cookie')!.split(';')[0]}
  }
  try {
    await db.batch([
      db.prepare("INSERT INTO workspaces VALUES ('cms-a','CMS A'),('cms-b','CMS B')"),
      db.prepare(`INSERT INTO identities VALUES ('chief','chief@example.invalid',unixepoch()),
        ('pa','pa@example.invalid',unixepoch()),('peer','peer@example.invalid',unixepoch()),
        ('other','other@example.invalid',unixepoch()),('cash','cash@example.invalid',unixepoch())`),
      db.prepare(`INSERT INTO mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at) VALUES
        ('chief','chief','cms-a','owner',NULL,unixepoch(),unixepoch()+7200),
        ('pa','pa','cms-a','assistant','chief',unixepoch(),unixepoch()+3600),
        ('peer','peer','cms-a','assistant','chief',unixepoch(),unixepoch()+3600),
        ('cash','cash','cms-a','treasurer','chief',unixepoch(),unixepoch()+3600),
        ('other','other','cms-b','owner',NULL,unixepoch(),unixepoch()+7200)`),
    ])
    const [owner,pa,peer,cash,other]=await Promise.all(['chief','pa','peer','cash','other'].map(login))
    const path=cmsPath('pa'), chief=cmsPath('chief')
    const id=crypto.randomUUID()
    const input={id,slug:'berita-sintetis',title:'CMS sintetis',content:'Konten privat awal'}
    const change=(base:string)=>base+'/'+id
    const status=async(...args:Parameters<typeof request>)=>(await request(...args)).status
    expect(await status(path)).toBe(401)
    expect(await status(cmsPath('cash'),cash)).toBe(404)
    expect(await status(chief,pa)).toBe(404)
    expect(await status(chief,owner,'POST',input)).toBe(404)
    expect(await status(path,pa,'POST',input,'https://wrong.example.invalid')).toBe(403)
    expect(await status(path,pa,'POST',{...input,slug:'INVALID'})).toBe(400)
    expect(await status(path,pa,'POST',input)).toBe(201)
    expect(await status(path,pa,'POST',input)).toBe(200)
    expect(await status(path,pa,'POST',{...input,id:crypto.randomUUID()})).toBe(409)
    expect(await status(change(cmsPath('other')),other,'PATCH',{version:1,title:'Luar',content:'Luar'})).toBe(404)
    expect(cmsPage.parse(await (await request(cmsPath('other'),other)).json()).entries).toEqual([])
    expect(await status(change(cmsPath('peer')),peer,'PATCH',{version:1,title:'Peer',content:'Peer'})).toBe(409)
    expect(await status(change(path)+'/submit',pa,'POST',{version:1})).toBe(204)
    expect(await status(change(path)+'/decision',pa,'POST',{version:2,decision:'approve'})).toBe(409)
    expect(await status(change(chief)+'/decision',owner,'POST',{version:2,decision:'request_changes',reason:' '})).toBe(400)
    expect(await status(change(chief)+'/decision',owner,'POST',{version:2,decision:'request_changes',reason:'Tambahkan konteks'})).toBe(204)
    const response=await request(path,pa)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(cmsPage.parse(await response.json()).entries[0]).toMatchObject({status:'changes_requested',reason:'Tambahkan konteks',canEdit:true,canSubmit:false})
    expect(await status(change(path),pa,'PATCH',{version:1,title:'Basi',content:'Basi'})).toBe(409)
    expect(await status(change(path),pa,'PATCH',{version:3,title:'CMS sintetis',content:'Konten revisi'})).toBe(204)
    expect(await status(change(path)+'/submit',pa,'POST',{version:4})).toBe(204)
    const final={version:5,decision:'approve'}
    const decisions=await Promise.all([status(change(chief)+'/decision',owner,'POST',final),status(change(chief)+'/decision',owner,'POST',final)])
    expect(decisions.sort()).toEqual([204,409])
    expect(await status(change(path),pa,'PATCH',{version:6,title:'Ubah',content:'Ubah'})).toBe(409)
    expect(await status(change(chief)+'/publish',owner,'POST',{version:6})).toBe(404)
    expect(await status('/berita-sintetis')).toBe(404)
    const exportPath=change(chief)+'/export-demo'
    expect(await status(exportPath,owner,'POST',{version:6})).toBe(404)
    expect(await status(exportPath,owner,'POST',{version:6},site,'production')).toBe(404)
    expect(await status(exportPath,owner,'POST',{version:5},site,'on')).toBe(404)
    expect(await status(change(path)+'/export-demo',pa,'POST',{version:6},site,'on')).toBe(404)
    expect(await status(change(cmsPath('other'))+'/export-demo',other,'POST',{version:6},site,'on')).toBe(404)
    expect(await status(exportPath,owner,'POST',{version:6},'https://outside.example.invalid','on')).toBe(403)
    const exported=await request(exportPath,owner,'POST',{version:6},site,'on')
    expect(exported.status).toBe(200)
    expect(exported.headers.get('Content-Disposition')).toBe('attachment; filename="ayn-snapshot-berita-sintetis.json"')
    const snapshot=await exported.json()
    expect(snapshot).toEqual({schema:1,slug:'berita-sintetis',title:'CMS sintetis',content:'Konten revisi'})
    const url=new Request('http://127.0.0.1/artikel/berita-sintetis')
    expect(await (await publicWeb([snapshot])(url,{PUBLIC_WEB_MODE:'demo'})).text()).toContain('Konten revisi')
    expect((await publicWeb([])(url,{PUBLIC_WEB_MODE:'demo'})).status).toBe(404)
    expect((await db.prepare('SELECT workspace_id,draft_id,version,actor_mandate_id FROM cms_snapshot_exports').all()).results)
      .toEqual([{workspace_id:'cms-a',draft_id:id,version:6,actor_mandate_id:'chief'}])

    expect((await db.prepare('SELECT version,status,actor_mandate_id FROM cms_draft_revisions WHERE id=? ORDER BY version').bind(id).all()).results).toEqual(
      ['draft','in_review','changes_requested','draft','in_review','approved'].map((state,i)=>({version:i+1,status:state,actor_mandate_id:[2,5].includes(i)?'chief':'pa'})),
    )
    await db.prepare("UPDATE mandates SET expires_at=unixepoch()-1,starts_at=unixepoch()-10 WHERE id='pa'").run()
    expect(await status(path,pa)).toBe(404)
  } finally { await h.runtime.dispose() }
},20_000)
