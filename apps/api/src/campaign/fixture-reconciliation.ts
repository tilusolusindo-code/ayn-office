import { z } from 'zod'
import { campaignRegisterKind } from '../../../../packages/contracts/src/campaign-register'
import { delegationId } from '../../../../packages/contracts/src/delegation'
import type { AccessIdentity } from '../access/identity'
import type { QueryClient } from '../access/postgres-delegation'

const fixtureId = z.string().regex(/^fixture-[a-z0-9-]{1,60}$/)
const dayWib = (date: string) => Date.parse(date + 'T00:00:00+07:00')
const scope = z.strictObject({
  from: z.iso.date(),
  toExclusive: z.iso.date(),
  kind: campaignRegisterKind.optional(),
  entryId: fixtureId.optional(),
}).refine(({ from, toExclusive }) => {
  const days = (dayWib(toExclusive) - dayWib(from)) / 86_400_000
  return days >= 1 && days <= 92
})

type Actor = { identity: AccessIdentity; idHash: string; mandateId: string; campaignId: string }
type Counts = { scheduled: number; open: number; completed: number; cancelled: number; inconsistent: number }
type State = 'open' | 'completed' | 'cancelled' | 'inconsistent'
type Source = {
  entryId: string; plannedAtMs: number; actualAtMs: number | null; state: State;
  provenance: 'register_plan' | 'completion_log' | 'seeded_register' | 'inconsistent';
}
type Result = Counts & { source: Source | null }

const readSql = `WITH actor AS (
  SELECT c.workspace_id,c.campaign_id,
    floor(extract(epoch from statement_timestamp())*1000)::bigint AS as_of
  FROM ayn_office.sessions s JOIN ayn_office.identities i ON i.subject=s.subject
  JOIN ayn_office.active_mandates m ON m.subject=i.subject
  JOIN ayn_campaign_fixture.campaigns c ON c.workspace_id=m.workspace_id AND c.campaign_id=$5
  WHERE s.id_hash=$1 AND i.subject=$2 AND i.email=$3 AND m.id=$4
    AND s.revoked_at IS NULL AND s.expires_at>ayn_office.epoch_seconds()
    AND m.division_id IS NULL
    AND ((m.event_id IS NULL AND m.role IN ('owner','assistant')) OR
      (m.role='event_lead' AND m.event_id=c.event_id))
), cohort AS (
  SELECT e.id,e.starts_ms,e.occurred_ms,p.occurred_ms AS logged_ms,
    CASE WHEN (p.entry_id IS NOT NULL AND
      (e.status<>'planned' OR p.planned_version<>e.version OR p.recorded_ms>a.as_of))
      OR e.occurred_ms>a.as_of THEN 'inconsistent'
      WHEN p.entry_id IS NOT NULL OR e.status='completed' THEN 'completed'
      WHEN e.status='cancelled' THEN 'cancelled'
      ELSE 'open' END AS state
  FROM actor a JOIN ayn_campaign_fixture.entries e
    ON e.workspace_id=a.workspace_id AND e.campaign_id=a.campaign_id
  LEFT JOIN ayn_campaign_fixture.completions p
    ON p.workspace_id=e.workspace_id AND p.campaign_id=e.campaign_id AND p.entry_id=e.id
  WHERE e.starts_ms>=$6 AND e.starts_ms<$7 AND ($8::text IS NULL OR e.kind=$8)
), counts AS (
  SELECT count(*)::int AS scheduled,
    count(*) FILTER (WHERE state='open')::int AS open,
    count(*) FILTER (WHERE state='completed')::int AS completed,
    count(*) FILTER (WHERE state='cancelled')::int AS cancelled,
    count(*) FILTER (WHERE state='inconsistent')::int AS inconsistent
  FROM cohort
)
SELECT counts.*, (
  SELECT jsonb_build_object('entryId',id,'plannedAtMs',starts_ms,'state',state,
    'actualAtMs',CASE WHEN state='completed' THEN coalesce(logged_ms,occurred_ms) END,
    'provenance', CASE WHEN state='inconsistent' THEN 'inconsistent'
      WHEN logged_ms IS NOT NULL THEN 'completion_log'
      WHEN occurred_ms IS NOT NULL THEN 'seeded_register' ELSE 'register_plan' END)
  FROM cohort WHERE id=$9
) AS source
FROM actor CROSS JOIN counts`

/**
 * Read-only PGlite rehearsal, not a Worker route or operational total.
 * Realization is attributed to the planned-start WIB cohort, not the activity date.
 * Contradictory or future facts are explicit, and no audit identity/evidence escapes.
 */
export async function reconcileFixtureCampaign(db: QueryClient, actor: Actor, input: unknown) {
  if (!delegationId.safeParse(actor.mandateId).success || !fixtureId.safeParse(actor.campaignId).success)
    return { status: 'not_found' } as const
  const q = scope.safeParse(input)
  if (!q.success) return { status: 'invalid_request' } as const
  const { identity, idHash, mandateId, campaignId } = actor
  const { from, toExclusive, kind, entryId } = q.data
  const row = (await db.query<Result>(readSql, [idHash, identity.subject, identity.email, mandateId, campaignId,
    dayWib(from), dayWib(toExclusive), kind ?? null, entryId ?? null])).rows[0]
  if (!row || (entryId && !row.source)) return { status: 'not_found' } as const
  const { source, ...counts } = row
  return {
    status: 'ok', synthetic: true, timezone: 'Asia/Jakarta', basis: 'planned_start',
    coverage: counts.inconsistent ? 'partial' : 'fixture_cohort',
    from, toExclusive, counts,
    source: source ? {
      entryId: source.entryId, state: source.state, provenance: source.provenance,
      plannedAt: new Date(source.plannedAtMs).toISOString(),
      actualAt: source.actualAtMs === null ? null : new Date(source.actualAtMs).toISOString(),
    } : null,
  } as const
}
