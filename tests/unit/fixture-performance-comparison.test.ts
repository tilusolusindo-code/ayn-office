import {describe,expect,it} from 'vitest'
import {compareFixturePerformance} from '../../packages/contracts/src/fixture-performance-comparison'

const jan={
  scope:{workspaceId:'fixture-organization',populationId:'fixture-office-agenda',version:'v1'},
  metric:{family:'organizational_performance',id:'fixture-active-agenda-starts',definitionVersion:'v1',unit:'count'},
  period:{cadence:'month',timezone:'Asia/Jakarta',from:'2028-01-01',toExclusive:'2028-02-01'},
  boundary:{datasetId:'fixture-regions',version:'v1',checksumSha256:'a'.repeat(64),areaId:'fixture-north'},
  coverage:{methodVersion:'v1',sourceRevision:'fixture-january',verifiedThrough:'2028-02-01',status:'complete'},
  value:0,
}
const feb={...jan,period:{...jan.period,from:'2028-02-01',toExclusive:'2028-03-01'},
  coverage:{...jan.coverage,sourceRevision:'fixture-february',verifiedThrough:'2028-03-01'},value:3}
const byPeriod=(comparison:unknown=feb,baseline:unknown=jan)=>compareFixturePerformance({
  synthetic:true,axis:'period',baseline,comparison,
})
const byGeography=(comparison:unknown,baseline:unknown=jan)=>compareFixturePerformance({
  synthetic:true,axis:'geography',baseline,comparison,
})

describe('fixture organizational performance comparability',()=>{
  it('compares aligned WIB periods on one area, preserving zero and distinct source revisions',()=>{
    expect(byPeriod()).toMatchObject({kind:'comparable',axis:'period',baseline:0,comparison:3,delta:3,unit:'count',
      evidence:{baseline:{coverage:{sourceRevision:'fixture-january'},period:jan.period},comparison:{coverage:feb.coverage}}})
    expect(byPeriod(jan,feb)).toMatchObject({kind:'comparable',baseline:3,comparison:0,delta:-3})
    expect(byPeriod({...feb,value:0})).toMatchObject({kind:'comparable',delta:0})
  })

  it('compares areas only on one boundary revision and one period, without mixing overall totals with areas',()=>{
    const south={...jan,boundary:{...jan.boundary,areaId:'fixture-south'},value:4}
    expect(byGeography(south)).toMatchObject({kind:'comparable',axis:'geography',delta:4})
    expect(byGeography({...south,period:feb.period})).toEqual({kind:'incomparable',reason:'period_changed'})
    expect(byGeography(jan)).toEqual({kind:'incomparable',reason:'same_area'})
    expect(byGeography({...jan,boundary:{...jan.boundary,areaId:null}})).toEqual({kind:'incomparable',reason:'area_changed'})
    expect(byPeriod({...feb,boundary:south.boundary})).toEqual({kind:'incomparable',reason:'area_changed'})
  })

  it('refuses changed metric, unit, population, workspace, coverage method and boundary bases without emitting values',()=>{
    for(const [comparison,reason] of [
      [{...feb,metric:{...feb.metric,id:'fixture-pora-completions'}},'metric_changed'],
      [{...feb,metric:{...feb.metric,definitionVersion:'v2'}},'metric_changed'],
      [{...feb,metric:{...feb.metric,unit:'basis_points'}},'metric_changed'],
      [{...feb,scope:{...feb.scope,populationId:'fixture-another-population'}},'scope_changed'],
      [{...feb,scope:{...feb.scope,workspaceId:'fixture-another-workspace'}},'scope_changed'],
      [{...feb,coverage:{...feb.coverage,methodVersion:'v2'}},'coverage_changed'],
      [{...feb,boundary:{...feb.boundary,version:'v2'}},'boundary_changed'],
      [{...feb,boundary:{...feb.boundary,checksumSha256:'b'.repeat(64)}},'boundary_changed'],
    ] as const) expect(byPeriod(comparison)).toEqual({kind:'incomparable',reason})
    // Re-projecting both sides under identical, already authorized boundary evidence is a new comparison.
    const basis={...jan.boundary,version:'v2',checksumSha256:'b'.repeat(64)}
    expect(byPeriod({...feb,boundary:basis},{...jan,boundary:basis})).toMatchObject({kind:'comparable',delta:3})
  })

  it('distinguishes measured zero from absent sources, stale coverage and partial observations',()=>{
    for(const change of [
      {value:null},
      {coverage:{...feb.coverage,status:'unavailable'}},
      {coverage:{...feb.coverage,status:'partial'}},
      {coverage:{...feb.coverage,verifiedThrough:'2028-02-29'}},
      {coverage:{...feb.coverage,verifiedThrough:null}},
    ]) expect(byPeriod({...feb,...change})).toEqual({kind:'unavailable',reason:'incomplete_coverage'})
  })

  it('checks period cadence and rejects malformed, cross-domain or nonsynthetic evidence',()=>{
    const quarter={...feb,period:{...feb.period,cadence:'quarter',from:'2028-04-01',toExclusive:'2028-07-01'}}
    expect(byPeriod(quarter)).toEqual({kind:'incomparable',reason:'period_changed'})
    expect(byPeriod(jan)).toEqual({kind:'incomparable',reason:'same_period'})
    for(const comparison of [
      {...feb,period:{...feb.period,toExclusive:'2028-02-29'}},
      {...feb,period:{...feb.period,timezone:'UTC'}},
      {...feb,metric:{...feb.metric,family:'electoral'}},
      {...feb,boundary:{...feb.boundary,checksumSha256:'unknown'}},
    ]) expect(byPeriod(comparison)).toEqual({kind:'unavailable',reason:'invalid_evidence'})
    expect(compareFixturePerformance({synthetic:false,axis:'period',baseline:jan,comparison:feb}))
      .toEqual({kind:'unavailable',reason:'invalid_evidence'})
  })
})
