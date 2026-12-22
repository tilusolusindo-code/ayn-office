import { runtimeCampaignPoraContext } from '../../../../packages/contracts/src/campaign-runtime-pora-context'
import { runtimeCampaignId,runtimeCampaignWorkspace } from '../../../../packages/contracts/src/campaign-runtime'
import { delegationId } from '../../../../packages/contracts/src/delegation'
import { poraLocationId } from '../../../../packages/contracts/src/pora-gis'
import type { AccessIdentity } from '../access/identity'
import type { QueryClient } from '../access/postgres-delegation'
import { postgresPoraActor } from '../pora/postgres-scope'

type Selection={workspace:string;campaignId:string;mandateId:string;identity:AccessIdentity;idHash:string}

/** Read using the already scoped native DB. Campaign owns the event pointer;
 * a request can never supply another event, inferred title, address or time. */
export async function readRuntimeCampaignPoraContext(db:QueryClient,selected:Selection) {
  const {workspace,campaignId,mandateId,identity,idHash}=selected
  if(!runtimeCampaignWorkspace.safeParse(workspace).success||!runtimeCampaignId.safeParse(campaignId).success||
    !delegationId.safeParse(mandateId).success)return null
  const {rows:[row]}=await db.query<{campaign_id:string;event_id:string;catalog_id:string|null}>(postgresPoraActor+`
    SELECT c.id AS campaign_id,e.id AS event_id,e.synthetic_location_id AS catalog_id
    FROM scoped_actor a
    JOIN ayn_office.campaign_registers c ON c.workspace_id=a.workspace_id AND c.id=$6::uuid
    JOIN ayn_office.pora_events e ON e.workspace_id=c.workspace_id AND e.id=c.event_id
    JOIN ayn_office.pora_programs p ON p.workspace_id=e.workspace_id AND p.id=e.program_id
    WHERE a.workspace_id=$5 AND e.status IN ('planned','active','completed') AND p.status<>'cancelled'
      AND (a.can_manage OR (a.role='event_lead' AND a.division_id IS NULL AND a.event_id=e.id))
      AND EXISTS(SELECT 1 FROM ayn_office.staging_campaign_actor(c.workspace_id,c.event_id) author
        WHERE author.mandate_id=a.id)
      AND ayn_office.staging_pora_event(e.workspace_id,e.id)
  `,[idHash,identity.subject,identity.email,mandateId,workspace,campaignId])
  const location=poraLocationId.safeParse(row?.catalog_id)
  if(!row||!location.success)return null
  return runtimeCampaignPoraContext.parse({
    campaignId:row.campaign_id,eventId:row.event_id,catalogId:location.data,
    locationCatalog:'synthetic',source:'pora_event',scope:'current_campaign_event_context',
  })
}
