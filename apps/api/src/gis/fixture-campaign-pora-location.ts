import {poraLocationId} from '../../../../packages/contracts/src/pora-gis'
import type {AccessIdentity} from '../access/identity'
import type {QueryClient,TransactionClient} from '../access/postgres-delegation'
import {postgresPoraActor} from '../pora/postgres-scope'
import {scopePostgres} from '../postgres/request-scope'

const fixtureId=/^fixture-[a-z0-9-]{1,60}$/
const unavailable={status:'not_available'} as const
type Actor={identity:AccessIdentity;sessionToken:string;idHash:string;mandateId:string;campaignId:string}

/**
 * Read only the PORA catalog association of the exact event on a synthetic
 * campaign. Caller supplies the verified Access/session identity. This is
 * campaign context, never proof of the venue of any register entry or visit.
 * There is no Agenda/event JOIN; matching text, coordinates, or times must
 * not create a link to Agenda. Do not mount this fixture helper in a Worker.
 */
export async function readFixtureCampaignPoraLocation(db:QueryClient & TransactionClient,actor:Actor) {
  const {identity,sessionToken,idHash,mandateId,campaignId}=actor
  if(!fixtureId.test(campaignId)||!fixtureId.test(mandateId)||!/^[0-9a-f]{64}$/.test(sessionToken)||
    !/^[0-9a-f]{64}$/.test(idHash))return unavailable
  const scoped=scopePostgres(db,identity.subject,sessionToken,mandateId)
  const {rows:[row]}=await scoped.query<{workspace_id:string;event_id:string;catalog_id:string|null}>(`${postgresPoraActor},
    eligible AS (
      SELECT c.workspace_id,c.event_id FROM scoped_actor a
      JOIN ayn_campaign_fixture.campaigns c ON c.workspace_id=a.workspace_id AND c.campaign_id=$5
      WHERE a.can_manage OR (a.role='event_lead' AND a.division_id IS NULL AND a.event_id=c.event_id)
    )
    SELECT e.workspace_id,e.id AS event_id,e.synthetic_location_id AS catalog_id
    FROM eligible c JOIN ayn_office.pora_events e ON (e.workspace_id,e.id)=(c.workspace_id,c.event_id)
    WHERE ayn_office.staging_pora_event(e.workspace_id,e.id)`,[idHash,identity.subject,identity.email,mandateId,campaignId])
  const catalog=poraLocationId.safeParse(row?.catalog_id)
  if(!row||!fixtureId.test(row.workspace_id)||!fixtureId.test(row.event_id)||!catalog.success)return unavailable
  return {status:'ok',synthetic:true,source:'pora_event',scope:'campaign_context',eventId:row.event_id,
    catalogId:catalog.data} as const
}
