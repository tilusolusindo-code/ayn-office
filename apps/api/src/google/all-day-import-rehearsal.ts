import {workspaceId} from '@ayn/contracts'
import {
  googleDayCandidatePage,googleDayCandidateQuery,googleDayEntry,googleDayImportCommand,
  googleDayOfficePage,googleDayOfficeQuery,
} from '../../../../packages/contracts/src/google-all-day-import'
import {Hono} from 'hono'
import {bodyLimit} from 'hono/body-limit'
import {accessIdentityAuth,sameOrigin,sessionId} from '../access/auth'
import type {AccessEnv,AccessVerifier} from '../access/auth'
import type {QueryClient,TransactionClient} from '../access/postgres-delegation'
import {scopePostgres} from '../postgres/request-scope'
import {validGoogleCalendarPin} from './calendar-pin'

const base='/api/v1/workspaces/:workspaceId/integrations/google/all-day'
const columns='id::text,title,"startDate","endDateExclusive"'
type Entry={id:string;title:string;startDate:string;endDateExclusive:string}
type Candidate=Entry & {revision:string}
type RouteEnv=AccessEnv & {Variables:{actor:{workspace:string;email:string;subject:string;token:string}}}

// Kept out of index.ts, Worker manifests and the migration ledger. Requires a dedicated
// disposable database login with the rehearsal role alone, never staging credentials.
export function googleAllDayImportRehearsal(verify:AccessVerifier,database:(env:AccessEnv['Bindings'])=>QueryClient & TransactionClient,calendarPin:(env:AccessEnv['Bindings'])=>string|undefined){
  const routes=new Hono<RouteEnv>()
  const {session}=accessIdentityAuth(verify)
  routes.onError((_error,c)=>c.json({error:{code:'unavailable'}},503,{'Cache-Control':'no-store'}))
  routes.use(base+'/*',async(c,next)=>{
    c.header('Cache-Control','no-store')
    const request=new URL(c.req.url)
    if(c.env.APP_MODE!=='development'||request.protocol!=='http:'
      || !['localhost','127.0.0.1','[::1]'].includes(request.hostname) || !validGoogleCalendarPin(calendarPin(c.env)))
      return c.json({error:{code:'not_found'}},404)
    if(c.req.method==='POST'&&!sameOrigin(c))return c.json({error:{code:'forbidden'}},403)
    const auth=await session(c)
    const token=sessionId(c)
    if(!auth||!token)return c.json({error:{code:'unauthorized'}},401)
    const workspace=workspaceId.safeParse(c.req.param('workspaceId'))
    if(!workspace.success)return c.json({error:{code:'invalid_request'}},400)
    c.set('actor',{workspace:workspace.data,email:auth.identity.email,subject:auth.identity.subject,token})
    await next()
  })
  const getParams=(url:string)=>{
    const p=new URL(url).searchParams
    return p.size===new Set(p.keys()).size ? Object.fromEntries(p) : null
  }
  routes.get(base+'/candidates',async c=>{
    const filter=googleDayCandidateQuery.safeParse(getParams(c.req.url))
    if(!filter.success)return c.json({error:{code:'invalid_request'}},400)
    const {workspace,email,subject,token}=c.var.actor
    const result=await scopePostgres(database(c.env),subject,token,filter.data.mandateId).query<{permitted:boolean;rows:Candidate[]}>(
      `SELECT ayn_office.google_all_day_has_access($1,$2) AS permitted,
      COALESCE((SELECT jsonb_agg(to_jsonb(q) ORDER BY q."startDate",q.id)
        FROM (SELECT ${columns},revision::text FROM ayn_office.google_all_day_read_candidates($1,$2,$3)) q),'[]') AS rows`,
      [workspace,email,calendarPin(c.env)??null])
    const row=result.rows[0]
    if(!row?.permitted)return c.json({error:{code:'not_found'}},404)
    return c.json(googleDayCandidatePage.parse({entries:row.rows.slice(0,40),truncated:row.rows.length>40}))
  })
  routes.get(base+'/imports',async c=>{
    const filter=googleDayOfficeQuery.safeParse(getParams(c.req.url))
    if(!filter.success)return c.json({error:{code:'invalid_request'}},400)
    const {workspace,email,subject,token}=c.var.actor
    const {mandateId,startDate,endDateExclusive}=filter.data
    const result=await scopePostgres(database(c.env),subject,token,mandateId).query<{permitted:boolean;rows:Entry[]}>(
      `SELECT ayn_office.google_all_day_has_access($1,$2) AS permitted,
      COALESCE((SELECT jsonb_agg(to_jsonb(q) ORDER BY q."startDate",q.id)
        FROM (SELECT ${columns} FROM ayn_office.google_all_day_read_office($1,$2,$3::date,$4::date)) q),'[]') AS rows`,
      [workspace,email,startDate,endDateExclusive])
    const row=result.rows[0]
    if(!row?.permitted)return c.json({error:{code:'not_found'}},404)
    return c.json(googleDayOfficePage.parse({entries:row.rows.slice(0,50),truncated:row.rows.length>50}))
  })
  routes.post(base+'/imports',bodyLimit({maxSize:2048,onError:c=>c.json({error:{code:'invalid_request'}},413)}),async c=>{
    if(c.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase()!=='application/json')
      return c.json({error:{code:'invalid_request'}},415)
    const accepted=googleDayImportCommand.safeParse(await c.req.json().catch(()=>null))
    if(!accepted.success)return c.json({error:{code:'invalid_request'}},400)
    const {workspace,email,subject,token}=c.var.actor
    const {mandateId,candidateId,revision}=accepted.data
    // Parse inside the transaction so a broken response shape does not commit an unseen event.
    const result=await scopePostgres(database(c.env),subject,token,mandateId).transaction(async tx=>{
      const {rows:[row]}=await tx.query<Entry & {result:'created'|'existing'|'conflict'}>(
        `SELECT result,${columns} FROM ayn_office.google_all_day_accept($1,$2,$3,$4::uuid,$5::uuid)`,
        [workspace,email,calendarPin(c.env)??null,candidateId,revision])
      if(!row)return {status:404} as const
      if(row.result==='conflict')return {status:409} as const
      if(row.result!=='created'&&row.result!=='existing')throw new Error('Unrecognized import result')
      return {status:row.result==='created'?201:200,entry:googleDayEntry.parse({
        id:row.id,title:row.title,startDate:row.startDate,endDateExclusive:row.endDateExclusive,
      })} as const
    })
    return 'entry' in result?c.json(result.entry,result.status):
      result.status===404?c.json({error:{code:'not_found'}},404):c.json({error:{code:'conflict'}},409)
  })
  return routes
}
