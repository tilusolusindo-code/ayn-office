import { expect, test } from 'vitest'
import { agendaDayEntries, agendaPeriod } from '../../apps/office/src/agenda-period'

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
