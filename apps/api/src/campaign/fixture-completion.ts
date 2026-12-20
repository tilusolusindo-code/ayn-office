import { delegationId } from '../../../../packages/contracts/src/delegation'
import type { AccessIdentity } from '../access/identity'
import type { TransactionClient } from '../access/postgres-delegation'

const fixtureId = /^fixture-[a-z0-9-]{1,60}$/
type Completion = {
  entryId: string; requestId: string; expectedVersion: number; occurredAt: string; nonPersonalEvidenceRef: string | null;
}
type Actor = { identity: AccessIdentity; idHash: string; mandateId: string; campaignId: string }
type Saved = { entry_id: string; version: number; occurred_ms: number; recorded_ms: number; evidence_ref: string | null }

const actorSql = `WITH actor AS (
  SELECT c.campaign_id,m.id AS mandate_id,m.workspace_id,i.subject,
    floor(extract(epoch from statement_timestamp())*1000)::bigint AS recorded_ms
  FROM ayn_office.sessions s JOIN ayn_office.identities i ON i.subject=s.subject
  JOIN ayn_office.active_mandates m ON m.subject=i.subject
  JOIN ayn_campaign_fixture.campaigns c ON c.workspace_id=m.workspace_id AND c.campaign_id=$5
  WHERE s.id_hash=$1 AND i.subject=$2 AND i.email=$3 AND m.id=$4
    AND s.revoked_at IS NULL AND s.expires_at>ayn_office.epoch_seconds()
    AND m.division_id IS NULL
    AND ((m.event_id IS NULL AND m.role IN ('owner','assistant')) OR
      (m.role='event_lead' AND m.event_id=c.event_id))
), entry AS (
  SELECT e.id,e.status,e.version,a.*
  FROM actor a JOIN ayn_campaign_fixture.entries e
    ON e.workspace_id=a.workspace_id AND e.campaign_id=a.campaign_id AND e.id=$6
)`
const savedFields = `
  p.entry_id,(p.planned_version+1)::int AS version,
  p.occurred_ms::double precision,p.recorded_ms::double precision,p.evidence_ref
`

function parse(input: unknown): Completion | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null
  const row = input as Record<string,unknown>
  const fields = ['entryId','requestId','expectedVersion','occurredAt','nonPersonalEvidenceRef']
  if (Object.keys(row).length !== fields.length || fields.some(key => !Object.hasOwn(row,key))) return null
  const { entryId, requestId, expectedVersion, occurredAt, nonPersonalEvidenceRef } = row
  if (typeof entryId !== 'string' || !fixtureId.test(entryId) || typeof requestId !== 'string' || !fixtureId.test(requestId) ||
      typeof expectedVersion !== 'number' || !Number.isInteger(expectedVersion) || expectedVersion < 1 || expectedVersion >= 2147483647 ||
      typeof occurredAt !== 'string' || !Number.isFinite(Date.parse(occurredAt)) || new Date(occurredAt).toISOString() !== occurredAt ||
      !(nonPersonalEvidenceRef === null || (typeof nonPersonalEvidenceRef === 'string' && fixtureId.test(nonPersonalEvidenceRef)))) return null
  return { entryId, requestId, expectedVersion, occurredAt, nonPersonalEvidenceRef }
}
const result = (status: 'recorded' | 'replayed', row: Saved) => ({
  status, entryId: row.entry_id, version: row.version, occurredAt: new Date(row.occurred_ms).toISOString(),
  recordedAt: new Date(row.recorded_ms).toISOString(), nonPersonalEvidenceRef: row.evidence_ref,
})

/**
 * Internal, disposable fixture workflow only. No route, register projection,
 * outbound side effect or cloud migration. The completion row is also the audit
 * event: timestamp, actor, mandate, original version and request key are inseparable.
 */
export async function completeFixtureCampaignEntry(db: TransactionClient, actor: Actor, input: unknown) {
  if (!delegationId.safeParse(actor.mandateId).success || !fixtureId.test(actor.campaignId)) return { status: 'not_found' } as const
  const body = parse(input)
  if (!body) return { status: 'invalid_request' } as const
  const { identity, idHash, mandateId, campaignId } = actor
  const values = [idHash,identity.subject,identity.email,mandateId,campaignId,body.entryId,body.requestId,
    body.expectedVersion,Date.parse(body.occurredAt),body.nonPersonalEvidenceRef]
  return db.transaction(async tx => {
    const { rows: inserted } = await tx.query<Saved>(actorSql + `
      INSERT INTO ayn_campaign_fixture.completions AS p
        (workspace_id,campaign_id,entry_id,request_id,actor_mandate_id,actor_subject,planned_version,occurred_ms,recorded_ms,evidence_ref)
      SELECT workspace_id,campaign_id,id,$7,mandate_id,subject,version,$9,recorded_ms,$10
      FROM entry WHERE status='planned' AND version=$8 AND $9::bigint <= recorded_ms
      ON CONFLICT DO NOTHING RETURNING ${savedFields}
    `,values)
    if (inserted[0]) return result('recorded', inserted[0])

    // A separate authorized read observes a concurrently committed unique row.
    const { rows: existing } = await tx.query<{ saved: Saved | null; matches: boolean; future: boolean }>(actorSql + `
      SELECT to_jsonb(existing) AS saved,
        COALESCE(existing.matches,false) AS matches, $9::bigint > e.recorded_ms AS future
      FROM entry e LEFT JOIN LATERAL (
        SELECT ${savedFields},
          p.entry_id=e.id AND p.actor_subject=e.subject AND p.actor_mandate_id=e.mandate_id
          AND p.planned_version=$8 AND p.occurred_ms=$9 AND p.evidence_ref IS NOT DISTINCT FROM $10 AS matches
        FROM ayn_campaign_fixture.completions p
        WHERE p.workspace_id=e.workspace_id AND p.campaign_id=e.campaign_id AND p.request_id=$7
      ) existing ON true
    `,values)
    const row = existing[0]
    if (!row) return { status: 'not_found' } as const
    if (row.saved && row.matches) return result('replayed', row.saved)
    if (row.future) return { status: 'invalid_request' } as const
    return { status: 'conflict' } as const
  })
}
