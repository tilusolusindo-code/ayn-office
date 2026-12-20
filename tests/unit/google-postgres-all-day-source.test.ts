import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {expect,it} from 'vitest'
import {createPostgresStaging} from '../../apps/api/src/postgres-staging'
import {googleTokenVault} from '../../apps/api/src/google/crypto'
import {hashToken} from '../../apps/api/src/access/repository'
import {sessionCookie} from '../../apps/api/src/access/auth'
import {googleFixture,ownedCalendar} from '../support/google'

const origin='http://127.0.0.1:4001'
const root='/api/v1/workspaces/office/integrations/google'
const calendar={...ownedCalendar,id:'fixture-native-day@group.calendar.google.com'}
const fixture=(id:string,kind:'date'|'timed', extra:Record<string,unknown>={})=>({
  id,status:'confirmed',visibility:'default',eventType:'default',summary:'Synthetic '+id,etag:'"'+kind+'-1"',
  ...(kind==='date'?{start:{date:'2090-12-31'},end:{date:'2091-01-02'}}
    :{start:{dateTime:'2090-12-31T06:00:00Z'},end:{dateTime:'2090-12-31T07:00:00Z'}}),
  ...extra,
})

it('connects the pinned provider page to durable date-only imports and refuses cross-shape duplicates',async()=>{
  const db=new PGlite()
  const google=googleFixture(origin,'owner','owner@example.invalid',calendar)
  const token='1'.repeat(64)
  const now=Math.floor(Date.now()/1000)
  const env={...google.bindings,APP_MODE:'development',ACCESS_TEAM_DOMAIN:'fixture.cloudflareaccess.com',
    ACCESS_AUDIENCE:'a'.repeat(64),AYN_HYPERDRIVE:{connectionString:'fixture-only'},GOOGLE_ALLOWED_CALENDAR_ID:calendar.id}
  try {
    for(const name of ['0001_iam_foundation','0003_iam_lifecycle','0005_agenda','0006_google_oauth',
      '0007_agenda_google_outbox','0008_google_reconciliation','0009_staging_iam_agenda_role',
      '0010_staging_google_role','0022_staging_request_scope','proposals/google_all_day_permanent']){
      await db.exec(await readFile(new URL('../../database/postgres/'+name+'.sql',import.meta.url),'utf8'))
    }
    await db.exec(`INSERT INTO ayn_office.workspaces VALUES ('office','Synthetic');
      INSERT INTO ayn_office.identities VALUES ('owner','owner@example.invalid',1);
      INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,starts_at,expires_at)
        VALUES('owner-office','owner','office','owner',1,${now+3600});`)
    await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES($1,$2,1,$3)',
      [await hashToken(token),'owner',now+3600])
    const sealed=await (await googleTokenVault(env.GOOGLE_TOKEN_KEY)).seal('synthetic-refresh-provider-page',['google-refresh','owner','office'])
    await db.query(`INSERT INTO ayn_office.google_calendar_connections(subject,workspace_id,google_subject,google_email,
      refresh_sealed,calendar_id,calendar_name,created_at) VALUES('owner','office','google-owner','owner@example.invalid',$1,$2,'Synthetic',1)`,
      [sealed,calendar.id])
    await db.exec('SET ROLE ayn_staging_iam_agenda')
    const verify=async (header:string|undefined)=>header==='fixture-owner'
      ? {subject:'owner',email:'owner@example.invalid',expiresAt:now+3600}:undefined
    const connect=()=>({query:db.query.bind(db),transaction:db.transaction.bind(db),close:async()=>{}})
    const provider:typeof fetch=async(input,init)=>{
      const url=new URL(input instanceof Request?input.url:String(input))
      const recurring=url.pathname.split('/').at(-1)
      const parent={
        id:'fixture-series',status:'confirmed',start:{dateTime:'2090-12-30T06:00:00Z'},
        end:{dateTime:'2090-12-30T07:00:00Z'},recurrence:['RRULE:FREQ=DAILY'],
      }
      if(recurring==='fixture-series'||recurring==='instances'){
        expect(url.origin).toBe('https://www.googleapis.com')
        expect(url.pathname).toContain('/calendars/'+encodeURIComponent(calendar.id)+'/events/fixture-series')
        expect(init?.method??'GET').toBe('GET')
        expect(init?.redirect).toBe('manual')
        return Response.json(recurring==='fixture-series'?parent:{items:[
          {...fixture('shifted-occurrence','timed'),recurringEventId:'fixture-series',
            originalStartTime:{dateTime:'2090-12-30T06:00:00Z'}},
        ]})
      }
      const response=await google.provider(input,init)
      if(url.searchParams.get('syncToken')==='two')
        await db.exec("UPDATE ayn_office.google_calendar_connections SET sync_generation='reselected' WHERE subject='owner'")
      return response
    }
    const runner=createPostgresStaging(verify,connect,provider,undefined,'development',{googleAllDayImports:true,googleTimedRecurrence:true})
    const off=createPostgresStaging(verify,connect,google.provider)
    const req=(path:string,method='GET',body?:unknown,worker=runner)=>
      worker.fetch(new Request(origin+root+path,{method,headers:{Origin:origin,
        'Cf-Access-Jwt-Assertion':'fixture-owner',Cookie:sessionCookie+'='+token,
        'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)}),env)
    const candidates='/all-day/candidates?mandateId=owner-office'
    const pull='/changes/pull?previewAllDay=yes'
    expect((await req(candidates,'GET',undefined,off)).status).not.toBe(200)
    const recurringInput={seriesId:'fixture-series',from:'2090-12-29T00:00:00Z',toExclusive:'2091-01-02T00:00:00Z'}
    expect((await req('/changes/recurring-preview','POST',recurringInput,off)).status).not.toBe(200)
    const recurrence=await req('/changes/recurring-preview','POST',recurringInput)
    expect(recurrence.status).toBe(200)
    expect(await recurrence.json()).toEqual({complete:true,occurrences:[{
      id:expect.stringMatching(/^[0-9a-f]{64}$/),status:'confirmed',title:'Synthetic shifted-occurrence',
      originalStartAt:'2090-12-30T06:00:00.000Z',startsAt:'2090-12-31T06:00:00.000Z',endsAt:'2090-12-31T07:00:00.000Z',
    }]})
    google.changePage(null,null,Response.json({
      items:[fixture('date-first','date'),fixture('timed-first','timed'),fixture('unaccepted','date'),
        fixture('private','date',{visibility:'private'})],nextSyncToken:'one',
    }))
    const pulled=await req(pull,'POST')
    expect(pulled.status).toBe(200)
    expect(await pulled.json()).toMatchObject({status:'current',allDayPreview:[
      {title:'Synthetic date-first',startDate:'2090-12-31',endDateExclusive:'2091-01-02'},
      {title:'Synthetic unaccepted',startDate:'2090-12-31',endDateExclusive:'2091-01-02'},
    ]})
    const snapshot=await (await req(candidates)).json() as {entries:{id:string;revision:string;title:string}[]}
    expect(snapshot.entries.map(x=>x.title).sort()).toEqual(['Synthetic date-first','Synthetic unaccepted'])
    expect(JSON.stringify(snapshot)).not.toMatch(/google-owner|date-1|fixture-native-day/)
    const cmd=(name:string)=>{
      const selected=snapshot.entries.find(x=>x.title===name)!
      return {mandateId:'owner-office',candidateId:selected.id,revision:selected.revision,consent:true}
    }
    expect((await req('/all-day/imports','POST',cmd('Synthetic date-first'))).status).toBe(201)
    expect((await req('/all-day/imports','POST',cmd('Synthetic date-first'))).status).toBe(200)
    expect((await req('/changes/import','POST',{id:'timed-first',etag:'"timed-1"',consent:true})).status).toBe(201)

    await db.exec('UPDATE ayn_office.google_calendar_pull SET next_at=0')
    google.changePage('one',null,Response.json({items:[fixture('date-first','timed'),fixture('timed-first','date'),
      fixture('unaccepted','date',{status:'cancelled'})],nextSyncToken:'two'}))
    expect((await req(pull,'POST')).status).toBe(200)
    expect((await req('/changes/import','POST',{id:'date-first',etag:'"timed-1"',consent:true})).status).toBe(409)
    expect((await req('/all-day/imports','POST',cmd('Synthetic unaccepted'))).status).toBe(409)
    expect(await (await req(candidates)).json()).toEqual({entries:[],truncated:false})
    const dates=await (await req('/all-day/imports?mandateId=owner-office&startDate=2091-01-01&endDateExclusive=2091-01-02')).json()
    expect(dates).toEqual({entries:[{id:expect.any(String),title:'Synthetic date-first',
      startDate:'2090-12-31',endDateExclusive:'2091-01-02'}],truncated:false})
    await db.exec('UPDATE ayn_office.google_calendar_pull SET next_at=0')
    google.changePage('two',null,Response.json({items:[fixture('stale-page','date')],nextSyncToken:'must-not-advance'}))
    expect((await req(pull,'POST')).status).toBe(404)
    expect((await db.query('SELECT sync_token FROM ayn_office.google_calendar_pull')).rows).toEqual([{sync_token:'two'}])
    expect(google.changeCalls).toHaveLength(3)
    expect(google.eventWrites).toEqual([])
    await db.exec('RESET ROLE')
    expect((await db.query('SELECT event_id,shape FROM ayn_office.google_calendar_shape_claims ORDER BY event_id')).rows)
      .toEqual([{event_id:'date-first',shape:'date'},{event_id:'timed-first',shape:'timed'}])
    expect((await db.query('SELECT count(*)::int AS n FROM ayn_office.agenda_entries')).rows).toEqual([{n:1}])
  } finally { await db.close() }
},45_000)
