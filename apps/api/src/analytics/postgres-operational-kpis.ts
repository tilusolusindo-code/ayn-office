import type {OperationalKpiQuery} from '../../../../packages/contracts/src/operational-kpis'
import type {AccessIdentity} from '../access/identity'
import type {QueryClient,TransactionClient} from '../access/postgres-delegation'
import {scopePostgres} from '../postgres/request-scope'
import {postgresTeamPermissions} from '../team/scope'

type Relation={name:string;cols:string[];type?:'invoker'}
const definitions=[
  {id:'agenda',definition:'scheduled_office_agenda_starts_v1',source:'agenda_entries',
    needs:[{name:'agenda_entries',cols:['workspace_id','visibility','status','starts_at']}],
    sql:"FROM ayn_office.agenda_entries e WHERE e.workspace_id=a.workspace_id AND e.visibility='office' AND e.status='scheduled' AND e.starts_at>=$6 AND e.starts_at<$7"},
  {id:'tasks',definition:'visible_tasks_created_now_completed_v1',source:'team_tasks',
    needs:[{name:'team_tasks',cols:['assignee_mandate_id','status','created_at']}],
    sql:"FROM ayn_office.team_tasks t WHERE t.assignee_mandate_id IN (SELECT id FROM permitted) AND t.status='completed' AND t.created_at>=($6::bigint/1000) AND t.created_at<($7::bigint/1000)"},
  {id:'pora',definition:'completed_pora_event_starts_v1',source:'pora_events',
    needs:[{name:'pora_events',cols:['workspace_id','status','starts_at_ms']}],
    sql:"FROM ayn_office.pora_events e WHERE e.workspace_id=a.workspace_id AND e.status='completed' AND e.starts_at_ms>=$6 AND e.starts_at_ms<$7"},
  {id:'campaign',definition:'campaign_completions_by_occurrence_v1',source:'campaign_register_audit',
    needs:[{name:'campaign_register_audit',cols:['workspace_id','action','occurred_at_ms']},
      {name:'campaign_registers',cols:['workspace_id','id','event_id']}],
    sql:"FROM ayn_office.campaign_register_audit c WHERE c.workspace_id=a.workspace_id AND c.action='complete' AND c.occurred_at_ms>=$6 AND c.occurred_at_ms<$7"},
  {id:'finance',definition:'organization_office_posted_rows_by_posting_date_v1',source:'finance_posted_entries',
    needs:[{name:'finance_posted_entries',cols:['workspace_id','book_kind','event_id','posting_date'],type:'invoker'},
      {name:'finance_entries',cols:['workspace_id','book_kind','event_id','kind','occurred_on','paid_on','status']}],
    sql:"FROM ayn_office.finance_posted_entries f WHERE a.role='owner' AND f.workspace_id=a.workspace_id AND f.book_kind='organization' AND f.event_id IS NULL AND f.posting_date>=$8::date AND f.posting_date<$9::date"},
  {id:'secretariat',definition:'registered_letter_rows_by_letter_date_v1',source:'secretariat_letters',
    needs:[{name:'secretariat_letters',cols:['workspace_id','letter_date']}],
    sql:"FROM ayn_office.secretariat_letters l WHERE l.workspace_id=a.workspace_id AND l.letter_date>=to_char($8::date,'YYYY-MM-DD') AND l.letter_date<to_char($9::date,'YYYY-MM-DD')"},
] satisfies {id:string;definition:string;source:string;needs:Relation[];sql:string}[]
const allNeeds=definitions.flatMap(d=>d.needs.map(n=>({...n,metric:d.id})))
const office="a.workspace_id=$5 AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL"
const division="a.workspace_id=$5 AND a.role='division_lead' AND a.event_id IS NOT NULL AND a.division_id IS NOT NULL"
const capabilitySql=(scope:string)=>postgresTeamPermissions+`
  , requirements AS (
    SELECT * FROM jsonb_to_recordset($6::jsonb) AS wanted(metric text, name text, cols text[], type text)
  ), ready AS (
    SELECT r.metric, bool_and(coalesce(c.oid IS NOT NULL AND
      (CASE WHEN r.type='invoker' THEN c.relkind='v' AND 'security_invoker=true'=ANY(c.reloptions)
        ELSE c.relkind IN ('r','p') AND row_security_active(c.oid)
          AND EXISTS (SELECT 1 FROM pg_policy pol WHERE pol.polrelid=c.oid AND pol.polpermissive
            AND pol.polcmd IN ('r','*') AND EXISTS (SELECT 1 FROM unnest(pol.polroles) g(grantee)
              WHERE CASE WHEN g.grantee=0 THEN true ELSE pg_has_role(g.grantee,'USAGE') END))
        END)
      AND NOT EXISTS (SELECT 1 FROM unnest(r.cols) needed
        LEFT JOIN pg_attribute x ON x.attrelid=c.oid AND x.attname=needed AND x.attnum>0 AND NOT x.attisdropped
        WHERE x.attnum IS NULL OR NOT has_column_privilege(c.oid,x.attnum,'SELECT')),false)) AS allowed
    FROM requirements r
    LEFT JOIN pg_class c ON c.oid=to_regclass('ayn_office.'||r.name)
    GROUP BY r.metric
  )
  SELECT a.role,(SELECT jsonb_object_agg(metric,allowed) FROM ready) AS ready
  FROM actor a WHERE ${scope}`
