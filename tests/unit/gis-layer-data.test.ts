import { describe,expect,it } from 'vitest'
import type { AgendaEntry } from '../../packages/contracts/src/agenda'
import { gisActiveRange,gisAgendaPoints,gisCoverage,gisDateRange } from '../../apps/office/src/gis-layer-data'

describe('Smart GIS source and time filtering',()=>{
  it('uses WIB half-open bounds, includes overlaps, and rejects impossible dates',()=>{
    expect(gisDateRange('2026-12-20')).toEqual({from:'2026-12-19T17:00:00.000Z',to:'2026-12-20T17:00:00.000Z'})
    expect(gisDateRange('2026-02-29')).toBeNull()
    expect(gisDateRange('2026-12-21','2026-12-20')).toBeNull()
    expect(gisDateRange('2026-12-01','2027-01-01')).toEqual({from:'2026-11-30T17:00:00.000Z',to:'2027-01-01T17:00:00.000Z'})
    expect(gisDateRange('2026-12-01','2027-01-02')).toBeNull()
    const input=[
      {startsAt:'2026-12-19T16:59:00.000Z',endsAt:'2026-12-19T17:00:00.000Z'},
      {startsAt:'2026-12-19T16:59:00.000Z',endsAt:'2026-12-19T17:01:00.000Z'},
      {startsAt:'2026-12-20T17:00:00.000Z',endsAt:'2026-12-20T17:01:00.000Z'},
    ]
    expect(gisActiveRange(input,'2026-12-20')).toEqual([input[1]])
    expect(gisActiveRange(input,'2026-12-20','2026-12-21')).toEqual(input.slice(1))
    expect(gisActiveRange(input,'')).toEqual(input)
  })
  it('projects only located, active office agenda labels, not private data',()=>{
    const base:AgendaEntry={id:'a',title:'Title',status:'scheduled',visibility:'office',location:'Confidential venue text',locationId:'balai-utara',
      notes:'Confidential note',startsAt:'2026-12-19T17:00:00.000Z',endsAt:'2026-12-19T17:02:00.000Z',version:1,hasConflict:false}
    expect(gisAgendaPoints([base,{...base,id:'b',visibility:'principal'},{...base,id:'c',status:'cancelled'},{...base,id:'d',locationId:null}]))
      .toEqual([{id:'a',name:'Title',locationId:'balai-utara'}])
  })
  it('counts sources separately and deduplicates shared catalogue points per region',()=>{
    const coverage=gisCoverage([{locationId:'balai-utara'},{locationId:'balai-utara'},{locationId:null}],
      [{locationId:'balai-utara'},{locationId:'taman-selatan'}])
    expect(coverage).toEqual({north:{pora:2,agenda:1,points:1},south:{pora:0,agenda:1,points:1}})
  })

})
