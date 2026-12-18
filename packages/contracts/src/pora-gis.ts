import { z } from 'zod'

export const poraLocationId = z.enum(['balai-utara', 'arena-utara', 'taman-selatan'])
export type PoraLocationId = z.infer<typeof poraLocationId>

export const poraRegions = {
  north: { name: 'Wilayah Utara (sintetis)', bounds: [[107.50, -6.92], [107.58, -6.87]] },
  south: { name: 'Wilayah Selatan (sintetis)', bounds: [[107.50, -6.98], [107.58, -6.92]] },
} satisfies Record<string, { name: string; bounds: [[number, number], [number, number]] }>

export const poraLocations = {
  'balai-utara': { name: 'Balai Kegiatan Utara', region: 'north', coordinates: [107.52, -6.90] },
  'arena-utara': { name: 'Arena Olahraga Utara', region: 'north', coordinates: [107.56, -6.89] },
  'taman-selatan': { name: 'Taman Kegiatan Selatan', region: 'south', coordinates: [107.54, -6.95] },
} satisfies Record<PoraLocationId, { name: string; region: keyof typeof poraRegions; coordinates: [number, number] }>
