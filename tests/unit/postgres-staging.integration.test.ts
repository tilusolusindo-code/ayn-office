import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {createLocalJWKSet,exportJWK,generateKeyPair,SignJWT} from 'jose'
import {expect,it,vi} from 'vitest'
import {ACCESS_NOTIFICATIONS_PATH,ACCEPT_INVITATION_PATH,SESSION_PATH,GOOGLE_COMPLETE_PATH,agendaPath,delegationPath,googleCalendarPath} from '../../packages/contracts/src/index'
import {createAccessVerifier} from '../../apps/api/src/access/identity'
import {hashToken} from '../../apps/api/src/access/repository'
import {googleClient} from '../../apps/api/src/google/client'
import {createPostgresStaging} from '../../apps/api/src/postgres-staging'
import type {PostgresStagingBindings} from '../../apps/api/src/postgres-staging'
import {googleFixture,ownedCalendar} from '../support/google'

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

it('runs invite, session, delegation, inbox, agenda and Google HTTP flows using only the restricted PostgreSQL role',async()=>{
  const db = new PGlite()
  try {
    for (const name of ['0001_iam_foundation','0003_iam_lifecycle','0004_pora_events',
      '0005_agenda','0006_google_oauth','0007_agenda_google_outbox','0008_google_reconciliation',
      '0009_staging_iam_agenda_role','0010_staging_google_role','0011_staging_delegation_role']) {
      await db.exec(await readFile(new URL('../../database/postgres/'+name+'.sql',import.meta.url),'utf8'))
    }
    const invite='a'.repeat(64), now=Math.floor(Date.now()/1000)
    await db.exec(`
      INSERT INTO ayn_office.workspaces VALUES ('office','Synthetic'),('other','Separate');
      INSERT INTO ayn_office.invitations(id,token_hash,email,workspace_id,role,issued_at,expires_at,membership_expires_at)
        VALUES ('owner-invite','${await hashToken(invite)}','owner@example.invalid','office','owner',
          ${now-1},${now+600},${now+1800});
      SET ROLE ayn_staging_iam_agenda;
    `)
    await expect(db.query('SELECT * FROM ayn_office.google_calendar_audit')).rejects.toMatchObject({code:'42501'})
    await expect(db.query("UPDATE ayn_office.workspaces SET id='changed' WHERE id='office'")).rejects.toMatchObject({code:'42501'})
    const pair=await generateKeyPair('RS256')
    const keys=createLocalJWKSet({keys:[{...await exportJWK(pair.publicKey),kid:'test'}]})
    const close=vi.fn(async()=>{})
    const connect=vi.fn(()=>({query:db.query.bind(db),transaction:db.transaction.bind(db),close}))
    const google=googleFixture(origin,'owner','owner@example.invalid')
    const worker=createPostgresStaging(createAccessVerifier(()=>keys),connect,google.provider)
    const assertion=(who:string,aud=audience)=>new SignJWT({email:who+'@example.invalid'})
      .setProtectedHeader({alg:'RS256',kid:'test'}).setIssuer('https://'+team).setSubject(who)
      .setAudience(aud).setIssuedAt().setExpirationTime('5m').sign(pair.privateKey)
    const owner=await assertion('owner'),evil=await assertion('other'),incorrect=await assertion('owner','b'.repeat(64))
    let cookie=''
    const send=(path:string,{token=owner,method='GET',body,from=origin,bindings={...env,...google.bindings}}:{
      token?:string;method?:string;body?:unknown;from?:string;bindings?:PostgresStagingBindings
    }={})=>worker.fetch(new Request(origin+path,{method,headers:{
      Origin:from,'Cf-Access-Jwt-Assertion':token,Cookie:cookie,
      ...(body===undefined?{}:{'Content-Type':'application/json'}),
    },body:body===undefined?undefined:JSON.stringify(body)}),bindings)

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
    const handover=await send(member+'/handover',{method:'POST',body:{email:'successor@example.invalid',expectedExpiresAt:renew.expiresAt}})
    expect(handover.status).toBe(201)
    const transfer=await handover.json() as {id:string;token:string}
    expect((await send(ACCEPT_INVITATION_PATH,{token:await assertion('successor'),method:'POST',body:{token:transfer.token}})).status).toBe(204)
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
    expect((await send(calendar+'/calendar',{method:'PUT',body:{id:ownedCalendar.id}})).status).toBe(200)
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
    expect((await send('/api/v1/pora/future')).status).toBe(503)
    expect((await send(SESSION_PATH,{method:'DELETE'})).status).toBe(204)
    expect((await send(agenda+'/'+data.id)).status).toBe(404)
    expect(close).toHaveBeenCalledTimes(connect.mock.calls.length)
    await db.exec('RESET ROLE')
    expect((await db.query('SELECT action FROM ayn_office.agenda_audit ORDER BY version')).rows).toEqual([{action:'created'},{action:'created'},{action:'updated'}])
  } finally {await db.close()}
},25000)
