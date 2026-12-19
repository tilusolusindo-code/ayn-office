import { poraLocations } from '@ayn/contracts'
import type { PoraLocationId } from '@ayn/contracts'

export const agendaMapLocations = Object.entries(poraLocations) as [PoraLocationId, (typeof poraLocations)[PoraLocationId]][]

export function agendaMapLocationId(location: string): PoraLocationId | undefined {
  return agendaMapLocations.find(([, venue]) => venue.name === location.trim())?.[0]
}
