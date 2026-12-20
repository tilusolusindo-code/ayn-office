import {
  runtimeCampaignSourceAttach,runtimeCampaignSourceDecision,runtimeCampaignSourceLinks,
} from '../../../../packages/contracts/src/campaign-runtime-source-links'
import {runtimeCampaignId,runtimeCampaignWorkspace} from '../../../../packages/contracts/src/campaign-runtime'
import type {QueryClient} from '../access/postgres-delegation'

type Link={kind:string;id:string;linked_at:string}
const scoped=(workspace:string,campaign:string,entry:string)=>
  runtimeCampaignWorkspace.safeParse(workspace).success&&runtimeCampaignId.safeParse(campaign).success&&
  runtimeCampaignId.safeParse(entry).success

/** Requires the same verified scoped DB session as postgresCampaignRegister. */
export function postgresCampaignSourceLinks(db:QueryClient) {
  return {
    async attach(workspace:string,campaign:string,entry:string,input:unknown) {
      const command=runtimeCampaignSourceAttach.safeParse(input)
      if(!command.success||!scoped(workspace,campaign,entry))return 'invalid_request' as const
      const c=command.data
      const row=(await db.query<{status:string}>(`
        SELECT ayn_office.staging_attach_campaign_source($1,$2::uuid,$3::uuid,$4::uuid,$5,$6::uuid) AS status
      `,[workspace,campaign,entry,c.requestId,c.kind,c.sourceId])).rows[0]
      return runtimeCampaignSourceDecision.parse(row?.status)
    },
    async list(workspace:string,campaign:string,entry:string) {
      if(!scoped(workspace,campaign,entry))return {status:'invalid_request'} as const
      const row=(await db.query<{campaign_id:string;entry_id:string;links:Link[]}>(`
        WITH permitted AS (
          SELECT c.workspace_id,c.id AS campaign_id,c.event_id,p.id AS entry_id
          FROM ayn_office.campaign_registers c JOIN ayn_office.campaign_register_plans p
            ON p.workspace_id=c.workspace_id AND p.campaign_id=c.id
          WHERE c.workspace_id=$1 AND c.id=$2::uuid AND p.id=$3::uuid
            AND EXISTS(SELECT 1 FROM ayn_office.staging_campaign_actor(c.workspace_id,c.event_id))
        )
        SELECT p.campaign_id,p.entry_id,coalesce((
          SELECT jsonb_agg(jsonb_build_object('kind',l.source_kind,'id',coalesce(l.agenda_id,l.task_id),
            'linked_at',l.recorded_at) ORDER BY l.source_kind)
          FROM ayn_office.campaign_register_source_links l
          WHERE l.workspace_id=p.workspace_id AND l.campaign_id=p.campaign_id AND l.entry_id=p.entry_id
            AND ayn_office.staging_campaign_source_visible(p.workspace_id,p.event_id,l.source_kind,coalesce(l.agenda_id,l.task_id))
        ),'[]'::jsonb) AS links FROM permitted p
      `,[workspace,campaign,entry])).rows[0]
      if(!row)return {status:'not_found'} as const
      const result=runtimeCampaignSourceLinks.parse({
        campaignId:row.campaign_id,entryId:row.entry_id,links:row.links.map(l=>({
          kind:l.kind,id:l.id,provenance:'explicit_operational_association',linkedAt:new Date(l.linked_at).toISOString(),
        })),
      })
      return {status:'ok',result} as const
    },
  }
}
