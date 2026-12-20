import { Buffer } from "node:buffer"
import { expect,it } from 'vitest'
import { pushDemoPath,pushDemoStatus,SESSION_PATH } from '../../packages/contracts/src/index'
import { startAccessHarness } from '../support/access'
import { POSTGRES_STAGING_ORIGIN } from '../../apps/api/src/postgres-staging-origin'
import { runScheduledPushSimulation } from '../../apps/api/src/push/service'

it('memeriksa izin, preferensi, scope aktif dan deduplikasi antrean per perangkat',async()=>{
  const h=await startAccessHarness()
  const db=h.database
  const origin='https://office.example.invalid'
  const env={...h.bindings,ENABLE_DEMO:'true',ENABLE_PUSH_SIMULATION:'true'}
  const outsider=crypto.randomUUID(),one=crypto.randomUUID(),two=crypto.randomUUID()
  type Actor={jwt:string;cookie?:string}
  function request(path:string,actor?:Actor,method='GET',body?:object,settings=env,from=origin) {
    const headers=new Headers({origin:from,'content-type':'application/json'})
    if (actor) headers.set('Cf-Access-Jwt-Assertion',actor.jwt)
    if (actor?.cookie) headers.set('Cookie',actor.cookie)
    return h.app.request(origin+path,{method,headers,body:body?JSON.stringify(body):undefined},settings)
  }
  async function login(subject:string) {
    const jwt=await h.assertion(subject)
    const response=await request(SESSION_PATH,{jwt},'POST')
    expect(response.status).toBe(204)
    return {jwt,cookie:response.headers.get('set-cookie')!.split(';')[0]}
  }
  const demo=pushDemoPath+'/device'
  const pref=pushDemoPath+'/preferences'
  const preferences={access:true,tasks:false,approvals:false,quietStart:null,quietEnd:null,offsetMinutes:0}
  const writes:{device:string;keys:string[];tag:string}[]=[]
  const transport=async(device:string,payload:{id:string})=>{
    writes.push({device,keys:Object.keys(payload),tag:payload.id})
    return 202
  }
  async function emit() {
    await db.prepare(`INSERT INTO access_audit(action,target_id,occurred_at) VALUES ('mandate.renewed','pa',unixepoch())`).run()
  }
  try {
    await db.batch([
      db.prepare("INSERT INTO workspaces VALUES ('office','Kantor sintetis A'),('outside','Kantor sintetis B')"),
      db.prepare("INSERT INTO identities VALUES ('chief','chief@example.invalid',unixepoch()),('pa','pa@example.invalid',unixepoch()),('other','other@example.invalid',unixepoch())"),
      db.prepare(`INSERT INTO mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at) VALUES
        ('chief','chief','office','owner',NULL,unixepoch()-100,unixepoch()+7200),
        ('pa','pa','office','assistant','chief',unixepoch()-100,unixepoch()+3600),
        ('other','other','outside','owner',NULL,unixepoch()-100,unixepoch()+7200)`),
    ])
    const [pa,aSecond,other]=await Promise.all([login('pa'),login('pa'),login('other')])
    expect((await request(demo+'?deviceId='+one)).status).toBe(401)
    expect((await request(demo,pa,'PUT',{deviceId:one},{...env,ENABLE_DEMO:'false'})).status).toBe(404)
    expect((await request(demo,pa,'PUT',{deviceId:one},{...env,APP_MODE:'production'})).status).toBe(404)
    expect((await request(demo,pa,'PUT',{deviceId:one},env,'https://cross.example.invalid')).status).toBe(403)
    expect((await request(demo,pa,'PUT',{deviceId:one,endpoint:'https://ignored.example.invalid'})).status).toBe(400)
    expect((await request(demo,pa,'PUT',{deviceId:one})).status).toBe(204)
    expect((await request(demo,pa,'PUT',{deviceId:one})).status).toBe(204)
    expect((await request(demo,aSecond,'PUT',{deviceId:two})).status).toBe(204)
    expect((await request(demo,other,'PUT',{deviceId:outsider})).status).toBe(204)
    expect((await request(demo,other,'DELETE',{deviceId:one})).status).toBe(404)
    expect((await request(demo,aSecond,'DELETE',{deviceId:one})).status).toBe(404)
    expect(pushDemoStatus.parse(await (await request(demo+'?deviceId='+one,pa)).json()).preferences.access).toBe(false)
    await emit()
    await runScheduledPushSimulation(env,transport)
    expect(writes).toHaveLength(0)
    expect((await request(pref,pa,'PUT',preferences)).status).toBe(204)
    await Promise.all([runScheduledPushSimulation(env,transport),runScheduledPushSimulation(env,transport)])
    expect(writes.map(w=>w.device).sort()).toEqual([one,two].sort())
    expect(writes.every(w=>w.keys.join()==='id'&&/^[a-f0-9]{32}$/.test(w.tag))).toBe(true)
    const handed={tag:writes.find(w=>w.device===one)!.tag}
    const open=pushDemoPath+'/open'
    expect((await request(open,pa,'POST',handed)).status).toBe(200)
    expect(await (await request(open,pa,'POST',handed)).json()).toEqual({section:'inbox'})
    expect((await request(open,aSecond,'POST',handed)).status).toBe(404)
    expect((await request(open,other,'POST',handed)).status).toBe(404)
    expect((await request(open,pa,'POST',handed,env,'https://cross.example.invalid')).status).toBe(403)
    await runScheduledPushSimulation(env,transport)
    expect(writes).toHaveLength(2)
    await emit()
    const retries:string[]=[]
    const retryFixture=async(device:string,payload:{id:string})=>{
      if (device!==one) return 202
      retries.push(payload.id)
      return 503
    }
    await runScheduledPushSimulation(env,retryFixture)
    await runScheduledPushSimulation(env,retryFixture)
    expect(retries).toHaveLength(1)
    for(let i=0;i<2;i++) {
      await db.prepare("UPDATE push_demo_deliveries SET available_at=unixepoch()-1 WHERE tag=?").bind(retries[0]).run()
      await runScheduledPushSimulation(env,retryFixture)
    }
    expect(retries).toHaveLength(3)
    expect(new Set(retries).size).toBe(1)
    expect(await db.prepare('SELECT state,attempts FROM push_demo_deliveries WHERE tag=?').bind(retries[0]).first())
      .toEqual({state:'failed',attempts:3})
    await runScheduledPushSimulation(env,retryFixture)
    expect(retries).toHaveLength(3)
    const minute=new Date().getUTCHours()*60+new Date().getUTCMinutes()
    const offsetMinutes=-minute
    const normalizedOffset=offsetMinutes < -720 ? offsetMinutes+1440 : offsetMinutes
    expect((await request(pref,pa,'PUT',{...preferences,quietStart:1435,quietEnd:5,offsetMinutes:normalizedOffset})).status).toBe(204)
    await emit()
    await runScheduledPushSimulation(env,transport)
    expect(writes).toHaveLength(2)
    expect((await request(pref,pa,'PUT',preferences)).status).toBe(204)
    await db.prepare("UPDATE mandates SET revoked_at=unixepoch() WHERE id='pa'").run()
    await runScheduledPushSimulation(env,transport)
    expect(writes).toHaveLength(2)
    const cancelled=await db.prepare("SELECT count(*) AS n FROM push_demo_deliveries WHERE state='cancelled'").first<{n:number}>()
    expect(cancelled?.n).toBe(2)
  } finally { await h.runtime.dispose() }
},30_000)

