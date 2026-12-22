import { z } from 'zod'

const fixtureId = z.string().regex(/^fixture-[a-z0-9-]{1,60}$/)
const day = z.iso.date().refine(value => value >= '2000-01-01' && value <= '2100-01-01')
const scope = z.discriminatedUnion('level', [
  z.strictObject({ level: z.literal('workspace'), workspaceId: fixtureId }),
  z.strictObject({ level: z.literal('division'), workspaceId: fixtureId, divisionId: fixtureId }),
])
const definitionScope = z.strictObject({ workspaceId: fixtureId, definitionId: fixtureId })
const authority = z.strictObject({ synthetic: z.literal(true), scope, reviewMandateId: fixtureId })
const time = z.strictObject({ from: day, toExclusive: day, timezone: z.literal('Asia/Jakarta') })
const input = z.strictObject({
  synthetic: z.literal(true),
  scope, definition: definitionScope, definitionVersion: z.literal('v1'),
  period: time, sourceId: fixtureId, sourceRevision: fixtureId,
  methodId: fixtureId, reviewerId: fixtureId,
  coverage: z.enum(['complete', 'partial', 'unavailable']),
  verifiedThroughExclusive: day.nullable(),
  observation: z.number().int().nonnegative().nullable(),
})

type Scope = z.infer<typeof scope>
const sameScope = (a: Scope, b: Scope) => a.workspaceId === b.workspaceId && (
  a.level === 'workspace' ? b.level === 'workspace' : b.level === 'division' && a.divisionId === b.divisionId
)
const month = (period: z.infer<typeof time>) => {
  if (!period.from.endsWith('-01') || period.from >= '2100-01-01') return false
  const year = Number(period.from.slice(0, 4))
  const nextMonth = Number(period.from.slice(5, 7))
  return new Date(Date.UTC(year, nextMonth, 1)).toISOString().slice(0, 10) === period.toExclusive
}

type Definition = Readonly<{
  scope: Scope; unit: 'count' | 'basis_points'; baseline: number; target: number;
  baselinePeriod: Readonly<z.infer<typeof time>>; reviewerId: string; reviewMandateId: string; methodId: string;
  sourceId: string; sourceRevision: string; definitionVersion: 'v1'; direction: 'at_least' | 'at_most';
}>

// Reviewed test fixtures only. Not approved organizational policy, a production KPI,
// empirical data, or a definition that can be created/replaced by API input.
const definitions: ReadonlyMap<string, Definition> = new Map<string, Definition>([
  ['fixture-office-output', {
    scope: { level: 'workspace', workspaceId: 'fixture-office' },
    unit: 'count', baseline: 2, target: 5, direction: 'at_least',
    baselinePeriod: { from: '2026-01-01', toExclusive: '2026-02-01', timezone: 'Asia/Jakarta' },
    reviewerId: 'fixture-office-reviewer', reviewMandateId: 'fixture-office-review-mandate',
    methodId: 'fixture-office-output-count', sourceId: 'fixture-office-observations',
    sourceRevision: 'fixture-office-r1', definitionVersion: 'v1',
  }],
  ['fixture-division-delay', {
    scope: { level: 'division', workspaceId: 'fixture-office', divisionId: 'fixture-records' },
    unit: 'basis_points', baseline: 1200, target: 1000, direction: 'at_most',
    baselinePeriod: { from: '2026-01-01', toExclusive: '2026-02-01', timezone: 'Asia/Jakarta' },
    reviewerId: 'fixture-division-reviewer', reviewMandateId: 'fixture-division-review-mandate',
    methodId: 'fixture-division-late-share', sourceId: 'fixture-division-observations',
    sourceRevision: 'fixture-division-r1', definitionVersion: 'v1',
  }],
])

/**
 * Pure fixture projection. verifiedAuthority must come from trusted internal fixture code.
 * This function does not resolve or grant real mandates or prove source counts. Its caller
 * must verify effective scope and evidence provenance before any future runtime integration.
 */
export function evaluateFixtureOrganizationalKpi(value: unknown, verifiedAuthority: unknown) {
  const access = authority.safeParse(verifiedAuthority)
  const parsed = input.safeParse(value)
  if (!access.success) return { kind: 'not_found' } as const
  if (!parsed.success) return { kind: 'unavailable', reason: 'invalid_evidence' } as const
  const evidence = parsed.data
  const def = definitions.get(evidence.definition.definitionId)
  if (!def || evidence.definition.workspaceId !== evidence.scope.workspaceId ||
      !sameScope(access.data.scope, evidence.scope) || !sameScope(def.scope, evidence.scope) ||
      def.reviewMandateId !== access.data.reviewMandateId) return { kind: 'not_found' } as const
  if (evidence.definitionVersion !== def.definitionVersion || def.reviewerId !== evidence.reviewerId ||
      def.methodId !== evidence.methodId || def.sourceId !== evidence.sourceId ||
      def.sourceRevision !== evidence.sourceRevision || !month(evidence.period) ||
      evidence.period.from < def.baselinePeriod.toExclusive ||
      (def.unit === 'basis_points' && evidence.observation !== null && evidence.observation > 10_000))
    return { kind: 'unavailable', reason: 'invalid_evidence' } as const

  if (evidence.coverage !== 'complete' || evidence.observation === null ||
      evidence.verifiedThroughExclusive === null || evidence.verifiedThroughExclusive < evidence.period.toExclusive)
    return { kind: 'unavailable', reason: 'incomplete_coverage' } as const

  return {
    kind: 'evaluated', synthetic: true, scope: structuredClone(def.scope),
    claim: 'descriptive_indicator_not_causal_evidence', period: evidence.period, unit: def.unit,
    indicator: { id: evidence.definition.definitionId, version: def.definitionVersion },
    baseline: { value: def.baseline, period: { ...def.baselinePeriod } },
    target: { value: def.target, direction: def.direction },
    observation: evidence.observation, deltaFromBaseline: evidence.observation - def.baseline,
    targetMet: def.direction === 'at_least' ? evidence.observation >= def.target : evidence.observation <= def.target,
    evidence: {
      sourceId: def.sourceId, sourceRevision: def.sourceRevision, methodId: def.methodId,
      reviewerId: def.reviewerId, verifiedThroughExclusive: evidence.verifiedThroughExclusive,
    },
  } as const
}
