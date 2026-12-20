import { runtimeCampaignId,runtimeCampaignWorkspace } from '../../../../packages/contracts/src/campaign-runtime'
import {
  runtimeCampaignSuccessor,runtimeCampaignSupersede,runtimeCampaignSupersessionDecision,
} from '../../../../packages/contracts/src/campaign-runtime-supersession'
import type { QueryClient } from '../access/postgres-delegation'

const scope=(workspace:string,campaign:string,entry:string)=>
  runtimeCampaignWorkspace.safeParse(workspace).success&&runtimeCampaignId.safeParse(campaign).success&&runtimeCampaignId.safeParse(entry).success

/** Use the native verified scoped QueryClient. No scheduling, link copying or mount. */
export function postgresCampaignSupersession(db:QueryClient) {
  return {
    async supersede(workspace:string,campaign:string,original:string,input:unknown) {
      const parsed=runtimeCampaignSupersede.safeParse(input)
      if(!parsed.success||!scope(workspace,campaign,original)||
        parsed.data.successorId.toLowerCase()===original.toLowerCase())return 'invalid_request' as const
      const value=parsed.data
      const row=(await db.query<{status:string}>(`
        SELECT ayn_office.staging_supersede_campaign_plan($1,$2::uuid,$3::uuid,$4::uuid,$5::uuid,$6,$7,$8,$9,$10::bigint,$11::bigint) AS status
      `,[workspace,campaign,original,value.successorId,value.requestId,value.expectedVersion,value.reasonCode,value.kind,value.title,
        Date.parse(value.startsAt),Date.parse(value.endsAt)])).rows[0]
      return runtimeCampaignSupersessionDecision.parse(row?.status)
    },
    async successor(workspace:string,campaign:string,original:string) {
      if(!scope(workspace,campaign,original))return {status:'invalid_request'} as const
      const row=(await db.query<{original_id:string;successor_id:string|null;reason_code:string|null;recorded_at:Date|string|null}>(`
        SELECT p.id AS original_id,r.successor_entry_id AS successor_id,r.reason_code,r.recorded_at
        FROM ayn_office.campaign_registers c JOIN ayn_office.campaign_register_plans p ON p.workspace_id=c.workspace_id AND p.campaign_id=c.id
        LEFT JOIN ayn_office.campaign_register_supersessions r ON r.workspace_id=c.workspace_id AND r.campaign_id=c.id AND r.original_entry_id=p.id
        WHERE c.workspace_id=$1 AND c.id=$2::uuid AND p.id=$3::uuid
          AND EXISTS(SELECT 1 FROM ayn_office.staging_campaign_actor(c.workspace_id,c.event_id))
      `,[workspace,campaign,original])).rows[0]
      if(!row)return {status:'not_found'} as const
      const result=runtimeCampaignSuccessor.parse({
        originalEntryId:row.original_id,
        successor:row.successor_id&&row.recorded_at?{id:row.successor_id,reasonCode:row.reason_code,
          supersededAt:new Date(row.recorded_at).toISOString()}:null,
      })
      return {status:'ok',result} as const
    },
  }
}
