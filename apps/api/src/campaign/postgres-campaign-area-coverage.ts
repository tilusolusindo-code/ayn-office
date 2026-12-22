import {
  runtimeCampaignAreaCoverage,runtimeCampaignAreaCoverageQuery,
} from '../../../../packages/contracts/src/campaign-area-coverage'
import { poraLocationId,poraLocations } from '../../../../packages/contracts/src/pora-gis'
import type { AccessIdentity } from '../access/identity'
import type { TransactionClient } from '../access/postgres-delegation'
import { scopePostgres } from '../postgres/request-scope'
import { postgresCampaignReconciliation } from './postgres-campaign-reconciliation'

type Focus={workspace:string;campaignId:string;mandateId:string;identity:AccessIdentity;sessionToken:string}
type Count={location_id:string;total:number}
type PlanCount=Count & {completed:number}
type ActualCount={completedEntries:number;fromPlansOutsidePeriod:number;inconsistentEntries:number}
type Row={role:string;evidence_size:number;shared:number;catalog:Count[];plan_size:number;plan_shared:number;plan_catalog:PlanCount[]}
const wib=(day:string)=>Date.parse(day+'T00:00:00+07:00')
const authorizedCampaign=`
    SELECT c.workspace_id,c.id,c.event_id,a.role FROM ayn_office.campaign_registers c
    JOIN LATERAL ayn_office.staging_campaign_actor(c.workspace_id,c.event_id) a ON true
    JOIN ayn_office.identities i ON i.subject=a.subject AND i.email=$4
    WHERE c.workspace_id=$1 AND c.id=$2::uuid AND a.mandate_id=$3`
const sql=`
  WITH selected AS (${authorizedCampaign}), completed AS (
    SELECT p.workspace_id,p.campaign_id,p.id,s.event_id
    FROM selected s JOIN ayn_office.campaign_register_plans p ON p.workspace_id=s.workspace_id AND p.campaign_id=s.id
    JOIN ayn_office.campaign_register_audit initial
      ON initial.workspace_id=p.workspace_id AND initial.campaign_id=p.campaign_id AND initial.entry_id=p.id
      AND initial.version=1 AND initial.action='create'
    JOIN ayn_office.campaign_register_audit terminal
      ON terminal.workspace_id=p.workspace_id AND terminal.campaign_id=p.campaign_id AND terminal.entry_id=p.id
      AND terminal.version=2 AND terminal.action='complete'
      AND terminal.occurred_at_ms BETWEEN 946684800000 AND $9::bigint
      AND terminal.recorded_at>=initial.recorded_at AND date_trunc('milliseconds',terminal.recorded_at)<=$8::timestamptz
    WHERE s.role IN ('owner','assistant') AND p.starts_ms>=$5 AND p.starts_ms<$6
      AND ($7::text IS NULL OR p.kind=$7)
  ), open_plans AS (
    SELECT p.workspace_id,p.campaign_id,p.id,s.event_id
    FROM selected s JOIN ayn_office.campaign_register_plans p ON p.workspace_id=s.workspace_id AND p.campaign_id=s.id
    JOIN ayn_office.campaign_register_audit initial
      ON initial.workspace_id=p.workspace_id AND initial.campaign_id=p.campaign_id AND initial.entry_id=p.id
      AND initial.version=1 AND initial.action='create' AND date_trunc('milliseconds',initial.recorded_at)<=$8::timestamptz
    LEFT JOIN ayn_office.campaign_register_audit terminal
      ON terminal.workspace_id=p.workspace_id AND terminal.campaign_id=p.campaign_id AND terminal.entry_id=p.id
      AND terminal.version=2
    WHERE s.role IN ('owner','assistant') AND $10::text='yes' AND terminal.entry_id IS NULL AND p.starts_ms>=$5 AND p.starts_ms<$6
      AND ($7::text IS NULL OR p.kind=$7)
  ), comparable_plans AS (
    SELECT *,true AS completed FROM completed UNION ALL SELECT *,false AS completed FROM open_plans
  ), projected AS (
    SELECT g.id AS agenda_id,g.synthetic_location_id AS location_id,
      p.completed,count(g.id) OVER(PARTITION BY g.id) AS plan_uses,
      count(g.id) FILTER(WHERE p.completed) OVER(PARTITION BY g.id) AS uses
    FROM comparable_plans p
    LEFT JOIN ayn_office.campaign_register_source_links l
      ON l.workspace_id=p.workspace_id AND l.campaign_id=p.campaign_id AND l.entry_id=p.id AND l.source_kind='agenda'
      AND ayn_office.staging_campaign_source_visible(p.workspace_id,p.event_id,l.source_kind,l.agenda_id)
    LEFT JOIN ayn_office.agenda_entries g ON g.workspace_id=p.workspace_id AND g.id=l.agenda_id
      AND g.visibility='office' AND g.status='scheduled'
      AND g.synthetic_location_id IN ('arena-utara','balai-utara','taman-selatan')
  )
  SELECT s.role,(SELECT count(*)::double precision FROM projected WHERE completed) AS evidence_size,
    (SELECT count(*)::double precision FROM projected WHERE completed AND agenda_id IS NOT NULL AND uses>1) AS shared,
    coalesce((
      SELECT jsonb_agg(to_jsonb(area) ORDER BY area.location_id) FROM (
        SELECT location_id,count(*)::double precision AS total
        FROM projected WHERE completed AND agenda_id IS NOT NULL AND uses=1 GROUP BY location_id
      ) area
    ),'[]'::jsonb) AS catalog,
    (SELECT count(*)::double precision FROM projected) AS plan_size,
    (SELECT count(*)::double precision FROM projected WHERE agenda_id IS NOT NULL AND plan_uses>1) AS plan_shared,
    coalesce((
      SELECT jsonb_agg(to_jsonb(area) ORDER BY area.location_id) FROM (
        SELECT location_id,count(*)::double precision AS total,count(*) FILTER(WHERE completed)::double precision AS completed
        FROM projected WHERE agenda_id IS NOT NULL AND plan_uses=1 GROUP BY location_id
      ) area
    ),'[]'::jsonb) AS plan_catalog FROM selected s
`

