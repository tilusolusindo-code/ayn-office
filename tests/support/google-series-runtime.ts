import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {sessionCookie} from '../../apps/api/src/access/auth'
import {hashToken} from '../../apps/api/src/access/repository'
import {googleTokenVault} from '../../apps/api/src/google/crypto'
import {createPostgresStaging} from '../../apps/api/src/postgres-staging'
import {googleFixture,ownedCalendar} from './google'

/**
 * Disposable loopback runtime for the Calendar series UI: fresh PGlite, the restricted staging role,
 * the real native Google routes and a synthetic provider. No port, Worker mount, Google account,
 * credential or network is involved; the browser is bridged to `worker.fetch` in-process.
 */
export const seriesCalendar={...ownedCalendar,id:'fixture-series-ui@group.calendar.google.com'}
export const dayWindow={from:'2090-12-27',to:'2091-01-05'}
const daySeries='ui-day-series', timedSeries='ui-timed-series'

export type SeriesState={
  dayTitle:string;dayEtag:string;truncate:boolean;discoveryMore:boolean;empty:boolean;instanceReads:number;timezone:string
}

export async function openGoogleSeriesRuntime(origin:string,options:{features:boolean}={features:true}){
  const db=new PGlite()
  const google=googleFixture(origin,'owner','owner@example.invalid',seriesCalendar)
  const now=Math.floor(Date.now()/1000),expiry=now+86_400,token='a'.repeat(64)
  const state:SeriesState={dayTitle:'Rapat rutin seharian',dayEtag:'"day-1"',truncate:false,discoveryMore:false,empty:false,instanceReads:0,timezone:'Asia/Jakarta'}
  const day=(id:string,original:string,start:string,end:string,status='confirmed')=>({
    id,summary:'Kejadian '+id,etag:id==='ui-day-1'?state.dayEtag:'"fixed"',status,visibility:'default',
    recurringEventId:daySeries,originalStartTime:{date:original},start:{date:start},end:{date:end},
  })
  const timed=(id:string,start:string,end:string)=>({
    id,summary:'Briefing rutin',etag:'"timed-1"',status:'confirmed',visibility:'default',
    recurringEventId:timedSeries,originalStartTime:{dateTime:start},start:{dateTime:start},end:{dateTime:end},
  })
  const dayItems=()=>[
    {...day('ui-day-1','2090-12-28','2090-12-28','2090-12-29'),summary:state.dayTitle},
    day('ui-day-2','2090-12-31','2090-12-31','2091-01-02'),
    {...day('ui-day-3','2091-01-03','2091-01-03','2091-01-04','cancelled'),summary:'Jangan tampilkan'},
  ]
  const timedItems=()=>[
    timed('ui-timed-1','2090-12-29T06:00:00Z','2090-12-29T07:00:00Z'),
    timed('ui-timed-2','2090-12-30T06:00:00Z','2090-12-30T07:30:00Z'),
  ]
  const provider:typeof fetch=async(input,init)=>{
    const url=new URL(input instanceof Request?input.url:String(input))
    const collection='/calendar/v3/calendars/'+encodeURIComponent(seriesCalendar.id)+'/events'
    if(url.origin==='https://www.googleapis.com'&&url.pathname.startsWith(collection)){
      if(url.pathname===collection&&url.searchParams.get('singleEvents')==='true'){
        if(state.empty)return Response.json({items:[]})
        // A second page that still has a token makes discovery report `complete:false`.
        if(url.searchParams.has('pageToken'))return Response.json({items:[],nextPageToken:'more-series-2'})
        return Response.json({items:[dayItems()[0],dayItems()[1],timedItems()[0]],
          ...(state.discoveryMore?{nextPageToken:'more-series'}:{})})
      }
      if(url.pathname===collection+'/'+daySeries)return Response.json({id:daySeries,summary:state.dayTitle,status:'confirmed',
        start:{date:'2090-12-28'},end:{date:'2090-12-29'},recurrence:['RRULE:FREQ=DAILY']})
      if(url.pathname===collection+'/'+timedSeries)return Response.json({id:timedSeries,summary:'Briefing rutin',status:'confirmed',
        start:{dateTime:'2090-12-29T06:00:00Z'},end:{dateTime:'2090-12-29T07:00:00Z'},recurrence:['RRULE:FREQ=DAILY']})
      for(const [series,items] of [[daySeries,dayItems],[timedSeries,timedItems]] as const){
        if(url.pathname===collection+'/'+series+'/instances'){
          if(!url.searchParams.has('pageToken'))state.instanceReads+=1
          return Response.json(url.searchParams.has('pageToken')
            ?{items:[],...(state.truncate?{nextPageToken:'still-more'}:{})}
            :{items:items(),...(state.truncate?{nextPageToken:'fixture-next'}:{})})
        }
      }
    }
    if(url.origin==='https://www.googleapis.com'&&url.pathname.endsWith('/calendarList/'+encodeURIComponent(seriesCalendar.id)))
      return Response.json({id:seriesCalendar.id,summary:seriesCalendar.name,timeZone:state.timezone,accessRole:'owner'})
    return google.provider(input,init)
  }
  const env={...google.bindings,APP_MODE:'development',ACCESS_TEAM_DOMAIN:'fixture.cloudflareaccess.com',
    ACCESS_AUDIENCE:'a'.repeat(64),AYN_HYPERDRIVE:{connectionString:'fixture-only'},GOOGLE_ALLOWED_CALENDAR_ID:seriesCalendar.id}
  for(const name of ['0001_iam_foundation','0003_iam_lifecycle','0005_agenda','0006_google_oauth',
    '0007_agenda_google_outbox','0008_google_reconciliation','0009_staging_iam_agenda_role',
    '0010_staging_google_role','0022_staging_request_scope','0037_agenda_catalog_location',
    'proposals/google_all_day_permanent','proposals/google_recurring_permanent']){
    await db.exec(await readFile(new URL('../../database/postgres/'+name+'.sql',import.meta.url),'utf8'))
  }
  await db.exec(`INSERT INTO ayn_office.workspaces VALUES ('office','Synthetic');
    INSERT INTO ayn_office.identities VALUES ('owner','owner@example.invalid',1);
    INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,starts_at,expires_at)
      VALUES('owner-office','owner','office','owner',1,${expiry});`)
  await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES($1,$2,1,$3)',
    [await hashToken(token),'owner',expiry])
  const sealed=await (await googleTokenVault(env.GOOGLE_TOKEN_KEY)).seal('synthetic-refresh-series',['google-refresh','owner','office'])
  await db.query(`INSERT INTO ayn_office.google_calendar_connections(subject,workspace_id,google_subject,google_email,
    refresh_sealed,calendar_id,calendar_name,calendar_timezone,created_at)
    VALUES('owner','office','google-owner','owner@example.invalid',$1,$2,'Kalender Sintetis','Asia/Jakarta',1)`,[sealed,seriesCalendar.id])
  await db.exec('SET ROLE ayn_staging_iam_agenda')
  const verify=async(header:string|undefined)=>header==='fixture-owner'
    ?{subject:'owner',email:'owner@example.invalid',expiresAt:expiry}:undefined
  const connect=()=>({query:db.query.bind(db),transaction:db.transaction.bind(db),close:async()=>{}})
  const worker=createPostgresStaging(verify,connect,provider,undefined,'development',options.features
    ?{googleRecurringDayImports:true,googleAllDayImports:true,googleRecurringImports:true}:undefined)
  return {
    db,state,expiry,
    /** Forward a browser request to the real native runtime as the synthetic owner. */
    async forward(url:URL,method:string,headers:Record<string,string>,body:string|null,signedIn=true){
      return worker.fetch(new Request(url,{method,body:body??undefined,headers:{
        ...(headers.origin?{Origin:headers.origin}:{}),
        ...(headers['content-type']?{'Content-Type':headers['content-type']}:{}),
        'Cf-Access-Jwt-Assertion':signedIn?'fixture-owner':'',Cookie:sessionCookie+'='+(signedIn?token:'x'.repeat(64)),
      }}),env)
    },
    async dispose(){await db.exec('RESET ROLE').catch(()=>undefined);await db.close()},
  }
}
