import {runtimeCampaignId,runtimeCampaignWorkspace} from '../../../../packages/contracts/src/campaign-runtime'
import {runtimeCampaignReconciliationQuery,runtimeCampaignReconciliationResponse}
  from '../../../../packages/contracts/src/campaign-reconciliation-runtime'
import {delegationId} from '../../../../packages/contracts/src/delegation'
import type {QueryClient} from '../access/postgres-delegation'

const statement=`
  WITH visible AS (
    SELECT c.workspace_id,c.id,statement_timestamp() AS observed_at,
      floor(extract(epoch from statement_timestamp())*1000)::bigint AS observed_ms
    FROM ayn_office.campaign_registers c
    WHERE c.workspace_id=$1 AND c.id=$2::uuid AND EXISTS(
      SELECT 1 FROM ayn_office.staging_campaign_actor(c.workspace_id,c.event_id) a
      JOIN ayn_office.identities i ON i.subject=a.subject AND i.email=$4
      WHERE a.mandate_id=$3
    )
  ), cohort AS (
    SELECT p.id,p.kind,p.starts_ms,p.ends_ms,terminal.occurred_at_ms,
      CASE
        WHEN initial.entry_id IS NULL OR initial.action<>'create' OR initial.recorded_at>c.observed_at
          OR (terminal.entry_id IS NOT NULL AND
            (terminal.recorded_at<initial.recorded_at OR terminal.recorded_at>c.observed_at))
          THEN 'inconsistent'
        WHEN terminal.entry_id IS NULL THEN 'open'
        WHEN terminal.action='cancel' AND terminal.occurred_at_ms IS NULL THEN 'cancelled'
        WHEN terminal.action='complete' AND terminal.occurred_at_ms BETWEEN 946684800000 AND c.observed_ms
          THEN 'completed'
        ELSE 'inconsistent'
      END AS state
    FROM visible c JOIN ayn_office.campaign_register_plans p
      ON p.workspace_id=c.workspace_id AND p.campaign_id=c.id
    LEFT JOIN ayn_office.campaign_register_audit initial
      ON initial.workspace_id=p.workspace_id AND initial.campaign_id=p.campaign_id AND initial.entry_id=p.id
      AND initial.version=1
    LEFT JOIN ayn_office.campaign_register_audit terminal
      ON terminal.workspace_id=p.workspace_id AND terminal.campaign_id=p.campaign_id AND terminal.entry_id=p.id
      AND terminal.version=2
    WHERE p.starts_ms>=$5 AND p.starts_ms<$6 AND ($7::text IS NULL OR p.kind=$7)
  ), counts AS (
    SELECT count(*)::double precision AS scheduled,
      count(*) FILTER(WHERE state='open')::double precision AS open,
      count(*) FILTER(WHERE state='completed')::double precision AS completed,
      count(*) FILTER(WHERE state='cancelled')::double precision AS cancelled,
      count(*) FILTER(WHERE state='inconsistent')::double precision AS inconsistent FROM cohort
  )
  SELECT counts.*, c.observed_ms::double precision,(
    SELECT jsonb_build_object('entry_id',id,'kind',kind,'state',state,'starts_ms',starts_ms,'ends_ms',ends_ms,
      'actual_ms',CASE WHEN state='completed' THEN occurred_at_ms END)
    FROM cohort WHERE id=$8::uuid
  ) AS source FROM visible c CROSS JOIN counts`

type Source={entry_id:string;kind:string;state:string;starts_ms:number;ends_ms:number;actual_ms:number|null}
type Row={scheduled:number;open:number;completed:number;cancelled:number;inconsistent:number;observed_ms:number;source:Source|null}
const iso=(ms:number)=>new Date(ms).toISOString()
const wib=(day:string)=>Date.parse(day+'T00:00:00+07:00')

/** Read-only native register reconciliation. The caller supplies scopePostgres;
 * the SELECT also checks the selected mandate and uses native source RLS/grants.
 */
export async function postgresCampaignReconciliation(db:QueryClient,
  scope:{workspace:string;campaignId:string;mandateId:string;email:string},input:unknown) {
  const q=runtimeCampaignReconciliationQuery.safeParse(input)
  if(!q.success)return {status:'invalid_request'} as const
  if(!runtimeCampaignWorkspace.safeParse(scope.workspace).success||!runtimeCampaignId.safeParse(scope.campaignId).success||
    !delegationId.safeParse(scope.mandateId).success)return {status:'not_found'} as const
  const {from,toExclusive,kind,entryId}=q.data
  const {rows:[row]}=await db.query<Row>(statement,[
    scope.workspace,scope.campaignId,scope.mandateId,scope.email,wib(from),wib(toExclusive),kind??null,entryId??null,
  ])
  if(!row||(entryId&&!row.source))return {status:'not_found'} as const
  const {source,observed_ms,...counts}=row
  const data=runtimeCampaignReconciliationResponse.parse({
    campaignId:scope.campaignId,timezone:'Asia/Jakarta',basis:'planned_start',scope:'current_matching_register_entries',
    observedAt:iso(observed_ms),period:{from,toExclusive},
    dataQuality:counts.inconsistent?'inconsistent_sources':'classified',counts,
    source:source?{entryId:source.entry_id,kind:source.kind,state:source.state,
      plannedAt:iso(source.starts_ms),plannedEndsAt:iso(source.ends_ms),
      actualAt:source.actual_ms===null?null:iso(source.actual_ms)}:null,
  })
  return {status:'ok',data} as const
}
