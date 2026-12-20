import { expect, test } from 'vitest'
import { activeAgendaRanges,agendaDayEntries,agendaHasMarker,agendaPeriod } from '../../apps/office/src/agenda-period'

test('WIB timeline sorts overnight and same-day entries while excluding exact outer boundaries',()=>{
  const day=agendaPeriod('2026-12-20','day')
  const item=(id:string,startsAt:string,endsAt:string)=>({id,startsAt,endsAt})
  const entries=[
    item('later','2026-12-20T10:00:00+07:00','2026-12-20T11:00:00+07:00'),
    item('overnight','2026-12-19T23:30:00+07:00','2026-12-20T00:40:00+07:00'),
    item('starts-next-day','2026-12-21T00:00:00+07:00','2026-12-21T01:00:00+07:00'),
    item('morning','2026-12-20T02:00:00Z','2026-12-20T02:30:00Z'),
    item('ends-at-start','2026-12-19T23:00:00+07:00','2026-12-20T00:00:00+07:00'),
  ]
  expect(agendaDayEntries(entries,day.start,day.end).map(entry=>entry.id)).toEqual(['overnight','morning','later'])
  expect(entries[0]?.id).toBe('later')
})

test('active calendar markers include only persisted occurrences with actual WIB overlap',()=>{
  const overlap=(date:string,entries:Parameters<typeof activeAgendaRanges>[0])=>{
    const {start,end}=agendaPeriod(date,'day')
    return agendaHasMarker(activeAgendaRanges(entries),start,end)
  }
  const first={status:'scheduled',startsAt:'2026-12-19T23:45:00+07:00',endsAt:'2026-12-20T00:00:00+07:00'}
  const second={status:'scheduled',startsAt:'2026-12-20T17:00:00Z',endsAt:'2026-12-20T17:45:00Z'}
  const cancelled={status:'cancelled',startsAt:'2026-12-20T09:00:00+07:00',endsAt:'2026-12-20T10:00:00+07:00'}
  expect(overlap('2026-12-19',[first,second,cancelled])).toBe(true)
  expect(overlap('2026-12-20',[first,second,cancelled])).toBe(false)
  expect(overlap('2026-12-21',[first,second,cancelled])).toBe(true)
  expect(overlap('2026-12-28',[first,second,cancelled])).toBe(false)
})
