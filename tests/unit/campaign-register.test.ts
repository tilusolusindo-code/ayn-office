import { describe, expect, it } from 'vitest'
import {
  campaignEffectiveMandate, campaignEffectiveMandatePath, campaignRegisterEntry,
  campaignRegisterPage, campaignRegisterPath, campaignRegisterQuery,
} from '../../packages/contracts/src/campaign-register'

const asOf = '2026-12-20T04:30:00.000Z'
const expiresAt = '2026-12-20T05:00:00.000Z'
const query = { from: '2026-12-01', toExclusive: '2027-01-01' }
const entry = {
  id: 'fixture-visit-1', title: 'Simulasi kunjungan', kind: 'visit', status: 'planned',
  planned: { startsAt: asOf, endsAt: expiresAt }, actual: null,
  links: [{ kind: 'fixture_location', id: 'fixture-place' }], version: 1,
}
const mandate = {
  synthetic: true, campaignId: 'fixture-campaign', mandateId: 'fixture-mandate',
  workspaceId: 'fixture-workspace', eventId: 'fixture-event', divisionId: null, role: 'event_lead',
  asOf, expiresAt, allowedActions: ['read_register'],
}

describe('synthetic campaign register contract (unmounted)', () => {
  it('uses existing identifier shape for mandates and encoded route parameters', () => {
    expect(campaignRegisterPath('m/a', 'fixture-campaign')).toBe('/api/v1/campaigns/m%2Fa/fixture-campaign/register')
    expect(campaignEffectiveMandatePath('m/a', 'fixture-campaign')).toBe('/api/v1/campaigns/m%2Fa/fixture-campaign/mandate')
  })
  it('checks bounded half-open WIB periods, paired cursor and unknown keys', () => {
    expect(campaignRegisterQuery.safeParse(query).success).toBe(true)
    expect(campaignRegisterQuery.safeParse({ ...query, afterAt: asOf, afterId: 'fixture-visit-1' }).success).toBe(true)
    for (const invalid of [
      { ...query, toExclusive: query.from },
      { ...query, toExclusive: '2027-05-01' },
      { ...query, from: '2026-02-30' },
      { ...query, afterId: 'fixture-visit-1' },
      { ...query, recipient: 'unexpected' },
    ]) expect(campaignRegisterQuery.safeParse(invalid).success).toBe(false)
  })
  it('keeps read-only effective mandate output bounded and active', () => {
    expect(campaignEffectiveMandate.safeParse(mandate).success).toBe(true)
    for (const invalid of [
      { ...mandate, role: 'campaign_admin' },
      { ...mandate, eventId: null, divisionId: 'fixture-division' },
      { ...mandate, expiresAt: asOf },
      { ...mandate, allowedActions: ['read_register', 'create_visit'] },
      { ...mandate, email: 'synth@example.invalid' },
    ]) expect(campaignEffectiveMandate.safeParse(invalid).success).toBe(false)
  })
  it('rejects unknown or private payload fields and inconsistent realization', () => {
    expect(campaignRegisterEntry.safeParse(entry).success).toBe(true)
    expect(campaignRegisterEntry.safeParse({ ...entry, status: 'completed',
      actual: { occurredAt: expiresAt, nonPersonalEvidenceRef: 'fixture-proof' } }).success).toBe(true)
    for (const invalid of [
      { ...entry, status: 'completed' },
      { ...entry, actual: { occurredAt: expiresAt, nonPersonalEvidenceRef: null } },
      { ...entry, planned: { startsAt: expiresAt, endsAt: asOf } },
      { ...entry, links: [{ kind: 'fixture_location', id: 'fixture-place', latitude: 12 }] },
      { ...entry, links: [{ kind: 'fixture_location', id: 'actual-location' }] },
      { ...entry, links: [...entry.links, ...entry.links] },
      { ...entry, voterId: 'unexpected' },
    ]) expect(campaignRegisterEntry.safeParse(invalid).success).toBe(false)
  })
  it('recognizes only explicitly synthetic pages and distinct register rows', () => {
    const page = { synthetic: true, campaignId: 'fixture-campaign', timezone: 'Asia/Jakarta', entries: [entry], next: null }
    expect(campaignRegisterPage.safeParse(page).success).toBe(true)
    expect(campaignRegisterPage.safeParse({ ...page, entries: [entry, entry] }).success).toBe(false)
    expect(campaignRegisterPage.safeParse({ ...page, synthetic: false }).success).toBe(false)
  })
})
