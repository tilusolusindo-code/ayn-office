import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {expect,it} from 'vitest'
import {createPostgresStaging} from '../../apps/api/src/postgres-staging'
import {googleTokenVault} from '../../apps/api/src/google/crypto'
import {hashToken} from '../../apps/api/src/access/repository'
import {sessionCookie} from '../../apps/api/src/access/auth'
import {googleFixture,ownedCalendar} from '../support/google'

const origin='http://127.0.0.1:4001'
const workspace='/api/v1/workspaces/office'
const root=workspace+'/integrations/google/changes'
const calendar={...ownedCalendar,id:'fixture-recurring-office@group.calendar.google.com'}
const window={seriesId:'fixture-series',from:'2090-12-27T00:00:00Z',toExclusive:'2091-01-05T00:00:00Z'}
type Row={id:string;revision?:string;originalStartAt:string;title?:string;status:string}

it('saves a selected recurring window atomically into audited Agenda rows, without sending changes back to Google',async()=>{
  const db=new PGlite()
  const google=googleFixture(origin,'owner','owner@example.invalid',calendar)
  const now=Math.floor(Date.now()/1000)
  const token='a'.repeat(64)
  const time=(date:string)=>({dateTime:date})
  const event=(id:string,day:number)=>{
    const starts='2090-12-'+day+'T06:00:00Z'
    return {id,summary:id,etag:'"rev-one"',status:'confirmed',visibility:'default',
      recurringEventId:window.seriesId,originalStartTime:time(starts),start:time(starts),
      end:time('2090-12-'+day+'T07:00:00Z')}
  }
  const first=event('first-event',28), second=event('existing-timed',29), third=event('third-event',30)
  const cancelled={...event('cancelled-event',31),status:'cancelled'}
  let currentFirst=first
  let truncate=false
  let instanceReads=0
  const provider:typeof fetch=async(input,init)=>{
    const url=new URL(input instanceof Request?input.url:String(input))
    const path='/calendar/v3/calendars/'+encodeURIComponent(calendar.id)+'/events/'+window.seriesId
    if(url.pathname===path||url.pathname===path+'/instances'){
      expect(init?.method??'GET').toBe('GET')
      expect(init?.redirect).toBe('manual')
      if(url.pathname===path)return Response.json({id:window.seriesId,status:'confirmed',
        start:first.start,end:first.end,recurrence:['RRULE:FREQ=DAILY']})
      instanceReads+=1
      return Response.json(url.searchParams.has('pageToken')
        ?{items:[],...(truncate?{nextPageToken:'still-more'}:{})}
        :{items:[currentFirst,second,third,cancelled],...(truncate?{nextPageToken:'fixture-next'}:{})})
    }
    return google.provider(input,init)
  }
  const env={...google.bindings,APP_MODE:'development',ACCESS_TEAM_DOMAIN:'fixture.cloudflareaccess.com',
    ACCESS_AUDIENCE:'a'.repeat(64),AYN_HYPERDRIVE:{connectionString:'fixture-only'},GOOGLE_ALLOWED_CALENDAR_ID:calendar.id}
  try {
    for(const name of ['0001_iam_foundation','0003_iam_lifecycle','0005_agenda','0006_google_oauth',
      '0007_agenda_google_outbox','0008_google_reconciliation','0009_staging_iam_agenda_role',
      '0010_staging_google_role','0022_staging_request_scope','0037_agenda_catalog_location',
      'proposals/google_all_day_permanent','proposals/google_recurring_permanent']){
      await db.exec(await readFile(new URL('../../database/postgres/'+name+'.sql',import.meta.url),'utf8'))
    }
    await db.exec(`INSERT INTO ayn_office.workspaces VALUES ('office','Synthetic'),('elsewhere','Other');
      INSERT INTO ayn_office.identities VALUES ('owner','owner@example.invalid',1);
      INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,starts_at,expires_at)
        VALUES('owner-office','owner','office','owner',1,${now+3600});`)
    await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES($1,$2,1,$3)',
      [await hashToken(token),'owner',now+3600])
    const sealed=await (await googleTokenVault(env.GOOGLE_TOKEN_KEY)).seal('synthetic-refresh-series',['google-refresh','owner','office'])
    await db.query(`INSERT INTO ayn_office.google_calendar_connections(subject,workspace_id,google_subject,google_email,
      refresh_sealed,calendar_id,calendar_name,created_at) VALUES('owner','office','google-owner','owner@example.invalid',$1,$2,'Synthetic',1)`,
      [sealed,calendar.id])
    await db.exec('SET ROLE ayn_staging_iam_agenda')
    const verify=async (header:string|undefined)=>header==='fixture-owner'
      ?{subject:'owner',email:'owner@example.invalid',expiresAt:now+3600}:undefined
    const connect=()=>({query:db.query.bind(db),transaction:db.transaction.bind(db),close:async()=>{}})
    const enabled=createPostgresStaging(verify,connect,provider,undefined,'development',{googleRecurringImports:true})
    const off=createPostgresStaging(verify,connect,provider)
    const req=(path:string,body?:unknown,worker=enabled)=>worker.fetch(new Request(origin+path,{
      method:body===undefined?'GET':'POST',headers:{Origin:origin,
        'Cf-Access-Jwt-Assertion':'fixture-owner',Cookie:sessionCookie+'='+token,'Content-Type':'application/json'},
      body:body===undefined?undefined:JSON.stringify(body),
    }),env)
    const preview=root+'/recurring-preview', commit=root+'/recurring-import'
    const begin=await req(preview,window)
    expect(begin.status).toBe(200)
    const initial=(await begin.json() as {occurrences:Row[]}).occurrences
    const choose=(rows:Row[],indexes:number[])=>indexes.map(i=>({id:rows[i]!.id,revision:rows[i]!.revision}))
    const body=(rows:Row[],indexes:number[])=>({...window,mandateId:'owner-office',consent:true,selected:choose(rows,indexes)})
    expect(initial.map(x=>x.status)).toEqual(['confirmed','confirmed','confirmed','cancelled'])
    expect(initial[3]?.revision).toBeUndefined()
    expect((await req(commit,body(initial,[0]),off)).status).not.toBe(201)
    const reads=instanceReads
    expect((await req(commit,{...body(initial,[0]),mandateId:'other-mandate'})).status).toBe(404)
    expect((await req(commit,{...body(initial,[0]),consent:false})).status).toBe(400)
    expect(instanceReads).toBe(reads)

    // Import B through the ordinary timed path first; the series batch must not partly save A.
    const {start,end,id,etag,summary,status}=second
    google.changePage(null,null,Response.json({items:[{id,etag,summary,status,start,end}],nextSyncToken:'timed-snapshot'}))
    expect((await req(root+'/pull',{})).status).toBe(200)
    expect((await req(root+'/import',{id,etag,consent:true})).status).toBe(201)
    expect((await req(commit,body(initial,[0,1]))).status).toBe(409)
    expect((await db.query('SELECT count(*)::int AS n FROM ayn_office.agenda_entries')).rows).toEqual([{n:1}])
    truncate=true
    expect((await req(commit,body(initial,[0]))).status).toBe(409)
    truncate=false

    currentFirst={...first,etag:'"rev-moved"',start:time('2091-01-01T06:00:00Z'),end:time('2091-01-01T07:00:00Z')}
    expect((await req(commit,body(initial,[0,2]))).status).toBe(409)
    const fresh=(await (await req(preview,window)).json() as {occurrences:Row[]}).occurrences
    expect(fresh[0]?.id).toBe(initial[0]?.id)
    expect(fresh[0]?.revision).not.toBe(initial[0]?.revision)
    const accepted=await req(commit,body(fresh,[0,2]))
    expect(accepted.status).toBe(201)
    const receipt=await accepted.json() as {entries:{id:string;agendaId:string;status:string}[]}
    expect(receipt.entries.map(x=>x.status)).toEqual(['created','created'])
    const replay=await req(commit,body(fresh,[0,2]))
    expect(replay.status).toBe(200)
    expect(await replay.json()).toEqual({entries:receipt.entries.map(x=>({...x,status:'existing'}))})
    const agenda=workspace+'/agenda/'+receipt.entries[0]!.agendaId+'/google'
    expect((await req(agenda+'?mandateId=owner-office')).status).toBe(200)
    expect((await (await req(agenda)).json()).sync?.state).toBe('imported')
    expect((await req(agenda,{consent:true,meet:false})).status).toBe(409)
    const agendaRow=(await db.query('SELECT starts_at::double precision AS start,title FROM ayn_office.agenda_entries WHERE id=$1',
      [receipt.entries[0]!.agendaId])).rows
    expect(agendaRow).toEqual([{title:'first-event',start:Date.parse('2091-01-01T06:00:00Z')}])
    // Google moving the instance again (even assigning another event ID) must preserve
    // the first import and must not make the local agenda link eligible for outbound sync.
    currentFirst={...currentFirst,id:'shifted-instance-alias',etag:'"rev-post-accept"',
      start:time('2091-01-02T06:00:00Z'),end:time('2091-01-02T07:00:00Z')}
    const later=(await (await req(preview,window)).json() as {occurrences:Row[]}).occurrences
    expect(later[0]?.id).toBe(fresh[0]?.id)
    expect(later[0]?.revision).not.toBe(fresh[0]?.revision)
    const adopted=await req(commit,body(later,[0]))
    expect(adopted.status).toBe(200)
    expect(await adopted.json()).toEqual({entries:[{...receipt.entries[0],status:'existing'}]})
    expect((await db.query('SELECT starts_at::double precision AS start,title FROM ayn_office.agenda_entries WHERE id=$1',
      [receipt.entries[0]!.agendaId])).rows).toEqual(agendaRow)

    await db.exec('RESET ROLE')
    const history=await db.query('SELECT count(*)::int AS n FROM ayn_office.google_recurring_receipts')
    const audit=await db.query('SELECT count(*)::int AS n FROM ayn_office.agenda_audit')
    expect(history.rows).toEqual([{n:2}])
    expect(audit.rows).toEqual([{n:3}])
    expect(google.eventWrites).toEqual([])
  }finally{await db.close()}
},45_000)
