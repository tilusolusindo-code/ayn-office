import {describe,expect,it} from 'vitest'
import {agendaInstant,agendaPeriod,dateInput,dateTimeInput,shiftDay} from '../../apps/office/src/agenda-period'

describe('Jakarta calendar display',()=>{
  it('exchanges local midnight and UTC without changing the stored appointment',()=>{
    const start=agendaInstant('2026-12-19T23:45')
    const end=agendaInstant('2026-12-20T00:30')
    expect(start.toISOString()).toBe('2026-12-19T16:45:00.000Z')
    expect(end.toISOString()).toBe('2026-12-19T17:30:00.000Z')
    expect(dateTimeInput(end.toISOString())).toBe('2026-12-20T00:30')
    expect(dateInput(start)).toBe('2026-12-19')
    expect(dateInput(end)).toBe('2026-12-20')
    expect(end.getTime()-start.getTime()).toBe(45*60000)
  })

  it('bounds a Jakarta month and a Monday-first week across month boundaries',()=>{
    const month=agendaPeriod('2026-12-19','month')
    expect(month.first).toBe('2026-12-01')
    expect(month.start.toISOString()).toBe('2026-11-30T17:00:00.000Z')
    expect(month.end.toISOString()).toBe('2026-12-31T17:00:00.000Z')
    const week=agendaPeriod('2027-01-01','week')
    expect([week.first,week.next]).toEqual(['2026-12-28','2027-01-04'])
    expect(shiftDay('2026-12-31',1)).toBe('2027-01-01')
  })

  it('rejects invalid wall timestamps before sending an API mutation',()=>{
    expect(+agendaInstant('2026-02-30T09:00')).toBeNaN()
    expect(+agendaInstant('2026-12-19T09:00Z')).toBeNaN()
  })
})
