import { expect,it } from 'vitest'
import { commerceDemoPath,demoDashboard,demoOrder,SESSION_PATH } from '../../packages/contracts/src/index'
import { startAccessHarness } from '../support/access'

it('menyimpan order sintetis, mencegah pemakaian saldo ganda dan menolak akses di luar demo',async()=>{
  const h=await startAccessHarness()
  const origin='https://office.example.invalid'
  type Actor={jwt:string;cookie?:string}
  async function request(path:string,a?:Actor,method='GET',body?:object,from=origin,mode:'demo'|'off'|'prod'='demo') {
    const headers=new Headers({Origin:from,'Content-Type':'application/json'})
    if (a) headers.set('Cf-Access-Jwt-Assertion',a.jwt)
    if (a?.cookie) headers.set('Cookie',a.cookie)
    return h.app.request(origin+path,{method,headers,body:body?JSON.stringify(body):undefined},{
      ...h.bindings,APP_MODE:mode==='prod'?'production':'development',ENABLE_DEMO:mode==='off'?'false':'true',
    })
  }
  const status=async(...args:Parameters<typeof request>)=>(await request(...args)).status
  async function login(subject:string) {
    const jwt=await h.assertion(subject)
    const result=await request(SESSION_PATH,{jwt},'POST')
    expect(result.status).toBe(204)
    return {jwt,cookie:result.headers.get('set-cookie')!.split(';')[0]}
  }
  try {
    const db=h.database
    await db.batch([
      db.prepare("INSERT INTO workspaces VALUES ('shop','Simulasi A'),('other','Simulasi B')"),
      db.prepare(`INSERT INTO identities VALUES ('owner','owner@example.invalid',unixepoch()),('pa','pa@example.invalid',unixepoch()),
        ('other','other@example.invalid',unixepoch()),('cash','cash@example.invalid',unixepoch())`),
      db.prepare(`INSERT INTO mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at) VALUES
        ('owner','owner','shop','owner',NULL,unixepoch(),unixepoch()+7200),
        ('pa','pa','shop','assistant','owner',unixepoch(),unixepoch()+3600),
        ('cash','cash','shop','treasurer','owner',unixepoch(),unixepoch()+3600),
        ('other','other','other','owner',NULL,unixepoch(),unixepoch()+7200)`),
    ])
    const [owner,pa,other,cash]=await Promise.all(['owner','pa','other','cash'].map(login))
    const ownerPath=commerceDemoPath('owner'), paPath=commerceDemoPath('pa'), otherPath=commerceDemoPath('other')
    const card={id:crypto.randomUUID(),credits:50}
    const gift=ownerPath+'/gifts'
    expect(await status(ownerPath,undefined,'GET')).toBe(401)
    expect(await status(ownerPath,owner,'GET',undefined,origin,'off')).toBe(404)
    expect(await status(gift,owner,'POST',card,origin,'prod')).toBe(404)
    expect(await status(commerceDemoPath('cash'),cash)).toBe(404)
    expect(await status(gift,owner,'POST',card,'https://outside.example.invalid')).toBe(403)
    expect(await status(paPath+'/gifts',pa,'POST',card)).toBe(404)
    expect(await status(gift,owner,'POST',{...card,credits:5000})).toBe(400)
    expect(await status(gift,owner,'POST',card)).toBe(201)
    expect(await status(gift,owner,'POST',card)).toBe(200)
    expect(await status(gift,owner,'POST',{...card,credits:25})).toBe(409)
    const checkout=paPath+'/orders'
    const first={id:crypto.randomUUID(),giftId:card.id,items:[{sku:'workshop',quantity:1}]}
    const second={...first,id:crypto.randomUUID()}
    expect(await status(otherPath+'/orders',other,'POST',first)).toBe(409)
    expect(await status(checkout,pa,'POST',{...first,total:1})).toBe(400)
    expect(await status(checkout,pa,'POST',{...first,items:[first.items[0],first.items[0]]})).toBe(400)
    const both=await Promise.all([request(checkout,pa,'POST',first),request(checkout,pa,'POST',second)])
    expect(both.map(result=>result.status).sort()).toEqual([201,409])
    const accepted=demoOrder.parse(await both.find(r=>r.status===201)!.json())
    expect(accepted).toMatchObject({giftId:card.id,total:40,items:[{sku:'workshop',quantity:1,unitCredits:40}]})
    const retry=accepted.id===first.id?first:second
    expect(await status(checkout,pa,'POST',retry)).toBe(200)
    expect(await status(checkout,pa,'POST',{...retry,giftId:null})).toBe(409)
    const cart={id:crypto.randomUUID(),giftId:null,items:[{sku:'booklet',quantity:2},{sku:'badge',quantity:1}]}
    const noGift=await request(checkout,pa,'POST',cart)
    expect(noGift.status).toBe(201)
    expect(demoOrder.parse(await noGift.json()).total).toBe(65)
    expect(await status(checkout,pa,'POST',{...cart,items:[...cart.items].reverse()})).toBe(200)
    const summary=demoDashboard.parse(await (await request(paPath,pa)).json())
    expect(summary.canIssue).toBe(false)
    expect(summary.cards).toEqual([{id:card.id,initial:50,balance:10}])
    expect(summary.orders).toHaveLength(2)
    expect(demoDashboard.parse(await (await request(otherPath,other)).json()).cards).toEqual([])
    await db.prepare("UPDATE mandates SET expires_at=unixepoch()-1,starts_at=unixepoch()-10 WHERE id='pa'").run()
    expect(await status(checkout,pa,'POST',cart)).toBe(404)
  } finally {await h.runtime.dispose()}
},20_000)
