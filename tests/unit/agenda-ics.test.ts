import { describe,expect,it } from 'vitest'
import { agendaIcs } from '../../apps/office/src/agenda-ics'

const when=new Date('2026-12-20T02:00:00Z')
const item={id:'demo-1',title:'Rapat à, tim; A\\B\r\nUID:ngawur '+ '😭'.repeat(26),
  startsAt:'2026-12-20T09:30:00+07:00',endsAt:'2026-12-20T10:30:00+07:00',
  status:'scheduled' as const,visibility:'office' as const,notes:'JANGAN CATAT',location:'JANGAN CATAT'}

describe('agenda calendar export',()=>{
  it('preserves UTC instants; escapes text and folds on UTF-8 boundaries with CRLF',()=>{
    const output=agendaIcs([item],when)
    expect(output).not.toMatch(/(?<!\r)\n/)
    expect(output.endsWith('END:VCALENDAR\r\n')).toBe(true)
    expect(output.split('\r\n').every(line=>new TextEncoder().encode(line).length<=75)).toBe(true)
    const unfolded=output.replace(/\r\n /g,'')
    expect(unfolded).toContain('SUMMARY:Rapat à\\, tim\\; A\\\\B\\nUID:ngawur '+ '😭'.repeat(26)+'\r\n')
    expect(unfolded).toContain('DTSTART:20261220T023000Z\r\nDTEND:20261220T033000Z')
    expect(unfolded).toContain('DTSTAMP:20261220T020000Z')
    expect(unfolded).not.toContain('JANGAN CATAT')
  })
  it('excludes cancelled/private events and deduplicates active entries',()=>{
    const output=agendaIcs([item,item,{...item,id:'privat',visibility:'principal'},
      {...item,id:'batal',status:'cancelled'}],when)
    expect(output.match(/BEGIN:VEVENT/g)).toHaveLength(1)
    expect(output).toContain('UID:demo-1@ayn-office.local')
    expect(output).not.toMatch(/UID:(privat|batal)/)
  })
})
