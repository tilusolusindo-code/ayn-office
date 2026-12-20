import { poraLocations } from "@ayn/contracts"
import type { AgendaEntry } from '@ayn/contracts'
import { agendaPeriod, dateInput } from './agenda-period'
import { agendaMapMarkers } from './agenda-map-locations'

export function gisDayRange(value:string) {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const utc=new Date(value+'T12:00:00Z')
  if(!Number.isFinite(+utc)||dateInput(utc)!==value) return null
  const {start,end}=agendaPeriod(value,'day')
  return {from:start.toISOString(),to:end.toISOString()}
}

export function gisActiveRange<T extends {startsAt:string;endsAt:string}>(rows:readonly T[],date:string) {
  const range=gisDayRange(date)
  if(!date||!range) return [...rows]
  return rows.filter(row=>Date.parse(row.startsAt)<Date.parse(range.to)&&Date.parse(row.endsAt)>Date.parse(range.from))
}

export function gisAgendaPoints(entries:readonly AgendaEntry[]) {
  return agendaMapMarkers(entries.filter(entry=>entry.visibility==='office'))
}

type Located = {locationId?: import('@ayn/contracts').PoraLocationId|null}
export function gisCoverage(pora:readonly Located[],agenda:readonly Located[]) {
  const summary={north:{pora:0,agenda:0,points:0},south:{pora:0,agenda:0,points:0}}
  const locations=new Set<NonNullable<Located['locationId']>>()
  for(const [source,rows] of [['pora',pora],['agenda',agenda]] as const) {
    for(const {locationId} of rows) {
      if(!locationId)continue
      summary[poraLocations[locationId].region][source]++
      locations.add(locationId)
    }
  }
  for(const id of locations)summary[poraLocations[id].region].points++
  return summary
}