/** The occurrence cohort intentionally does not depend on the plan start,
 * an Agenda link, location, or the reported evidence-code label. No evidence
 * submission currently attests an independent visit. */
const actualSql=`
  WITH selected AS (${authorizedCampaign}), matched AS (
    SELECT p.id,p.starts_ms >= $5 AND p.starts_ms < $6 AS planned_here,
      coalesce(initial.action='create' AND date_trunc('milliseconds',initial.recorded_at)<=$8::timestamptz
        AND terminal.recorded_at>=initial.recorded_at
        AND date_trunc('milliseconds',terminal.recorded_at)<=$8::timestamptz
        AND terminal.occurred_at_ms BETWEEN 946684800000 AND $9::bigint,false) AS consistent
    FROM selected s JOIN ayn_office.campaign_register_plans p
      ON p.workspace_id=s.workspace_id AND p.campaign_id=s.id
    JOIN ayn_office.campaign_register_audit terminal
      ON terminal.workspace_id=p.workspace_id AND terminal.campaign_id=p.campaign_id AND terminal.entry_id=p.id
      AND terminal.version=2 AND terminal.action='complete'
    LEFT JOIN ayn_office.campaign_register_audit initial
      ON initial.workspace_id=p.workspace_id AND initial.campaign_id=p.campaign_id AND initial.entry_id=p.id
      AND initial.version=1
    WHERE s.role IN ('owner','assistant') AND terminal.occurred_at_ms >= $5 AND terminal.occurred_at_ms < $6
      AND ($7::text IS NULL OR p.kind=$7)
  ), counted AS (
    SELECT count(DISTINCT id) FILTER(WHERE consistent)::double precision AS "completedEntries",
      count(DISTINCT id) FILTER(WHERE consistent AND NOT planned_here)::double precision AS "fromPlansOutsidePeriod",
      count(DISTINCT id) FILTER(WHERE NOT consistent)::double precision AS "inconsistentEntries" FROM matched
  )
  SELECT counted.* FROM selected s CROSS JOIN counted WHERE s.role IN ('owner','assistant')
`

function comparePlannedAreas(row:Row,eligible:number) {
  const counts={north:{plannedEntries:0,completedEntries:0},south:{plannedEntries:0,completedEntries:0}}
  for(const raw of row.plan_catalog){
    const id=poraLocationId.parse(raw.location_id)
    if(!Number.isSafeInteger(raw.total)||raw.total<=0||!Number.isSafeInteger(raw.completed)||
      raw.completed<0||raw.completed>raw.total)throw new Error('Invalid comparable plan evidence')
    const cell=counts[poraLocations[id].region]
    cell.plannedEntries+=raw.total
    cell.completedEntries+=raw.completed
  }
  const areas=(['north','south'] as const).map(area=>({area,...counts[area]})).filter(area=>area.plannedEntries>0)
  const mappedPlanEntries=areas.reduce((total,area)=>total+area.plannedEntries,0)
  const base={metric:'completed_register_entries_by_current_planned_area',eligiblePlanEntries:eligible,
    mappedPlanEntries,sharedPlanEntries:row.plan_shared,unmappedPlanEntries:eligible-mappedPlanEntries-row.plan_shared}
  const unavailablePlannedAreaComparison={plannedAreas:null,areasWithCompletion:null,areasWithoutCompletion:null,areas:null}
  if(!eligible)return {...base,status:'no_eligible_plans',...unavailablePlannedAreaComparison}
  if(base.unmappedPlanEntries||base.sharedPlanEntries)return {...base,status:'incomplete',...unavailablePlannedAreaComparison}
  const areasWithCompletion=areas.filter(area=>area.completedEntries>0).length
  return {...base,status:'known',plannedAreas:areas.length,areasWithCompletion,
    areasWithoutCompletion:areas.length-areasWithCompletion,areas}
}