it('menghubungkan browser secara eksplisit dan menghapus subscription 410 tanpa menghubungi provider',async()=>{
  const h=await startAccessHarness()
  const db=h.database
  const origin=POSTGRES_STAGING_ORIGIN
  const now=Date.now()
  const utc=(time:number)=>new Date(time).toISOString().replace(/\.\d+Z$/,'Z')
  const server=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify'])
  const client=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits'])
  const b64=(data:ArrayBuffer)=>Buffer.from(data).toString('base64url')
  const env={...h.bindings,ENABLE_DEMO:'true',ENABLE_PUSH_SIMULATION:'true',ENABLE_WEB_PUSH_TRANSPORT:'true',
    AYN_PUSH_UAT_ORIGIN:POSTGRES_STAGING_ORIGIN,
    AYN_PUSH_UAT_START_AT:utc(now-60_000),AYN_PUSH_UAT_END_AT:utc(now+15*60_000),
    WEB_PUSH_VAPID_PUBLIC_KEY:b64(await crypto.subtle.exportKey('raw',server.publicKey)),
    WEB_PUSH_VAPID_PRIVATE_KEY:(await crypto.subtle.exportKey('jwk',server.privateKey)).d,
    WEB_PUSH_VAPID_SUBJECT:'mailto:push@example.invalid'}
  const endpoint='https://fcm.googleapis.com/fcm/send/synthetic-browser'
  const id=crypto.randomUUID(),friendId=crypto.randomUUID()
  const sub={deviceId:id,endpoint,expirationTime:null,keys:{
    p256dh:b64(await crypto.subtle.exportKey('raw',client.publicKey)),auth:b64(crypto.getRandomValues(new Uint8Array(16)).buffer),
  }}
  const sent:string[]=[]
  const locally:string[]=[]
  const send:typeof fetch=async(input)=>{sent.push(String(input));return new Response(null,{status:410})}
  const simulate=async(device:string)=>{locally.push(device);return 202}
  try {
    await db.batch([
      db.prepare("INSERT INTO workspaces VALUES ('work','Synthetic')"),
      db.prepare("INSERT INTO identities VALUES ('person','person@example.invalid',unixepoch())"),
      db.prepare(`INSERT INTO mandates (id,subject,workspace_id,role,starts_at,expires_at)
        VALUES ('mandate','person','work','owner',unixepoch()-100,unixepoch()+7200)`),
    ])
    const jwt=await h.assertion('person')
    let cookie:string|undefined=undefined
    const request=(path:string,method='GET',body?:object,settings=env)=>{
      const headers=new Headers({origin:origin,'content-type':'application/json','Cf-Access-Jwt-Assertion':jwt})
      if (cookie) headers.set('cookie',cookie)
      return h.app.request(origin+path,{method,headers,body:body?JSON.stringify(body):undefined},settings)
    }
    cookie=(await request(SESSION_PATH,'POST')).headers.get('set-cookie')?.split(';')[0]
    expect(cookie).toBeTruthy()
    expect((await request(pushDemoPath+'/browser','PUT',sub)).status).toBe(404)
    expect((await request(pushDemoPath+'/device','PUT',{deviceId:id})).status).toBe(204)
    expect((await request(pushDemoPath+'/device','PUT',{deviceId:friendId})).status).toBe(204)
    expect((await request(pushDemoPath+'/browser','PUT',sub,{...env,ENABLE_WEB_PUSH_TRANSPORT:'false'})).status).toBe(404)
    expect((await request(pushDemoPath+'/browser','PUT',sub,{...env,AYN_PUSH_UAT_END_AT:utc(now-1_000)})).status).toBe(404)
    expect((await request(pushDemoPath+'/browser','PUT',sub,{...env,AYN_PUSH_UAT_ORIGIN:'https://foreign.example.invalid'})).status).toBe(404)
    expect((await request(pushDemoPath+'/browser','PUT',{...sub,endpoint:'https://wrong.example.invalid/'})).status).toBe(400)
    expect((await request(pushDemoPath+'/browser','PUT',sub)).status).toBe(204)
    expect(await (await request(pushDemoPath+'/browser?deviceId='+id)).json()).toEqual({linked:true,publicKey:env.WEB_PUSH_VAPID_PUBLIC_KEY})
    expect((await request(pushDemoPath+'/browser','PUT',{...sub,deviceId:friendId})).status).toBe(404)
    expect((await request(pushDemoPath+'/preferences','PUT',{
      access:true,tasks:false,approvals:false,quietStart:null,quietEnd:null,offsetMinutes:0,
    })).status).toBe(204)
    await db.prepare(`INSERT INTO access_audit(action,target_id,occurred_at)
      VALUES ('mandate.renewed','mandate',unixepoch())`).run()
    await runScheduledPushSimulation(env,simulate,send)
    expect(sent).toEqual([endpoint])
    expect(locally).toEqual([friendId])
    expect((await db.prepare('SELECT count(*) AS n FROM push_browser_subscriptions').first<{n:number}>())?.n).toBe(0)
    expect((await db.prepare('SELECT id FROM push_demo_devices ORDER BY id').all()).results).toEqual([{id:friendId}])
    expect((await db.prepare('SELECT receiver FROM push_demo_deliveries').all()).results).toEqual([{receiver:'fixture'}])
  } finally {await h.runtime.dispose()}
},30_000)
