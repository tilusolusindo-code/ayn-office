import type { sessionResponse } from '@ayn/contracts'

export type AccessSession = ReturnType<typeof sessionResponse.parse>
export type AccessMandate = AccessSession['mandates'][number]

export const roleNames = {
  owner: 'Pimpinan',
  assistant: 'Asisten atau tim inti',
  event_lead: 'Ketua pelaksana',
  division_lead: 'Ketua divisi',
  member: 'Anggota',
  treasurer: 'Bendahara',
  administrator: 'Administrator',
}

export function mandateLabel(mandate: AccessMandate) {
  return `${[mandate.workspaceName, mandate.eventName, mandate.divisionName].filter(Boolean).join(' / ')} · ${roleNames[mandate.role]}`
}
