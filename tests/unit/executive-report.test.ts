import {describe,expect,it} from 'vitest'
import {executiveReportMandates,reportAgenda,reportMonthAgenda,reportApprovals,reportBalance,reportScope,reportTasks} from '../../apps/office/src/executive-report-model'

type Mandate=Parameters<typeof executiveReportMandates>[0][number]
type AgendaEntry=Parameters<typeof reportAgenda>[0][number]
const mandate:Mandate={id:'office',workspaceId:'ws',workspaceName:'Kantor sintetis',eventId:null,eventName:null,divisionId:null,divisionName:null,role:'owner',expiresAt:'2030-01-01T00:00:00Z'}
const time=(value:string)=>new Date(value)

describe('executive report',()=>{
  it('permits only office-wide owner or assistant mandates',()=>{
    expect(executiveReportMandates([mandate,{...mandate,id:'assistant',role:'assistant',workspaceId:'other'},
      {...mandate,id:'event',eventId:'evt'},{...mandate,id:'division',divisionId:'div'},
      {...mandate,id:'member',role:'member'},{...mandate,id:'treasurer',role:'treasurer'}]).map(x=>x.id)).toEqual(['office','assistant'])
  })
  it('does not count private, cancelled or boundary-only agenda items',()=>{
    const sample={id:'one',startsAt:'2027-02-02T16:00:00Z',endsAt:'2027-02-02T18:00:00Z',status:'scheduled',visibility:'office'} as AgendaEntry
    const entries:AgendaEntry[]=[sample,{...sample,id:'two',visibility:'principal'},{...sample,id:'three',status:'cancelled'},
      {...sample,id:'four',endsAt:'2027-02-02T17:00:00Z'},{...sample,id:'five',startsAt:'2027-02-03T17:00:00Z',endsAt:'2027-02-03T18:00:00Z'}]
    expect(reportAgenda(entries,time('2027-02-02T17:00:00Z'),time('2027-02-03T17:00:00Z'))).toBe(1)
  })
  it('counts only active office starts in the selected WIB month, distinguishing known zero from no coverage',()=>{
    const first={id:'first',startsAt:'2026-11-30T17:00:00Z',endsAt:'2026-11-30T18:00:00Z',status:'scheduled',visibility:'office'} as AgendaEntry
    const entries=[first,{...first,id:'older',startsAt:'2026-11-30T16:59:59Z'},
      {...first,id:'next',startsAt:'2026-12-31T17:00:00Z'},
      {...first,id:'private',visibility:'principal' as const},
      {...first,id:'cancelled',status:'cancelled' as const}]
    expect(reportMonthAgenda(entries,'ws','2026-12',false)).toBe(1)
    expect(reportMonthAgenda([],'ws','2026-12',false)).toBeNull()
    expect(reportMonthAgenda([],'ws','2026-12',true)).toBe(0)
  })
  it('counts only allowed decisions and excludes completed tasks from overdue',()=>{
    expect(reportTasks([{status:'in_progress',dueAt:'2027-02-02T16:00:00Z'},
      {status:'completed',dueAt:'2027-02-02T16:00:00Z'},{status:'submitted',dueAt:'2027-02-02T17:00:00Z'}],time('2027-02-02T17:00:00Z'))).toEqual({open:2,overdue:1,submitted:1})
    expect(reportApprovals([{status:'pending',reviewAvailable:true,allowedActions:['reject']},
      {status:'pending',reviewAvailable:false,allowedActions:['approve']},
      {status:'pending',reviewAvailable:true,allowedActions:['withdraw']},
      {status:'approved',reviewAvailable:true,allowedActions:['approve']}])).toBe(1)
  })
  it('labels incomplete pages and retains exact large balances',()=>{
    expect(reportScope('cursor')).toMatch(/bukan total/)
    expect(reportScope(null)).toMatch(/Seluruh hasil/)
    expect(reportBalance({income:'90071992547409931',expense:'90071992547409930'})).toBe(1n)
  })
})
