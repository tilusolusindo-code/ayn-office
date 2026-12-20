import type { AgendaEntry } from '@ayn/contracts'

type CalendarEntry=Pick<AgendaEntry,'id'|'title'|'startsAt'|'endsAt'|'status'|'visibility'>
const encoder=new TextEncoder()
const stamp=(instant:string|Date)=>(typeof instant==='string'?new Date(instant):instant).toISOString().replace(/[-:]|\.\d{3}/g,'')
function text(value:string) {
  const readable=[...value].filter(char=>{
    const code=char.charCodeAt(0)
    return code===9||code===10||code===13||(code>=32&&code!==127)
  }).join('')
  return readable.replace(/\\/g,'\\\\').replace(/\r\n|\r|\n/g,'\\n').replace(/[;,]/g,'\\$&')
}

// Fold by UTF-8 octets without splitting a code point; continuation space counts toward 75.
function fold(line:string) {
  let next='',bytes=0
  for (const char of line) {
    const size=encoder.encode(char).length
    if (bytes+size>75) {next+='\r\n ';bytes=1}
    next+=char;bytes+=size
  }
  return next
}

export function agendaIcsEntries(entries:readonly CalendarEntry[]) {
  return entries.filter(entry=>entry.status==='scheduled'&&entry.visibility==='office')
}

export function agendaIcs(entries:readonly CalendarEntry[],generatedAt=new Date()) {
  const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//AYN Office//Agenda//ID','CALSCALE:GREGORIAN']
  const seen=new Set<string>()
  for (const item of agendaIcsEntries(entries)) {
    if (seen.has(item.id)) continue
    seen.add(item.id)
    lines.push('BEGIN:VEVENT','UID:'+encodeURIComponent(item.id)+'@ayn-office.local','DTSTAMP:'+stamp(generatedAt),
      'DTSTART:'+stamp(item.startsAt),'DTEND:'+stamp(item.endsAt),'SUMMARY:'+text(item.title),'END:VEVENT')
  }
  lines.push("END:VCALENDAR")
  return lines.map(fold).join('\r\n')+'\r\n'
}
