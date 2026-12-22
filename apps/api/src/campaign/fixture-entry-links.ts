import {
  campaignFixtureEntryId, campaignFixtureEntryLinksResponse,
} from '../../../../packages/contracts/src/campaign-entry-links'
import { delegationId } from '../../../../packages/contracts/src/delegation'
import type { AccessIdentity } from '../access/identity'
import type { QueryClient, TransactionClient } from '../access/postgres-delegation'
import { postgresAgendaActor } from '../agenda/postgres-agenda'
import { scopePostgres } from '../postgres/request-scope'
import { postgresTeamPermissions } from '../team/scope'

type Actor = {
  identity: AccessIdentity; idHash: string; sessionToken: string; mandateId: string; campaignId: string
}
type Link = { kind: 'agenda'|'task'; id: string; source_ref: string; version: number }
type Row = { workspace_id: string; event_id: string; links: Link[] }
const scopedEntry = `WITH current_campaign AS (
  SELECT c.workspace_id,c.campaign_id,c.event_id,e.id
  FROM ayn_office.staging_actor() a
  JOIN ayn_office.identities i ON i.subject=a.subject
  JOIN ayn_campaign_fixture.campaigns c ON c.workspace_id=a.workspace_id AND c.campaign_id=$3
  JOIN ayn_campaign_fixture.entries e ON e.workspace_id=c.workspace_id AND e.campaign_id=c.campaign_id AND e.id=$4
  WHERE a.id=$1 AND i.email=$2 AND a.division_id IS NULL
    AND ((a.role IN ('owner','assistant') AND a.event_id IS NULL) OR (a.role='event_lead' AND a.event_id=c.event_id))
)
SELECT e.workspace_id,e.event_id,COALESCE((
  SELECT jsonb_agg(jsonb_build_object('kind',l.kind,'id',coalesce(l.agenda_id,l.task_id),
    'source_ref',l.source_ref,'version',l.version) ORDER BY l.kind)
  FROM ayn_campaign_fixture.entry_source_links l WHERE l.workspace_id=e.workspace_id
    AND l.campaign_id=e.campaign_id AND l.entry_id=e.id
),'[]'::jsonb) AS links FROM current_campaign e`

/** Recheck both domains in one consistent, read-only snapshot; never copy source data. */
export async function readCampaignFixtureEntryLinks(db: TransactionClient, actor: Actor, entryId: string) {
  if (!campaignFixtureEntryId.safeParse(entryId).success ||
      !campaignFixtureEntryId.safeParse(actor.campaignId).success ||
      !delegationId.safeParse(actor.mandateId).success) return null
  const { identity,idHash,sessionToken,mandateId,campaignId }=actor
  return db.transaction(async tx=>{
    await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY')
    // Scope the existing transaction rather than starting another connection.
    const bound = scopePostgres({query:tx.query.bind(tx),transaction:operation=>operation(tx)},identity.subject,sessionToken,mandateId)
    return bound.transaction(async (client:QueryClient)=>{
      const current=(await client.query<Row>(scopedEntry,[mandateId,identity.email,campaignId,entryId])).rows[0]
      if (!current) return null
      const links = []
      const credentials = [idHash,identity.subject,identity.email]
      for (const link of current.links) {
        const permitted = link.kind==='agenda'
          ? await client.query(postgresAgendaActor + `
              SELECT 1 FROM actor JOIN ayn_office.agenda_entries g ON g.workspace_id=$4 AND g.id=$5
              WHERE g.visibility='office'
            `,[...credentials,current.workspace_id,link.id])
          : await client.query(postgresTeamPermissions + `
              SELECT 1 FROM permitted p JOIN ayn_office.team_tasks t ON t.assignee_mandate_id=p.id
              JOIN ayn_office.mandates m ON m.id=p.id
              WHERE t.id=$5 AND m.workspace_id=$6 AND (m.event_id IS NULL OR m.event_id=$7)
            `,[...credentials,mandateId,link.id,current.workspace_id,current.event_id])
        if (permitted.rows.length) links.push({
          kind:link.kind,id:link.id,provenance:'explicit_fixture_association',
          sourceRef:link.source_ref,associationVersion:link.version,
        })
      }
      return campaignFixtureEntryLinksResponse.parse({synthetic:true,campaignId,entryId,links})
    })
  })
}
