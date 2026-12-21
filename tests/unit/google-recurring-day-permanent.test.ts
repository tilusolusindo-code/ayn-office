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
const calendar={...ownedCalendar,id:'fixture-recurring-day@group.calendar.google.com'}
const window={seriesId:'fixture-day-series',fromDate:'2090-12-27',toDateExclusive:'2091-01-06'}
type Preview={id:string;revision?:string;originalStartDate:string;status:string}

it('persists selected recurring civil dates with consent and a single source shape through native Google HTTP',async()=>{
  const db=new PGlite()
  const google=googleFixture(origin,'owner','owner@example.invalid',calendar)
  const now=Math.floor(Date.now()/1000), token='a'.repeat(64)
  const event=(id:string,start:string,end:string)=>({
    id,summary:'Synthetic '+id,etag:'"fixture-one"',status:'confirmed',visibility:'default',
    recurringEventId:window.seriesId,originalStartTime:{date:start},start:{date:start},end:{date:end},
  })
  const first=event('first-date','2090-12-28','2090-12-29')
  const second=event('one-off-collision','2090-12-29','2090-12-30')
  const third=event('third-date','2090-12-30','2090-12-31')
  const cancelled={...event('cancelled-date','2090-12-31','2091-01-01'),status:'cancelled',summary:'Never expose'}
  let current=first, timezone='Asia/Jakarta', instanceReads=0, partial=false
  const provider:typeof fetch=async(input,init)=>{
    const url=new URL(input instanceof Request?input.url:String(input))
    const collection='/calendar/v3/calendars/'+encodeURIComponent(calendar.id)+'/events'
    const path=collection+'/'+window.seriesId
    if(url.pathname===collection&&url.searchParams.get('singleEvents')==='true'){
      return Response.json({items:[first,{...third,id:'public-exception',recurringEventId:'hidden-parent'}]})
    }
    if(url.pathname===collection+'/hidden-parent'){
      return Response.json({id:'hidden-parent',summary:'Private parent must not appear',status:'confirmed',visibility:'private',
        start:first.start,end:first.end,recurrence:['RRULE:FREQ=DAILY']})
    }
    if(url.pathname===path||url.pathname===path+'/instances'){
      expect(url.origin).toBe('https://www.googleapis.com')
      expect(init?.method??'GET').toBe('GET')
      expect(init?.redirect).toBe('manual')
      if(url.pathname===path)return Response.json({
        id:window.seriesId,summary:'Synthetic date series',status:'confirmed',start:first.start,end:first.end,recurrence:['RRULE:FREQ=DAILY'],
      })
      instanceReads+=1
      expect(url.searchParams.get('timeMin')).toBe('2090-12-27T00:00:00+07:00')
      expect(url.searchParams.get('timeMax')).toBe('2091-01-06T00:00:00+07:00')
      return Response.json(url.searchParams.has('pageToken')
        ? {items:[],...(partial?{nextPageToken:'more-pages'}:{})}
        : {items:[current,second,third,cancelled],...(partial?{nextPageToken:'fixture-next'}:{})})
    }
    if(url.pathname.endsWith('/calendarList/'+encodeURIComponent(calendar.id)))return Response.json({
      id:calendar.id,summary:'Fixture Calendar',timeZone:timezone,accessRole:'owner',
    })
    return google.provider(input,init)
  }
  const env={...google.bindings,APP_MODE:'development',ACCESS_TEAM_DOMAIN:'fixture.cloudflareaccess.com',
    ACCESS_AUDIENCE:'a'.repeat(64),AYN_HYPERDRIVE:{connectionString:'fixture-only'},GOOGLE_ALLOWED_CALENDAR_ID:calendar.id}
  try {
    for(const name of ['0001_iam_foundation','0003_iam_lifecycle','0005_agenda','0006_google_oauth',
      '0007_agenda_google_outbox','0008_google_reconciliation','0009_staging_iam_agenda_role',
      '0010_staging_google_role','0022_staging_request_scope','proposals/google_all_day_permanent','proposals/google_recurring_permanent']){
      await db.exec(await readFile(new URL('../../database/postgres/'+name+'.sql',import.meta.url),'utf8'))
    }
    await db.exec(`INSERT INTO ayn_office.workspaces VALUES ('office','Synthetic');
      INSERT INTO ayn_office.identities VALUES ('owner','owner@example.invalid',1);
      INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,starts_at,expires_at)
        VALUES('owner-office','owner','office','owner',1,${now+3600});`)
    await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES($1,$2,1,$3)',
      [await hashToken(token),'owner',now+3600])
    const sealed=await (await googleTokenVault(env.GOOGLE_TOKEN_KEY)).seal('synthetic-refresh-series',['google-refresh','owner','office'])
    await db.query(`INSERT INTO ayn_office.google_calendar_connections(subject,workspace_id,google_subject,google_email,
      refresh_sealed,calendar_id,calendar_name,calendar_timezone,created_at)
      VALUES('owner','office','google-owner','owner@example.invalid',$1,$2,'Synthetic','Asia/Jakarta',1)`,[sealed,calendar.id])
    await db.exec('SET ROLE ayn_staging_iam_agenda')
    const verify=async (header:string|undefined)=>header==='fixture-owner'
      ?{subject:'owner',email:'owner@example.invalid',expiresAt:now+3600}:undefined
    const connect=()=>({query:db.query.bind(db),transaction:db.transaction.bind(db),close:async()=>{}})
    const worker=createPostgresStaging(verify,connect,provider,undefined,'development',{
      googleRecurringDayImports:true,googleAllDayImports:true,
    })
    const off=createPostgresStaging(verify,connect,provider)
    const req=(path:string,body?:unknown,runner=worker)=>runner.fetch(new Request(origin+root+path,{
      method:body===undefined?'GET':'POST',headers:{Origin:origin,
        'Cf-Access-Jwt-Assertion':'fixture-owner',Cookie:sessionCookie+'='+token,'Content-Type':'application/json'},
      body:body===undefined?undefined:JSON.stringify(body),
    }),env)
    const preview='/changes/recurring-day-preview', commit='/changes/recurring-day-import'
    expect((await req(preview,window,off)).status).not.toBe(200)
    expect((await req(preview,{...window,toDateExclusive:'2092-01-06'})).status).toBe(400)
    timezone='America/Los_Angeles'
    expect((await req(preview,window)).status).toBe(404)
    expect(instanceReads).toBe(0)
    timezone='Asia/Jakarta'
    const series=await req('/changes/series-discovery',{fromDate:window.fromDate,toDateExclusive:window.toDateExclusive})
    expect(series.status).toBe(200)
    expect(await series.json()).toMatchObject({complete:true,series:[{seriesId:window.seriesId,shape:'all_day'}]})
    const start=await req(preview,window)
    expect(start.status).toBe(200)
    const initial=(await start.json() as {occurrences:Preview[]}).occurrences
    expect(initial).toHaveLength(4)
    expect(initial[3]).toEqual({id:expect.any(String),originalStartDate:'2090-12-31',status:'cancelled'})
    const command=(source:Preview[],indices:number[])=>({...window,mandateId:'owner-office',consent:true,
      selected:indices.map(index=>({id:source[index]!.id,revision:source[index]!.revision}))})
    const before=instanceReads
    expect((await req(commit,{...command(initial,[0]),mandateId:'not-owner'})).status).toBe(404)
    expect((await req(commit,{...command(initial,[0]),title:'not authorized from browser'})).status).toBe(400)
    expect(instanceReads).toBe(before)

    // The same provider ID already exists as an ordinary date-only import. The first
    // recurring selection in a mixed batch must roll back when the second collides.
    const {id,etag,summary,status,start:singleStart,end}=second
    google.changePage(null,null,Response.json({items:[{id,etag,summary,status,start:singleStart,end}],nextSyncToken:'one-off'}))
    expect((await req('/changes/pull?previewAllDay=yes',{})).status).toBe(200)
    const dates=await (await req('/all-day/candidates?mandateId=owner-office')).json() as
      {entries:{id:string;revision:string}[]}
    expect(dates.entries).toHaveLength(1)
    expect((await req('/all-day/imports',{mandateId:'owner-office',consent:true,
      candidateId:dates.entries[0]!.id,revision:dates.entries[0]!.revision})).status).toBe(201)
    expect((await req(commit,command(initial,[0,1]))).status).toBe(409)
    partial=true
    expect((await req(commit,command(initial,[0]))).status).toBe(409)
    partial=false
    current={...first,etag:'"moved"',start:{date:'2090-12-31'},end:{date:'2091-01-02'}}
    expect((await req(commit,command(initial,[0,2]))).status).toBe(409)
    const fresh=(await (await req(preview,window)).json() as {occurrences:Preview[]}).occurrences
    expect(fresh[0]?.id).toBe(initial[0]?.id)
    expect(fresh[0]?.revision).not.toBe(initial[0]?.revision)
    const imported=await req(commit,command(fresh,[0,2]))
    expect(imported.status).toBe(201)
    const receipt=await imported.json() as {entries:{id:string;officeEntryId:string;status:string}[]}
    expect(receipt.entries.map(row=>row.status)).toEqual(['created','created'])
    current={...current,id:'same-original-new-provider-id',etag:'"moved-again"',start:{date:'2091-01-02'},end:{date:'2091-01-03'}}
    const later=(await (await req(preview,window)).json() as {occurrences:Preview[]}).occurrences
    expect(later[0]?.id).toBe(fresh[0]?.id)
    expect(await (await req(commit,command(later,[0]))).json()).toEqual({entries:[{...receipt.entries[0],status:'existing'}]})
    // Date-only overlap spans the year boundary without converting a date to a timestamp.
    const copied=await (await req('/all-day/imports?mandateId=owner-office&startDate=2091-01-01&endDateExclusive=2091-01-02')).json()
    expect(copied).toEqual({entries:[{id:receipt.entries[0]!.officeEntryId,title:'Synthetic first-date',
      startDate:'2090-12-31',endDateExclusive:'2091-01-02'}],truncated:false})
    expect(google.eventWrites).toEqual([])
    await db.exec('RESET ROLE')
    expect((await db.query("SELECT shape,count(*)::int n FROM ayn_office.google_calendar_shape_claims GROUP BY shape ORDER BY shape")).rows)
      .toEqual([{shape:'date',n:1},{shape:'recurring_date',n:2}])
    expect((await db.query('SELECT count(*)::int AS n FROM ayn_office.agenda_entries')).rows).toEqual([{n:0}])
    expect((await db.query('SELECT count(*)::int AS n FROM ayn_office.google_recurring_day_receipts')).rows).toEqual([{n:2}])
  }finally{await db.close()}
},45_000)
