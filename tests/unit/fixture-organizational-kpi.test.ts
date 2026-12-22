import { expect, it } from 'vitest'
import { evaluateFixtureOrganizationalKpi as evaluate } from '../../packages/contracts/src/fixture-organizational-kpi'

const office = { level: 'workspace', workspaceId: 'fixture-office' } as const
const records = { level: 'division', workspaceId: 'fixture-office', divisionId: 'fixture-records' } as const
const officeAuthority = { synthetic: true, scope: office, reviewMandateId: 'fixture-office-review-mandate' } as const
const divisionAuthority = { synthetic: true, scope: records, reviewMandateId: 'fixture-division-review-mandate' } as const
const evidence = {
  synthetic: true, scope: office, definition: { workspaceId: office.workspaceId, definitionId: 'fixture-office-output' },
  definitionVersion: 'v1', period: { from: '2026-02-01', toExclusive: '2026-03-01', timezone: 'Asia/Jakarta' },
  coverage: 'complete', verifiedThroughExclusive: '2026-03-01', observation: 5,
  sourceId: 'fixture-office-observations', sourceRevision: 'fixture-office-r1',
  methodId: 'fixture-office-output-count', reviewerId: 'fixture-office-reviewer',
} as const
const divisionEvidence = {
  ...evidence, scope: records, definition: { workspaceId: records.workspaceId, definitionId: 'fixture-division-delay' },
  sourceId: 'fixture-division-observations', sourceRevision: 'fixture-division-r1',
  methodId: 'fixture-division-late-share', reviewerId: 'fixture-division-reviewer', observation: 1000,
} as const

it('pins synthetic source, version, method, baseline, target and review to a descriptive result', () => {
  expect(evaluate(evidence, officeAuthority)).toMatchObject({
    kind: 'evaluated', unit: 'count', claim: 'descriptive_indicator_not_causal_evidence',
    baseline: { value: 2, period: { from: '2026-01-01', toExclusive: '2026-02-01' } },
    target: { value: 5, direction: 'at_least' }, observation: 5, deltaFromBaseline: 3, targetMet: true,
    evidence: { sourceId: evidence.sourceId, methodId: evidence.methodId,
      sourceRevision: evidence.sourceRevision, reviewerId: evidence.reviewerId },
  })
})

it('keeps exact division scope separate from a workspace and all other divisions', () => {
  expect(evaluate(divisionEvidence, divisionAuthority)).toMatchObject({
    kind: 'evaluated', scope: records, unit: 'basis_points', targetMet: true, deltaFromBaseline: -200,
    target: { value: 1000, direction: 'at_most' },
  })
  for (const denied of [
    evaluate(divisionEvidence, officeAuthority), evaluate(evidence, divisionAuthority),
    evaluate(divisionEvidence, { ...divisionAuthority, scope: { ...records, divisionId: 'fixture-other' } }),
    evaluate(divisionEvidence, { ...divisionAuthority, scope: { ...records, workspaceId: 'fixture-other' } }),
    evaluate(divisionEvidence, { ...divisionAuthority, reviewMandateId: 'fixture-wrong-mandate' }),
    evaluate({ ...divisionEvidence, definition: { ...divisionEvidence.definition, workspaceId: 'fixture-other' } }, divisionAuthority),
    evaluate(divisionEvidence, null),
  ]) expect(denied).toEqual({ kind: 'not_found' })
})

it('distinguishes verified zero from missing, stale and partial coverage without disclosing a misleading value', () => {
  expect(evaluate({ ...evidence, observation: 0 }, officeAuthority)).toMatchObject({
    kind: 'evaluated', observation: 0, deltaFromBaseline: -2, targetMet: false,
  })
  for (const sample of [
    { ...evidence, observation: null }, { ...evidence, coverage: 'partial' },
    { ...evidence, coverage: 'unavailable', observation: 0 },
    { ...evidence, verifiedThroughExclusive: null }, { ...evidence, verifiedThroughExclusive: '2026-02-28' },
  ]) expect(evaluate(sample, officeAuthority)).toEqual({ kind: 'unavailable', reason: 'incomplete_coverage' })
})

it('rejects alternate reviewers, source revisions, versions, user targets, and invalid periods or units', () => {
  for (const sample of [
    { ...evidence, reviewerId: 'fixture-unreviewed' }, { ...evidence, methodId: 'fixture-another-method' },
    { ...evidence, sourceId: 'fixture-unapproved-source' }, { ...evidence, sourceRevision: 'fixture-new-source' },
    { ...evidence, definitionVersion: 'v2' }, { ...evidence, target: 0 },
    { ...evidence, period: { ...evidence.period, from: '2026-01-01' } },
    { ...evidence, period: { ...evidence.period, toExclusive: '2026-03-02' } },
    { ...evidence, period: { ...evidence.period, timezone: 'UTC' } },
    { ...evidence, observation: -1 }, { ...evidence, synthetic: false },
  ]) expect(evaluate(sample, officeAuthority)).toEqual({ kind: 'unavailable', reason: 'invalid_evidence' })
  expect(evaluate({ ...divisionEvidence, observation: 10_001 }, divisionAuthority)).toEqual({
    kind: 'unavailable', reason: 'invalid_evidence',
  })
})

it('does not let callers mutate the approved fixture definition by modifying a previous result', () => {
  const previous = evaluate(evidence, officeAuthority)
  if (previous.kind !== 'evaluated') throw new Error('Fixture not evaluated')
  Object.assign(previous.scope, { workspaceId: 'fixture-wrong' })
  Object.assign(previous.baseline.period, { from: '2025-01-01' })
  expect(evaluate(evidence, officeAuthority)).toMatchObject({
    kind: 'evaluated', scope: office, baseline: { period: { from: '2026-01-01' } },
  })
})
