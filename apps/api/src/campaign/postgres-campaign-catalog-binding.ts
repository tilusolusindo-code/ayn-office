import { runtimeCampaignId,runtimeCampaignWorkspace } from '../../../../packages/contracts/src/campaign-runtime'
import {
  runtimeCampaignCatalogBinding,runtimeCampaignCatalogBindingDecision,runtimeCampaignCatalogBindingInput,
} from '../../../../packages/contracts/src/campaign-runtime-catalog-binding'
import type { QueryClient } from '../access/postgres-delegation'

const valid=(workspace:string,campaign:string,entry:string)=>runtimeCampaignWorkspace.safeParse(workspace).success&&
  runtimeCampaignId.safeParse(campaign).success&&runtimeCampaignId.safeParse(entry).success
type SourceRow={
  event_id:string;source_version:string;catalog_id:string;open_plan:boolean
  bound_event:string|null;bound_version:string|null;bound_catalog:string|null;bound_plan:number|null;confirmed_at:Date|string|null
}

/** Scoped native owner DB only. Captured evidence is the synthetic catalogue
 * decision at binding, independent of C03 and never copied onto source rows. */
export function postgresCampaignCatalogBinding(db:QueryClient) {
  return {
    async preview(workspace:string,campaign:string,entry:string) {
      if(!valid(workspace,campaign,entry))return {status:'invalid_request'} as const
      const row=(await db.query<SourceRow>(`
        SELECT src.event_id,src.source_version::text,src.catalog_id,src.open_plan,
          b.source_event_id AS bound_event,b.source_version::text AS bound_version,b.catalog_id AS bound_catalog,
          b.plan_version AS bound_plan,b.confirmed_at
        FROM ayn_office.staging_campaign_entry_catalog_source($1,$2::uuid,$3::uuid) src
        LEFT JOIN ayn_office.campaign_entry_catalog_bindings b
          ON b.workspace_id=$1 AND b.campaign_id=$2::uuid AND b.entry_id=$3::uuid
      `,[workspace,campaign,entry])).rows[0]
      if(!row)return {status:'not_found'} as const
      const recorded=row.confirmed_at?{
        eventId:row.bound_event,sourceVersion:row.bound_version,catalogId:row.bound_catalog,planVersion:row.bound_plan,
        confirmedAt:new Date(row.confirmed_at).toISOString(),
      }:null
      const data=runtimeCampaignCatalogBinding.parse({
        campaignId:campaign.toLowerCase(),entryId:entry.toLowerCase(),source:'campaign_owned_pora_event',
        locationCatalog:'synthetic',interpretation:'confirmed_catalog_binding_not_visit_evidence',
        current:{eventId:row.event_id,sourceVersion:row.source_version,catalogId:row.catalog_id,canBind:row.open_plan&&!recorded},
        recorded,
      })
      return {status:'ok',data} as const
    },
    async confirm(workspace:string,campaign:string,entry:string,input:unknown) {
      const q=runtimeCampaignCatalogBindingInput.safeParse(input)
      if(!valid(workspace,campaign,entry)||!q.success)return 'invalid_request' as const
      const value=q.data
      const row=(await db.query<{status:string}>(`
        SELECT ayn_office.staging_confirm_campaign_entry_catalog($1,$2::uuid,$3::uuid,$4::uuid,$5,$6::bigint,$7,TRUE) AS status
      `,[workspace,campaign,entry,value.requestId,value.sourceEventId,value.sourceVersion,value.catalogId])).rows[0]
      return runtimeCampaignCatalogBindingDecision.parse(row?.status)
    },
  }
}
