import {
  runtimeCampaignCommand,runtimeCampaignCreate,runtimeCampaignCreateDecision,runtimeCampaignDecision,
  runtimeCampaignId,runtimeCampaignRegisterPage,runtimeCampaignRegisterQuery,runtimeCampaignWorkspace,
} from '../../../../packages/contracts/src/campaign-runtime'
import type {QueryClient} from '../access/postgres-delegation'

const visible=`WITH campaign AS (
  SELECT c.workspace_id,c.id,c.event_id,c.name FROM ayn_office.campaign_registers c
  WHERE c.workspace_id=$1 AND c.id=$2::uuid
    AND EXISTS(SELECT 1 FROM ayn_office.staging_campaign_actor(c.workspace_id,c.event_id))
)`
const iso=(ms:number)=>new Date(ms).toISOString()
const wib=(date:string)=>Date.parse(date+'T00:00:00+07:00')
const capacity=20
const invalid={status:'invalid_request',version:null} as const
type RegisterRow={
  id:string;event_id:string;name:string
  entries:{id:string;kind:string;title:string;starts_ms:number;ends_ms:number;
    version:number;status:string;occurred_at_ms:number|null;evidence_code:string|null}[]
}
const scope=(workspace:string,campaign:string)=>
  runtimeCampaignWorkspace.safeParse(workspace).success&&runtimeCampaignId.safeParse(campaign).success

/** Native PostgreSQL repository. Supply only a trusted per-request scopePostgres
 * client bound to a verified identity and selected mandate. SQL independently
 * enforces scope; this repository mounts no HTTP paths and performs no migration.
 */
export function postgresCampaignRegister(db:QueryClient) {
  return {
    async create(workspace:string,input:unknown) {
      const command=runtimeCampaignCreate.safeParse(input)
      if(!command.success||!runtimeCampaignWorkspace.safeParse(workspace).success)return 'invalid_request' as const
      const {id,eventId,name}=command.data
      const row=(await db.query<{status:string}>(
        'SELECT ayn_office.staging_create_campaign($1,$2::uuid,$3,$4) AS status',[workspace,id,eventId,name],
      )).rows[0]
      return runtimeCampaignCreateDecision.parse(row?.status)
    },
    async command(workspace:string,campaign:string,input:unknown) {
      const command=runtimeCampaignCommand.safeParse(input)
      if(!command.success||!scope(workspace,campaign))return invalid
      const c=command.data
      const row=(await db.query<{status:string;version:number|null}>(`
        SELECT * FROM ayn_office.staging_change_campaign_plan(
          $1,$2::uuid,$3::uuid,$4::uuid,$5,$6,$7,$8,$9::bigint,$10::bigint,$11::bigint,$12)
      `,[workspace,campaign,c.entryId,c.requestId,c.action,c.expectedVersion,
        c.action==='create'?c.kind:null,c.action==='create'?c.title:null,
        c.action==='create'?Date.parse(c.startsAt):null,c.action==='create'?Date.parse(c.endsAt):null,
        c.action==='complete'?Date.parse(c.occurredAt):null,c.action==='complete'?c.evidenceCode:null,
      ])).rows[0]
      return runtimeCampaignDecision.parse(row)
    },
    async page(workspace:string,campaign:string,input:unknown) {
      const filter=runtimeCampaignRegisterQuery.safeParse(input)
      if(!filter.success||!scope(workspace,campaign))return {status:'invalid_request'} as const
      const q=filter.data
      const {rows}=await db.query<RegisterRow>(visible+`
        SELECT c.id,c.event_id,c.name,COALESCE((
          SELECT jsonb_agg(to_jsonb(page) ORDER BY page.starts_ms,page.id) FROM (
            SELECT p.id,p.kind,p.title,p.starts_ms,p.ends_ms,a.version,
              CASE a.action WHEN 'create' THEN 'planned' WHEN 'cancel' THEN 'cancelled' ELSE 'completed' END AS status,
              a.occurred_at_ms,a.evidence_code
            FROM ayn_office.campaign_register_plans p JOIN LATERAL (
              SELECT v.version,v.action,v.occurred_at_ms,v.evidence_code
              FROM ayn_office.campaign_register_audit v
              WHERE v.workspace_id=p.workspace_id AND v.campaign_id=p.campaign_id AND v.entry_id=p.id
              ORDER BY v.version DESC LIMIT 1
            ) a ON true
            WHERE p.workspace_id=c.workspace_id AND p.campaign_id=c.id AND p.starts_ms>=$3 AND p.starts_ms<$4
              AND ($5::text IS NULL OR p.kind=$5)
              AND ($6::text IS NULL OR $6=CASE a.action WHEN 'create' THEN 'planned' WHEN 'cancel' THEN 'cancelled' ELSE 'completed' END)
              AND ($7::bigint IS NULL OR (p.starts_ms,p.id)>($7,$8::uuid))
            ORDER BY p.starts_ms,p.id LIMIT $9
          ) page
        ),'[]'::jsonb) AS entries FROM campaign c
      `,[workspace,campaign,wib(q.from),wib(q.toExclusive),q.kind??null,q.status??null,
        q.afterAt?Date.parse(q.afterAt):null,q.afterId??null,capacity+1])
      const row=rows[0]
      if(!row)return {status:'not_found'} as const
      const entries=row.entries.slice(0,capacity).map(e=>({
        id:e.id,kind:e.kind,title:e.title,status:e.status,startsAt:iso(e.starts_ms),endsAt:iso(e.ends_ms),version:e.version,
        actual:e.occurred_at_ms===null?null:{occurredAt:iso(e.occurred_at_ms),evidenceCode:e.evidence_code},
      }))
      const last=row.entries.length>capacity?entries.at(-1):undefined
      const page=runtimeCampaignRegisterPage.parse({
        id:row.id,eventId:row.event_id,name:row.name,timezone:'Asia/Jakarta',entries,
        next:last?{afterAt:last.startsAt,afterId:last.id}:null,
      })
      return {status:'ok',page} as const
    },
  }
}
