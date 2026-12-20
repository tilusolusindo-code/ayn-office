import { z } from 'zod'
import { campaignRegisterKind } from '../../../../packages/contracts/src/campaign-register'
import { delegationId } from '../../../../packages/contracts/src/delegation'
import type { AccessIdentity } from '../access/identity'
import type { QueryClient, TransactionClient } from '../access/postgres-delegation'

const fixtureId = z.string().regex(/^fixture-[a-z0-9-]{1,60}$/)
const instant = z.iso.datetime({ precision: 3 }).refine(value =>
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value)
const common = { requestId: fixtureId, entryId: fixtureId }
const action = z.discriminatedUnion('action', [
  z.strictObject({
    ...common, action: z.literal('create'), kind: campaignRegisterKind, title: z.string().trim().min(1).max(160),
    startsAt: instant, endsAt: instant,
  }).refine(value => value.startsAt < value.endsAt),
  z.strictObject({
    ...common, action: z.literal('cancel'), expectedVersion: z.number().int().min(1).max(2_147_483_646),
  }),
])

type Actor = { identity: AccessIdentity; idHash: string; mandateId: string; campaignId: string }
type Plan = { id: string; title: string; kind: string; status: string; starts_ms: number; ends_ms: number; version: number }
const actorSql = `WITH actor AS (
  SELECT c.workspace_id,c.campaign_id,m.id AS mandate_id,i.subject
  FROM ayn_office.sessions s JOIN ayn_office.identities i ON i.subject=s.subject
  JOIN ayn_office.active_mandates m ON m.subject=i.subject
  JOIN ayn_campaign_fixture.campaigns c ON c.workspace_id=m.workspace_id AND c.campaign_id=$5
  WHERE s.id_hash=$1 AND i.subject=$2 AND i.email=$3 AND m.id=$4
    AND s.revoked_at IS NULL AND s.expires_at>ayn_office.epoch_seconds()
    AND m.division_id IS NULL
    AND ((m.event_id IS NULL AND m.role IN ('owner','assistant')) OR
      (m.role='event_lead' AND m.event_id=c.event_id))
)`
const returned = 'e.id,e.title,e.kind,e.status,e.starts_ms::double precision,e.ends_ms::double precision,e.version'

function committed(status: 'recorded' | 'replayed', transition: 'create' | 'cancel', entryId: string, version: number) {
  return { status, action: transition, entryId, version } as const
}

async function lockCampaign(tx: QueryClient, credentials: [string, string, string, string, string]) {
  // Serialize request keys and entry creation within this fixture campaign, even
  // when two distinct entries reuse a key. Completion also takes the plan-row
  // lock in the fixture migration, so it cannot disagree with cancellation.
  return (await tx.query<{ workspace_id: string }>(actorSql + `
    SELECT workspace_id,pg_advisory_xact_lock(hashtextextended(workspace_id||':'||campaign_id,0))
    FROM actor
  `, credentials)).rows[0]
}

/** Local fixture lifecycle only: no HTTP route, role changes, provider or Worker mounting. */
export async function changeFixtureCampaignPlan(db: TransactionClient, actor: Actor, input: unknown) {
  if (!delegationId.safeParse(actor.mandateId).success || !fixtureId.safeParse(actor.campaignId).success)
    return { status: 'not_found' } as const
  const parsed = action.safeParse(input)
  if (!parsed.success) return { status: 'invalid_request' } as const
  const body = parsed.data
  const keys: [string, string, string, string, string] =
    [actor.idHash, actor.identity.subject, actor.identity.email, actor.mandateId, actor.campaignId]
  const inputJson = JSON.stringify(body)

  return db.transaction(async tx => {
    if (!await lockCampaign(tx, keys)) return { status: 'not_found' } as const
    const prior = (await tx.query<{ authorized: boolean; version: number | null; matches: boolean }>(actorSql + `
      SELECT true AS authorized,p.version,coalesce(p.actor_subject=a.subject AND p.actor_mandate_id=a.mandate_id
        AND p.input=$7::jsonb,false) AS matches
      FROM actor a LEFT JOIN ayn_campaign_fixture.plan_actions p
        ON p.workspace_id=a.workspace_id AND p.campaign_id=a.campaign_id AND p.request_id=$6
    `, [...keys, body.requestId, inputJson])).rows[0]
    if (!prior?.authorized) return { status: 'not_found' } as const
    if (prior.version !== null)
      return prior.matches ? committed('replayed', body.action, body.entryId, prior.version) : { status: 'conflict' } as const

    let before: Plan | null = null
    let after: Plan | undefined
    if (body.action === 'create') {
      after = (await tx.query<Plan>(actorSql + `
        INSERT INTO ayn_campaign_fixture.entries AS e
          (workspace_id,campaign_id,id,title,kind,status,starts_ms,ends_ms,version)
        SELECT workspace_id,campaign_id,$6,$7,$8,'planned',$9,$10,1 FROM actor
        ON CONFLICT DO NOTHING RETURNING ${returned}
      `, [...keys, body.entryId, body.title, body.kind, Date.parse(body.startsAt), Date.parse(body.endsAt)])).rows[0]
    } else {
      before = (await tx.query<Plan>(actorSql + `
        SELECT ${returned} FROM actor a JOIN ayn_campaign_fixture.entries e
          ON e.workspace_id=a.workspace_id AND e.campaign_id=a.campaign_id AND e.id=$6
        FOR UPDATE OF e
      `, [...keys, body.entryId])).rows[0] ?? null
      if (!before) return { status: 'not_found' } as const
      if (before.status !== 'planned' || before.version !== body.expectedVersion) return { status: 'conflict' } as const
      after = (await tx.query<Plan>(actorSql + `
        UPDATE ayn_campaign_fixture.entries AS e SET status='cancelled',version=e.version+1 FROM actor a
        WHERE e.workspace_id=a.workspace_id AND e.campaign_id=a.campaign_id AND e.id=$6
          AND e.status='planned' AND e.version=$7 AND NOT EXISTS (
            SELECT 1 FROM ayn_campaign_fixture.completions p
            WHERE p.workspace_id=e.workspace_id AND p.campaign_id=e.campaign_id AND p.entry_id=e.id
          ) RETURNING ${returned}
      `, [...keys, body.entryId, body.expectedVersion])).rows[0]
    }
    if (!after) return { status: 'conflict' } as const
    const saved = await tx.query<{ request_id: string }>(actorSql + `
      INSERT INTO ayn_campaign_fixture.plan_actions
        (workspace_id,campaign_id,entry_id,request_id,actor_mandate_id,actor_subject,action,version,input,before_plan,after_plan)
      SELECT workspace_id,campaign_id,$6,$7,mandate_id,subject,$8,$9,$10::jsonb,$11::jsonb,$12::jsonb FROM actor
      RETURNING request_id
    `, [...keys, body.entryId, body.requestId, body.action, after.version, inputJson,
      before ? JSON.stringify(before) : null, JSON.stringify(after)])
    // A grant can expire during the transaction. Never commit an unaudited write.
    if (!saved.rows[0]) throw new Error('Fixture authorization changed during campaign transition')
    return committed('recorded', body.action, body.entryId, after.version)
  })
}