const wib=(day:string)=>Date.parse(day+'T00:00:00+07:00')

/** Single observation statement for eligible source counts. Scope/capability check
 * omits inaccessible or absent readers, never translating those sources into zero. */
export async function postgresOperationalKpis(database:QueryClient&TransactionClient,
  actor:{identity:AccessIdentity;idHash:string;sessionToken:string},workspace:string,q:OperationalKpiQuery,at:number,mode:'office'|'division'='office') {
  const scope=mode==='office'?office:division
  const selected=mode==='office'?definitions:definitions.filter(d=>d.id==='tasks')
  const params=[actor.idHash,actor.identity.subject,actor.identity.email,q.mandateId,workspace]
  const db=scopePostgres(database,actor.identity.subject,actor.sessionToken,q.mandateId)
  return db.transaction(async tx=>{
    const {rows:[c]}=await tx.query<{role:'owner'|'assistant'|'division_lead';ready:Record<string,boolean>}>(
      capabilitySql(scope),[...params,JSON.stringify(mode==='office'?allNeeds:allNeeds.filter(n=>n.metric==='tasks'))])
    if(!c)return null
    const allowed=selected.filter(d=>(d.id!=='finance'||c.role==='owner')&&c.ready[d.id])
    // Ensure parameters are typed even when one or more readers are unavailable.
    const projections=allowed.map(d=>`(SELECT count(*)::int ${d.sql}) AS ${d.id}`)
    const query=postgresTeamPermissions+`, boundaries AS (
      SELECT $6::bigint,$7::bigint,$8::date,$9::date
    ) SELECT a.role${projections.length?', '+projections.join(', '):''} FROM actor a CROSS JOIN boundaries WHERE ${scope}`
    const {rows:[counts]}=await tx.query<Record<string,number|string>>(query,
      [...params,wib(q.from),wib(q.toExclusive),q.from,q.toExclusive])
    if(!counts || counts.role!==c.role)return null
    return {
      timezone:'Asia/Jakarta',observedAt:new Date(at).toISOString(),from:q.from,toExclusive:q.toExclusive,
      mandateScope:mode==='office'?'office_workspace_with_source_permissions':'selected_event_division_task_assignments',history:'not_attested_and_no_snapshot',
      rollup:'independent_counts_do_not_sum',
      metrics:selected.map(({id,definition,source})=>{
        const value=counts[id]
        if(id==='finance'&&c.role!=='owner')return {id,definition,source,value:null,state:'restricted',coverage:'not_measured'}
        return typeof value==='number'?{id,definition,source,value,state:'observed',coverage:'all_current_matching_rows_visible_to_mandate'}
          :{id,definition,source,value:null,state:'unavailable',coverage:'not_measured'}
      }),
    }
  })
}