/** Current linked catalog coverage, not historic geography or verified visits.
 * The raw native DB stays in one repeatable, read-only scoped transaction. */
export async function postgresCampaignAreaCoverage(db:TransactionClient,scope:Focus,input:unknown) {
  const q=runtimeCampaignAreaCoverageQuery.safeParse(input)
  if(!q.success)return {status:'invalid_request'} as const
  const {workspace,campaignId,mandateId,identity,sessionToken}=scope
  const {from,toExclusive,kind,includePlanComparison,includeRegisterEvidence}=q.data
  return db.transaction(async tx=>{
    await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY')
    const caller=scopePostgres({query:tx.query.bind(tx),transaction:operation=>operation(tx)},identity.subject,sessionToken,mandateId)
    return caller.transaction(async client=>{
      const reconciled=await postgresCampaignReconciliation(client,{workspace,campaignId,mandateId,email:identity.email},{from,toExclusive,kind})
      if(reconciled.status!=='ok')return reconciled
      const {observedAt,counts}=reconciled.data
      const {completed:completedEntries,inconsistent,open}=counts
      const scopeParams=[workspace,campaignId,mandateId,identity.email,wib(from),wib(toExclusive),
        kind??null,observedAt,Date.parse(observedAt)]
      const {rows:[row]}=await client.query<Row>(sql,[...scopeParams,includePlanComparison??null])
      if(!row)return {status:'not_found'} as const
      const officeScope=row.role==='owner'||row.role==='assistant'
      const actual=includeRegisterEvidence==='yes'&&officeScope
        ?(await client.query<ActualCount>(actualSql,scopeParams)).rows[0]:undefined
      if(includeRegisterEvidence==='yes'&&officeScope&&!actual)return {status:'not_found'} as const
      const registerEvidence=actual ? {
        plannedStart:{basis:'planned_start_wib',...counts},
        actualOccurrence:{basis:'recorded_completion_actual_wib',...actual},
        verifiedVisits:{basis:'no_independent_visit_evidence',entries:null},
      }:null
      const base={
        campaignId:campaignId.toLowerCase(),timezone:'Asia/Jakarta',basis:'completed_entries_by_planned_start',
        metric:'current_linked_campaign_activity',source:'explicit_current_office_agenda_catalog',locationCatalog:'synthetic',
        observedAt,period:{from,toExclusive},kind:kind??null,completedEntries,
        limitations:['current_mutable_agenda_location_not_historical_proof','no_inference_from_tasks_or_pora',
          'not_verified_visits_or_electoral_metrics'],
      } as const
      const canCompare=includePlanComparison==='yes'&&officeScope&&
        !inconsistent&&row.evidence_size===completedEntries&&row.plan_size===completedEntries+open
      const plannedAreaComparison=canCompare?comparePlannedAreas(row,completedEntries+open):null
      const finish=(state:string,counts:{
        attributedEntries:number|null;unattributedEntries:number|null;sharedSourceEntries:number|null
        cells:{area:'north'|'south';count:number|null}[]|null
      })=>({status:'ok',data:runtimeCampaignAreaCoverage.parse({...base,...counts,state,...(includePlanComparison==='yes'?{plannedAreaComparison}:{}),
        ...(includeRegisterEvidence==='yes'?{registerEvidence}:{})})} as const)
      const withheld={attributedEntries:null,unattributedEntries:null,sharedSourceEntries:null,cells:null}
      if(!officeScope)return finish('location_scope_unavailable',withheld)
      if(inconsistent>0||row.evidence_size!==completedEntries)return finish('register_evidence_inconsistent',withheld)
      if(!completedEntries)return finish('no_completed_entries',{attributedEntries:0,unattributedEntries:0,sharedSourceEntries:0,cells:null})
      const region={north:0,south:0}
      for(const raw of row.catalog){
        const id=poraLocationId.parse(raw.location_id)
        if(!Number.isSafeInteger(raw.total)||raw.total<=0)throw new Error('Invalid current catalog evidence')
        region[poraLocations[id].region]+=raw.total
      }
      const attributedEntries=region.north+region.south
      const unattributedEntries=completedEntries-attributedEntries
      const stats={attributedEntries,unattributedEntries,sharedSourceEntries:row.shared}
      if(!attributedEntries)return finish('no_attributable_links',{...stats,cells:null})
      return finish(unattributedEntries?'partially_attributable':'current_links_complete',{
        ...stats,cells:(
          ['north','south'] as const
        ).map(area=>({area,count:region[area]===0&&unattributedEntries?null:region[area]})),
      })
    })
  })
}
