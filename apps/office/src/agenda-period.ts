export type AgendaPeriod = 'day' | 'week' | 'month'
export const agendaZone='Asia/Jakarta'
const civilFormat=new Intl.DateTimeFormat('sv-SE',{timeZone:agendaZone,year:'numeric',month:'2-digit',day:'2-digit'})
const clockFormat=new Intl.DateTimeFormat('en-GB',{timeZone:agendaZone,hourCycle:'h23',hour:'2-digit',minute:'2-digit',second:'2-digit'})
const offsetFormat=new Intl.DateTimeFormat('en',{timeZone:agendaZone,timeZoneName:'longOffset'})

export function dateInput(date:Date) {
  return civilFormat.format(date)
}

export function dateTimeInput(value:string) {
  const date=new Date(value)
  const clock=clockFormat.format(date)
  return dateInput(date)+'T'+(clock.endsWith(':00')?clock.slice(0,5):clock)
}

/** Convert a Jakarta wall time to a UTC instant and reject absent wall times. */
export function agendaInstant(value:string) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(value)) return new Date(NaN)
  const wanted=value.length===16?value+':00':value
  const reference=new Date(wanted+'Z')
  if (!Number.isFinite(+reference)) return reference
  const offset=offsetFormat.formatToParts(reference).find(part=>part.type==='timeZoneName')?.value
  const parts=/^GMT([+-])(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(offset??'')
  if (!parts) return new Date(NaN)
  const seconds=(+parts[2]!*3600+ +parts[3]!*60+ +(parts[4]??0))*(parts[1]==='-'?-1:1)
  const result=new Date(+reference-seconds*1000)
  return dateInput(result)+'T'+clockFormat.format(result)===wanted?result:new Date(NaN)
}

/** Date-only arithmetic is independent of the browser's operating-system time zone. */
export function shiftDay(key:string,days:number) {
  const date=new Date(key+'T12:00:00Z')
  date.setUTCDate(date.getUTCDate()+days)
  return date.toISOString().slice(0,10)
}

export function agendaPeriod(date:string,period:AgendaPeriod) {
  const civil=new Date(date+'T12:00:00Z')
  if (period==='month') civil.setUTCDate(1)
  if (period==='week') civil.setUTCDate(civil.getUTCDate()-(civil.getUTCDay()+6)%7)
  const first=civil.toISOString().slice(0,10)
  if (period==='month') civil.setUTCMonth(civil.getUTCMonth()+1)
  else civil.setUTCDate(civil.getUTCDate()+(period==='week'?7:1))
  const next=civil.toISOString().slice(0,10)
  const boundary=(key:string)=>{
    const midnight=agendaInstant(key+'T00:00')
    if (Number.isFinite(+midnight)) return midnight
    // Historical Jakarta offset changes can skip local midnight.
    const noon=agendaInstant(key+'T12:00')
    if (!Number.isFinite(+noon)) return new Date(NaN)
    let low=+noon-86400000, high=+noon
    while (high-low>1) {
      const middle=Math.floor((low+high)/2)
      if (dateInput(new Date(middle))<key) low=middle
      else high=middle
    }
    return new Date(high)
  }
  return {first,next,start:boundary(first),end:boundary(next)}
}

/** Overlap uses a half-open WIB day; overnight entries precede same-day starts. */
export function agendaDayEntries<T extends { id:string; startsAt:string; endsAt:string }>(entries:readonly T[], start:Date, end:Date) {
  return entries.filter(entry=>Date.parse(entry.startsAt)<+end&&Date.parse(entry.endsAt)>+start)
    .sort((a,b)=>Date.parse(a.startsAt)-Date.parse(b.startsAt)||a.id.localeCompare(b.id))
}

/** The marker lane uses only active occurrences already authorized and loaded. */
export function activeAgendaRanges(entries:readonly { startsAt:string; endsAt:string; status:string }[]) {
  return entries.filter(entry=>entry.status==='scheduled')
    .map(entry=>[Date.parse(entry.startsAt),Date.parse(entry.endsAt)] as const)
}
export function agendaHasMarker(ranges:readonly (readonly [number,number])[],start:Date,end:Date) {
  return ranges.some(([begin,finish])=>begin<+end&&finish>+start)
}
