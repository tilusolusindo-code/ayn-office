import type {DelegatedMandateList} from '@ayn/contracts'
export type MandateBriefFilter='all'|'week'|'month'
type Member=DelegatedMandateList['entries'][number]

export function mandatesEndingWithin<T extends Pick<Member,'id'|'expiresAt'>>(entries:readonly T[],asOf:number,days:7|30) {
  return entries.filter(item=>{
    const end=Date.parse(item.expiresAt)
    return end>asOf&&end<=asOf+days*86_400_000
  }).sort((a,b)=>Date.parse(a.expiresAt)-Date.parse(b.expiresAt)||a.id.localeCompare(b.id))
}
export function summarizeMandates(entries:readonly Member[],asOf:number) {
  const byRole=new Map<Member['role'],number>()
  for (const item of entries) byRole.set(item.role,(byRole.get(item.role)??0)+1)
  return {visible:entries.length,week:mandatesEndingWithin(entries,asOf,7).length,
    month:mandatesEndingWithin(entries,asOf,30).length,byRole:[...byRole.entries()]}
}
