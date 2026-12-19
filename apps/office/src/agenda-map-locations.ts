import { poraLocations } from '@ayn/contracts'
import type { AgendaEntry, PoraLocationId } from '@ayn/contracts'

export const agendaMapLocations = Object.entries(poraLocations) as [PoraLocationId, (typeof poraLocations)[PoraLocationId]][]

export function agendaMapMarkers(entries: readonly Pick<AgendaEntry, 'id'|'title'|'status'|'locationId'>[]) {
  return entries.flatMap(({id,title,status,locationId}) =>
    status==='scheduled' && locationId ? [{id,name:title,locationId}] : [])
}
