import {describe,expect,it} from 'vitest'
import {compareFixtureReplay} from '../../packages/contracts/src/fixture-replay-comparison'
import type {ReplayReceipt} from '../../packages/contracts/src/fixture-replay-comparison'
import {versionedGisReplayResponse} from '../../packages/contracts/src/versioned-gis-fixture'

function receipt(year:number,n:number,id:string):ReplayReceipt {
  const period={from:year+'-01-01',toExclusive:(year+1)+'-01-01'}
  const before={
    boundary:{datasetId:'fixture-boundary',boundaryVersion:'fixture-older',status:'temporary',crs:'EPSG:4326',validFrom:'2026-01-01',validUntil:null},
    total:n+2,mapped:n+1,
    byArea:[{areaId:'north',counts:{office_agenda:n,pora:0,campaign:0}},{areaId:'south',counts:{office_agenda:0,pora:1,campaign:0}}],
    unmatched:{missing:1,outside:0,edge:0,overlap:0},
  }
  const release={origin:'synthetic_fixture',releaseId:'old-release',releasedOn:'2026-01-01',attribution:'Fixture boundary',usage:'fixture_only'}
  return versionedGisReplayResponse.parse({
    requestId:id.repeat(64),processedAt:'2028-01-02T03:00:00.000Z',payload:{
      synthetic:true,kind:'recorded_activity',period,timezone:'Asia/Jakarta',definition:'fixture-activity-boundary-replay-v1',
      source:{datasetId:'fixture-history',datasetVersion:'source-v1'},factsCutoff:'2028-01-01T17:00:00.000Z',
      before,after:{...before,boundary:{...before.boundary,boundaryVersion:'fixture-newer'}},
      provenance:{before:{release,checksumSha256:'a'.repeat(64)},after:{release:{...release,releaseId:'new-release'},checksumSha256:'b'.repeat(64)}},
      addedAreaIds:[],removedAreaIds:[],changed:{movedBetweenAreas:0,gainedArea:0,lostArea:0,unmappedReasonChanged:0},
    },
  })
}
const side=(receipt:ReplayReceipt,areaId='north',projection:'before'|'after'='before')=>({receipt,areaId,projection})
describe('authorized organizational replay comparison',()=>{
  it('compares like periods and neighboring areas without mixing the PORA and Agenda layers',()=>{
    const basis=receipt(2026,2,'1'),later=receipt(2027,4,'2')
    expect(compareFixtureReplay('period','office_agenda',side(basis),side(later))).toMatchObject({
      kind:'comparable',delta:2,a:{value:2,mappedTotal:3,recordedTotal:4,unmatched:{missing:1}},b:{value:4},
    })
    expect(compareFixtureReplay('geography','office_agenda',side(basis),side(basis,'south'))).toMatchObject({
      kind:'comparable',delta:-2,b:{value:0},
    })
    expect(compareFixtureReplay('geography','pora',side(basis),side(basis,'south'))).toMatchObject({kind:'comparable',delta:1})
  })
  it('refuses mixed bases and never replaces missing geography with zero',()=>{
    const basis=receipt(2026,2,'1'),later=receipt(2027,4,'2')
    expect(compareFixtureReplay('geography','office_agenda',side(basis),side(basis,'unknown'))).toEqual({kind:'unavailable'})
    expect(compareFixtureReplay('period','office_agenda',side(basis),side(later,'north','after'))).toEqual({kind:'incomparable',reason:'boundary'})
    expect(compareFixtureReplay('geography','office_agenda',side(basis),side(later,'south'))).toEqual({kind:'incomparable',reason:'period'})
    expect(compareFixtureReplay('period','office_agenda',side(basis),side(later,'south'))).toEqual({kind:'incomparable',reason:'area'})
    expect(compareFixtureReplay('period','office_agenda',side(basis),side(basis))).toEqual({kind:'incomparable',reason:'period'})
    basis.payload.factsCutoff=later.payload.factsCutoff='2026-12-31T16:59:59.999Z'
    expect(compareFixtureReplay('period','office_agenda',side(basis),side(later))).toEqual({kind:'unavailable'})
    later.payload.factsCutoff='2028-01-02T17:00:00.000Z'
    expect(compareFixtureReplay('period','office_agenda',side(basis),side(later))).toEqual({kind:'incomparable',reason:'source'})
  })
})
