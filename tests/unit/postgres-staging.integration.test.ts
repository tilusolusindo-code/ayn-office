import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {createLocalJWKSet,exportJWK,generateKeyPair,SignJWT} from 'jose'
import {expect,it,vi} from 'vitest'
import {ACCESS_NOTIFICATIONS_PATH,ACCEPT_INVITATION_PATH,SESSION_PATH,agendaPath} from '../../packages/contracts/src/index'
import {createAccessVerifier} from '../../apps/api/src/access/identity'
import {hashToken} from '../../apps/api/src/access/repository'
import {createPostgresStaging} from '../../apps/api/src/postgres-staging'
import type {PostgresStagingBindings} from '../../apps/api/src/postgres-staging'

const origin = 'https://office-preview.example.invalid'
const team = 'ayn-test.cloudflareaccess.com'
const audience = 'a'.repeat(64)
const env = {APP_MODE:'development',ACCESS_TEAM_DOMAIN:team,ACCESS_AUDIENCE:audience,
  AYN_HYPERDRIVE:{connectionString:'isolated-fixture'}}

it('runs invite, session, inbox and agenda HTTP flows using only the restricted PostgreSQL role',async()=>{
  const db = new PGlite()
  try {
    for (const name of ['0001_iam_foundation','0003_iam_lifecycle','0004_pora_events',
      '0005_agenda','0006_google_oauth','0009_staging_iam_agenda_role']) {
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
    await expect(db.query('SELECT * FROM ayn_office.google_calendar_connections')).rejects.toMatchObject({code:'42501'})
    await expect(db.query("UPDATE ayn_office.workspaces SET id='changed' WHERE id='office'")).rejects.toMatchObject({code:'42501'})
    const pair=await generateKeyPair('RS256')
    const keys=createLocalJWKSet({keys:[{...await exportJWK(pair.publicKey),kid:'test'}]})
    const close=vi.fn(async()=>{})
    const connect=vi.fn(()=>({query:db.query.bind(db),transaction:db.transaction.bind(db),close}))
    const worker=createPostgresStaging(createAccessVerifier(()=>keys),connect)
    const assertion=(who:string,aud=audience)=>new SignJWT({email:who+'@example.invalid'})
      .setProtectedHeader({alg:'RS256',kid:'test'}).setIssuer('https://'+team).setSubject(who)
      .setAudience(aud).setIssuedAt().setExpirationTime('5m').sign(pair.privateKey)
    const owner=await assertion('owner'),evil=await assertion('other'),incorrect=await assertion('owner','b'.repeat(64))
    let cookie=''
    const send=(path:string,{token=owner,method='GET',body,from=origin,bindings=env}:{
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
    const agenda=agendaPath('office')
    const data={id:crypto.randomUUID(),title:'Synthetic appointment',location:'Fixture',notes:'',visibility:'office',
      startsAt:'2027-01-05T12:00:00.000Z',endsAt:'2027-01-05T13:00:00.000Z'}
    expect((await send(agenda,{method:'POST',body:data,from:'https://outside.example.invalid'})).status).toBe(403)
    expect((await send(agendaPath('other'),{method:'POST',body:data})).status).toBe(404)
    expect((await send(agenda,{method:'POST',body:data})).status).toBe(201)
    expect(await (await send(agenda+'/'+data.id)).json()).toMatchObject({title:data.title,version:1})
    expect((await send('/api/v1/pora/future')).status).toBe(503)
    expect((await send(SESSION_PATH,{method:'DELETE'})).status).toBe(204)
    expect((await send(agenda+'/'+data.id)).status).toBe(404)
    expect(close).toHaveBeenCalledTimes(connect.mock.calls.length)
    await db.exec('RESET ROLE')
    expect((await db.query('SELECT action FROM ayn_office.agenda_audit')).rows).toEqual([{action:'created'}])
  } finally {await db.close()}
},25000)
