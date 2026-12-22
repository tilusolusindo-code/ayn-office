import { Hono } from 'hono'
import type { Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import {
  campaignEffectiveMandate, campaignRegisterPage, campaignRegisterPageLimit, campaignRegisterQuery,
} from '../../../../packages/contracts/src/campaign-register'
import { campaignCompletionResult, campaignReconciliationResult } from '../../../../packages/contracts/src/campaign-operations'
import { delegationId } from '../../../../packages/contracts/src/delegation'
import { accessIdentityAuth, sameOrigin } from '../access/auth'
import type { AccessEnv, AccessVerifier } from '../access/auth'
import type { QueryClient, TransactionClient } from '../access/postgres-delegation'
import { completeFixtureCampaignEntry } from './fixture-completion'
import { reconcileFixtureCampaign } from './fixture-reconciliation'

const route = '/api/v1/campaigns/:mandateId/:campaignId'
const fixtureId = /^fixture-[a-z0-9-]{1,60}$/
const iso = (at: number) => new Date(at).toISOString()
const dateWib = (day: string) => Date.parse(day + 'T00:00:00+07:00')

const scopedCampaign = `WITH actor AS (
  SELECT c.campaign_id,m.id AS mandate_id,m.workspace_id,m.event_id,m.division_id,m.role,
    floor(extract(epoch from statement_timestamp())*1000)::double precision AS as_of, m.expires_at::double precision*1000 AS expires_at
  FROM ayn_office.sessions s JOIN ayn_office.identities i ON i.subject=s.subject
  JOIN ayn_office.active_mandates m ON m.subject=i.subject
  JOIN ayn_campaign_fixture.campaigns c ON c.workspace_id=m.workspace_id AND c.campaign_id=$5
  WHERE s.id_hash=$1 AND i.subject=$2 AND i.email=$3 AND m.id=$4
    AND s.revoked_at IS NULL AND s.expires_at>ayn_office.epoch_seconds()
    AND m.division_id IS NULL
    AND ((m.event_id IS NULL AND m.role IN ('owner','assistant')) OR
      (m.role='event_lead' AND m.event_id=c.event_id))
)`

type Actor = {
  campaign_id: string; mandate_id: string; workspace_id: string; event_id: string | null;
  division_id: string | null; role: string; as_of: number; expires_at: number;
}
type RegisterRow = {
  id: string; kind: string; title: string; status: string;
  starts_ms: number; ends_ms: number; occurred_ms: number | null; evidence_ref: string | null; version: number;
}

/** Local fixture adapter only. Never wired to real or staging Worker. */
export function campaignRegisterFixtureRoutes(verify: AccessVerifier, db: QueryClient) {
  return fixtureRoutes(verify, db)
}

/** Explicit opt-in for a disposable database with both campaign fixture schemas. */
export function campaignOperationsFixtureRoutes(verify: AccessVerifier, db: QueryClient & TransactionClient) {
  return fixtureRoutes(verify, db, db)
}

function fixtureRoutes(verify: AccessVerifier, db: QueryClient, operations?: QueryClient & TransactionClient) {
  const router = new Hono<AccessEnv>()
  const { session } = accessIdentityAuth(verify)
  router.onError((_error, c) => c.json({ error: { code: 'unavailable' } }, 503, { 'Cache-Control': 'no-store' }))
  const actorFor = async (c: Context<AccessEnv>) => {
    c.header('Cache-Control', 'no-store')
    if (c.env.APP_MODE !== 'development') return c.json({ error: { code: 'not_found' } }, 404)
    const access = await session(c)
    if (!access) return c.json({ error: { code: 'unauthorized' } }, 401)
    const mandate = delegationId.safeParse(c.req.param('mandateId'))
    const campaignId = c.req.param('campaignId') ?? ''
    if (!mandate.success || !fixtureId.test(campaignId)) return c.json({ error: { code: 'not_found' } }, 404)
    return { ...access, mandateId: mandate.data, campaignId }
  }
  const read = async (c: Context<AccessEnv>) => {
    const actor = await actorFor(c)
    if (actor instanceof Response) return actor
    const { idHash, identity, mandateId, campaignId } = actor
    const params = new URL(c.req.url).searchParams
    const credentials = [idHash, identity.subject, identity.email, mandateId, campaignId]
    if (c.req.path.endsWith('/mandate')) {
      if (params.size) return c.json({ error: { code: 'invalid_request' } }, 400)
      const row = (await db.query<Actor>(scopedCampaign + ' SELECT * FROM actor', credentials)).rows[0]
      if (!row) return c.json({ error: { code: 'not_found' } }, 404)
      return c.json(campaignEffectiveMandate.parse({
        synthetic: true, campaignId: row.campaign_id, mandateId: row.mandate_id, workspaceId: row.workspace_id,
        eventId: row.event_id, divisionId: row.division_id, role: row.role,
        asOf: iso(row.as_of), expiresAt: iso(row.expires_at), allowedActions: ['read_register'],
      }))
    }
    const unique = Object.fromEntries(params)
    const query = campaignRegisterQuery.safeParse(unique)
    if (!query.success || params.size !== Object.keys(unique).length) return c.json({ error: { code: 'invalid_request' } }, 400)
    const q = query.data
    // Keep legacy fixture behavior available without loading the append-only log.
    // A valid completion is projected before filtering/paging; conflicted log
    // rows stay out of the realization and are visible via reconciliation.
    const join = operations ? `
      LEFT JOIN ayn_campaign_fixture.completions p
        ON p.workspace_id=e.workspace_id AND p.campaign_id=e.campaign_id AND p.entry_id=e.id
        AND e.status='planned' AND p.planned_version=e.version
        AND p.recorded_ms<=actor.as_of
    ` : ''
    const status = operations ? "(CASE WHEN p.entry_id IS NOT NULL THEN 'completed' ELSE e.status END)" : 'e.status'
    const occurred = operations ? 'coalesce(p.occurred_ms,e.occurred_ms)' : 'e.occurred_ms'
    const evidence = operations ? 'CASE WHEN p.entry_id IS NOT NULL THEN p.evidence_ref ELSE e.evidence_ref END' : 'e.evidence_ref'
    const version = operations ? 'CASE WHEN p.entry_id IS NOT NULL THEN p.planned_version+1 ELSE e.version END' : 'e.version'
    const { rows } = await db.query<{ entry: RegisterRow | null }>(scopedCampaign + `
      SELECT to_jsonb(entry) AS entry FROM actor LEFT JOIN LATERAL (
        SELECT e.id,e.kind,${status} AS status,e.title,e.starts_ms::double precision,e.ends_ms::double precision,
          (${occurred})::double precision AS occurred_ms,${evidence} AS evidence_ref,${version} AS version
        FROM ayn_campaign_fixture.entries e
        ${join}
        WHERE e.workspace_id=actor.workspace_id AND e.campaign_id=actor.campaign_id
          AND e.starts_ms>=$6 AND e.starts_ms<$7
          AND ($8::text IS NULL OR e.kind=$8) AND ($9::text IS NULL OR ${status}=$9)
          AND ($10::bigint IS NULL OR (e.starts_ms,e.id)>($10,$11))
        ORDER BY e.starts_ms,e.id LIMIT $12
      ) entry ON true ORDER BY entry.starts_ms,entry.id COLLATE "C"
    `, [...credentials, dateWib(q.from), dateWib(q.toExclusive), q.kind ?? null, q.status ?? null,
      q.afterAt ? Date.parse(q.afterAt) : null, q.afterId ?? null, campaignRegisterPageLimit + 1])
    if (!rows.length) return c.json({ error: { code: 'not_found' } }, 404)
    const entries = rows.slice(0, campaignRegisterPageLimit).flatMap(({ entry }) => entry ? [{
      id: entry.id, title: entry.title, kind: entry.kind, status: entry.status, version: entry.version,
      planned: { startsAt: iso(entry.starts_ms), endsAt: iso(entry.ends_ms) },
      actual: entry.occurred_ms === null ? null : { occurredAt: iso(entry.occurred_ms), nonPersonalEvidenceRef: entry.evidence_ref },
      links: [],
    }] : [])
    const last = rows.length > campaignRegisterPageLimit ? entries.at(-1) : undefined
    return c.json(campaignRegisterPage.parse({
      synthetic: true, campaignId, timezone: 'Asia/Jakarta', entries,
      next: last ? { afterAt: last.planned.startsAt, afterId: last.id } : null,
    }))
  }
  router.get(route + '/mandate', read)
  router.get(route + '/register', read)
  if (operations) {
    router.get(route + '/reconciliation', async c => {
      const actor = await actorFor(c)
      if (actor instanceof Response) return actor
      const params = new URL(c.req.url).searchParams
      const query = Object.fromEntries(params)
      if (params.size !== Object.keys(query).length) return c.json({ error: { code: 'invalid_request' } }, 400)
      const result = await reconcileFixtureCampaign(operations, actor, query)
      if (result.status === 'invalid_request') return c.json({ error: { code: 'invalid_request' } }, 400)
      if (result.status === 'not_found') return c.json({ error: { code: 'not_found' } }, 404)
      return c.json(campaignReconciliationResult.parse(result))
    })
    router.post(route + '/completion',
      async (c, next) => {
        c.header('Cache-Control', 'no-store')
        if (c.env.APP_MODE !== 'development') return c.json({ error: { code: 'not_found' } }, 404)
        if (!sameOrigin(c)) return c.json({ error: { code: 'forbidden' } }, 403)
        if (new URL(c.req.url).searchParams.size || c.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json')
          return c.json({ error: { code: 'invalid_request' } }, 400)
        await next()
      },
      bodyLimit({ maxSize: 2_048, onError: c => c.json({ error: { code: 'invalid_request' } }, 413) }),
      async c => {
        const actor = await actorFor(c)
        if (actor instanceof Response) return actor
        const result = await completeFixtureCampaignEntry(operations, actor, await c.req.json().catch(() => null))
        if (result.status === 'invalid_request') return c.json({ error: { code: 'invalid_request' } }, 400)
        if (result.status === 'not_found') return c.json({ error: { code: 'not_found' } }, 404)
        if (result.status === 'conflict') return c.json({ error: { code: 'conflict' } }, 409)
        return c.json(campaignCompletionResult.parse(result), result.status === 'recorded' ? 201 : 200)
      })
  }
  return router
}
