/**
 * National electoral analysis primitives.
 *
 * Official election returns are normally sourced at polling-station (TPS) level.
 * Administrative rollups require a verified TPS-to-boundary relationship.
 * No vote totals are inferred or fabricated for RT/RW.
 */
export const electoralAdminLevels = ['national', 'province', 'regency_city', 'district', 'village', 'rw', 'rt'] as const
export type ElectoralAdminLevel = typeof electoralAdminLevels[number]
export const electoralDapilTypes = ['DPR_RI', 'DPRD_PROVINCE', 'DPRD_REGENCY_CITY'] as const
export type ElectoralDapilType = typeof electoralDapilTypes[number]

export type ElectoralDapilDefinition = {
  id: string
  electionYear: number
  electionType: string
  dapilType: ElectoralDapilType
  name: string
  provinceCode: string
  regencyCityCode?: string
  sourceUrl: string
  sourceVersion: string
  verified: boolean
}

export type ElectoralTpsObservation = {
  electionYear: number
  electionType: string
  dapilId?: string
  tpsId: string
  provinceCode: string
  regencyCityCode: string
  districtCode: string
  villageCode: string
  rwCode?: string
  rtCode?: string
  validVotes: number
  candidateVotes?: Readonly<Record<string, number>>
  partyVotes?: Readonly<Record<string, number>>
  boundaryMatch: 'verified' | 'unverified'
  sourceUrl: string
}

export type ElectoralAggregate = {
  key: string
  tpsCount: number
  validVotes: number
  candidateVotes: Record<string, number>
  partyVotes: Record<string, number>
  sourceTpsIds: string[]
}

export type ElectoralAnalysisResult =
  | { status: 'ready'; level: Exclude<ElectoralAdminLevel, 'rt'>; rows: ElectoralAggregate[]; excludedUnverifiedTps: number; electionYear: number; electionType: string }
  | { status: 'not_estimable'; level: 'rt'; reason: string; sourceTpsCount: number; electionYear: number; electionType: string }

function addVotes(target: Record<string, number>, values: Readonly<Record<string, number>> = {}) {
  for (const [key, value] of Object.entries(values)) {
    if (Number.isFinite(value) && value >= 0) target[key] = (target[key] ?? 0) + value
  }
}

function levelKey(row: ElectoralTpsObservation, level: Exclude<ElectoralAdminLevel, 'rt'>): string {
  switch (level) {
    case 'national': return 'ID'
    case 'province': return row.provinceCode
    case 'regency_city': return row.regencyCityCode
    case 'district': return row.districtCode
    case 'village': return row.villageCode
    case 'rw': return row.rwCode ? `${row.villageCode}:${row.rwCode}` : ''
  }
}

/** Aggregate only source TPS records with validated geographic joins. */
export function aggregateElectoralResults(
  observations: readonly ElectoralTpsObservation[],
  level: ElectoralAdminLevel,
  edition: { electionYear: number; electionType: string },
): ElectoralAnalysisResult {
  if (level === 'rt') {
    return {
      status: 'not_estimable',
      level: 'rt',
      reason: 'Rekap resmi suara tidak tersedia sebagai hasil RT. Tampilkan data TPS dan relasi spasial secara terpisah; jangan mengalokasikan suara ke RT.',
      sourceTpsCount: observations.filter(row => row.electionYear === edition.electionYear && row.electionType === edition.electionType).length,
      electionYear: edition.electionYear,
      electionType: edition.electionType,
    }
  }

  const grouped = new Map<string, ElectoralAggregate>()
  let excludedUnverifiedTps = 0
  for (const row of observations) {
    if (row.electionYear !== edition.electionYear || row.electionType !== edition.electionType) continue
    if (row.boundaryMatch !== 'verified') {
      excludedUnverifiedTps++
      continue
    }
    if (!Number.isInteger(row.validVotes) || row.validVotes < 0) continue
    const key = levelKey(row, level)
    if (!key) continue
    const aggregate = grouped.get(key) ?? {
      key, tpsCount: 0, validVotes: 0, candidateVotes: {}, partyVotes: {}, sourceTpsIds: [],
    }
    aggregate.tpsCount++
    aggregate.validVotes += row.validVotes
    addVotes(aggregate.candidateVotes, row.candidateVotes)
    addVotes(aggregate.partyVotes, row.partyVotes)
    aggregate.sourceTpsIds.push(row.tpsId)
    grouped.set(key, aggregate)
  }
  return { status: 'ready', level, rows: [...grouped.values()].sort((a, b) => a.key.localeCompare(b.key)), excludedUnverifiedTps, ...edition }
}

/** Compare only matching election type and year; never mix historical Dapil editions. */
export function selectDapilEdition(
  definitions: readonly ElectoralDapilDefinition[],
  electionYear: number,
  dapilType: ElectoralDapilType,
  electionType: string,
) {
  return definitions.filter(item =>
    item.verified &&
    item.electionYear === electionYear &&
    item.dapilType === dapilType &&
    item.electionType === electionType,
  )
}

/** Aggregate TPS results into one verified Dapil edition without mixing elections. */
export function aggregateElectoralResultsByDapil(
  observations: readonly ElectoralTpsObservation[],
  definitions: readonly ElectoralDapilDefinition[],
  edition: { electionYear: number; electionType: string; dapilType: ElectoralDapilType },
) {
  const allowed = new Set(selectDapilEdition(definitions, edition.electionYear, edition.dapilType, edition.electionType).map(item => item.id))
  const grouped = new Map<string, ElectoralAggregate>()
  let excluded = 0
  for (const row of observations) {
    if (row.electionYear !== edition.electionYear || row.electionType !== edition.electionType) continue
    if (row.boundaryMatch !== 'verified' || !row.dapilId || !allowed.has(row.dapilId) || !Number.isInteger(row.validVotes) || row.validVotes < 0) {
      excluded++
      continue
    }
    const aggregate = grouped.get(row.dapilId) ?? { key: row.dapilId, tpsCount: 0, validVotes: 0, candidateVotes: {}, partyVotes: {}, sourceTpsIds: [] }
    aggregate.tpsCount++
    aggregate.validVotes += row.validVotes
    addVotes(aggregate.candidateVotes, row.candidateVotes)
    addVotes(aggregate.partyVotes, row.partyVotes)
    aggregate.sourceTpsIds.push(row.tpsId)
    grouped.set(row.dapilId, aggregate)
  }
  return { status: 'ready' as const, rows: [...grouped.values()].sort((a, b) => a.key.localeCompare(b.key)), excludedTps: excluded, ...edition }
}
