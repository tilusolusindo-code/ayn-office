export const moduleRegistry = Object.freeze({
  executive: { label: 'Executive', state: 'foundation' },
  'personal-assistant': {
    label: 'Personal Assistant',
    state: 'foundation',
    requiredForV1: ['google-calendar'],
  },
  'team-office': { label: 'Team Office', state: 'foundation' },
  wilayah: { label: 'Administrasi Wilayah', state: 'planned' },
  pora: { label: 'PORA Office', state: 'foundation' },
  finance: { label: 'Finance', state: 'foundation' },
  website: { label: 'Website Management', state: 'foundation' },
  system: {
    label: 'System Management',
    state: 'foundation',
    requiredForV1: ['installable-pwa', 'web-push'],
  },
} as const)

export type ModuleId = keyof typeof moduleRegistry

export function resolveModule(id: string) {
  return Object.hasOwn(moduleRegistry, id) ? moduleRegistry[id as ModuleId] : undefined
}
