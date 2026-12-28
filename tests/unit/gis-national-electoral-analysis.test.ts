import { describe, expect, it } from 'vitest'
import { aggregateElectoralResults, aggregateElectoralResultsByDapil, selectDapilEdition, type ElectoralTpsObservation } from '../../apps/office/src/gis-electoral-analysis'

const sample: ElectoralTpsObservation[] = [
  { electionYear: 2024, electionType: 'legislative', tpsId: 'TPS-1', provinceCode: '31', regencyCityCode: '3171', districtCode: '317101', villageCode: '3171011001', rwCode: '004', rtCode: '002', validVotes: 120, candidateVotes: { A: 70 }, partyVotes: { X: 80 }, boundaryMatch: 'verified', sourceUrl: 'https://source.example/tps-1' },
  { electionYear: 2024, electionType: 'legislative', tpsId: 'TPS-2', provinceCode: '31', regencyCityCode: '3171', districtCode: '317101', villageCode: '3171011001', rwCode: '004', rtCode: '003', validVotes: 90, candidateVotes: { A: 40 }, partyVotes: { X: 50 }, boundaryMatch: 'verified', sourceUrl: 'https://source.example/tps-2' },
  { electionYear: 2024, electionType: 'legislative', tpsId: 'TPS-3', provinceCode: '32', regencyCityCode: '3273', districtCode: '327301', villageCode: '3273011001', validVotes: 60, boundaryMatch: 'unverified', sourceUrl: 'https://source.example/tps-3' },
]

describe('national electoral analysis', () => {
  it('aggregates validated TPS records to administrative levels', () => {
    const result = aggregateElectoralResults(sample, 'village', { electionYear: 2024, electionType: 'legislative' })
    expect(result.status).toBe('ready')
    if (result.status !== 'ready') return
    expect(result.rows).toHaveLength(1)
    expect(result.rows[0]).toMatchObject({ key: '3171011001', tpsCount: 2, validVotes: 210, candidateVotes: { A: 110 }, partyVotes: { X: 130 } })
    expect(result.excludedUnverifiedTps).toBe(1)
  })

  it('does not fabricate vote totals at RT level', () => {
    const result = aggregateElectoralResults(sample, 'rt', { electionYear: 2024, electionType: 'legislative' })
    expect(result.status).toBe('not_estimable')
    if (result.status !== 'not_estimable') return
    expect(result.sourceTpsCount).toBe(3)
    expect(result.reason).toContain('jangan mengalokasikan suara ke RT')
  })

  it('aggregates only TPS assigned to a verified Dapil edition', () => {
    const definitions = [
      { id: 'dapil-a', electionYear: 2024, electionType: 'legislative', dapilType: 'DPR_RI' as const, name: 'Dapil A', provinceCode: '31', sourceUrl: 'https://source.example/a', sourceVersion: 'final', verified: true },
      { id: 'dapil-b', electionYear: 2024, electionType: 'legislative', dapilType: 'DPR_RI' as const, name: 'Dapil B', provinceCode: '31', sourceUrl: 'https://source.example/b', sourceVersion: 'draft', verified: false },
    ]
    const rows = sample.map(row => ({ ...row, dapilId: 'dapil-a' }))
    const result = aggregateElectoralResultsByDapil(rows, definitions, { electionYear: 2024, electionType: 'legislative', dapilType: 'DPR_RI' })
    expect(result.rows).toHaveLength(1)
    expect(result.rows[0]).toMatchObject({ key: 'dapil-a', tpsCount: 2, validVotes: 210 })
    expect(result.excludedTps).toBe(1)
  })

  it('keeps Dapil editions separate by year, type, and verified source', () => {
    const definitions = [
      { id: 'a', electionYear: 2024, electionType: 'legislative', dapilType: 'DPR_RI' as const, name: 'DKI I', provinceCode: '31', sourceUrl: 'https://source.example/a', sourceVersion: '2024-final', verified: true },
      { id: 'b', electionYear: 2024, electionType: 'legislative', dapilType: 'DPR_RI' as const, name: 'DKI II', provinceCode: '31', sourceUrl: 'https://source.example/b', sourceVersion: 'draft', verified: false },
      { id: 'c', electionYear: 2019, electionType: 'legislative', dapilType: 'DPR_RI' as const, name: 'DKI I', provinceCode: '31', sourceUrl: 'https://source.example/c', sourceVersion: '2019-final', verified: true },
    ]
    expect(selectDapilEdition(definitions, 2024, 'DPR_RI', 'legislative').map(item => item.id)).toEqual(['a'])
  })
})
