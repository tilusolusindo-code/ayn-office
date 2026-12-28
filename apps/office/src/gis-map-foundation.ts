export type GisFoundationLayerKey = 'administrative' | 'population' | 'dapil' | 'tps' | 'pora' | 'agenda' | 'canvassing'

export type GisFoundationLayer = {
  key: GisFoundationLayerKey
  label: string
  description: string
  geometry: 'polygon' | 'point'
  sourceClass: 'official' | 'operational'
  initialVisibility: boolean
  state: 'awaiting_source' | 'connected'
}

export const gisFoundationLayers: readonly GisFoundationLayer[] = [
  { key: 'administrative', label: 'Batas administrasi', description: 'Provinsi, kota/kabupaten, kecamatan, kelurahan, RW dan RT', geometry: 'polygon', sourceClass: 'official', initialVisibility: true, state: 'awaiting_source' },
  { key: 'population', label: 'Penduduk', description: 'Agregat penduduk per wilayah dan periode data', geometry: 'polygon', sourceClass: 'official', initialVisibility: false, state: 'awaiting_source' },
  { key: 'dapil', label: 'Dapil', description: 'Batas daerah pemilihan terpisah menurut tahun dan tingkat pemilihan', geometry: 'polygon', sourceClass: 'official', initialVisibility: false, state: 'awaiting_source' },
  { key: 'tps', label: 'TPS', description: 'Lokasi TPS dari sumber resmi; tanpa data pemilih individual', geometry: 'point', sourceClass: 'official', initialVisibility: false, state: 'awaiting_source' },
  { key: 'pora', label: 'PORA', description: 'Titik kegiatan dan cakupan operasional yang berizin', geometry: 'point', sourceClass: 'operational', initialVisibility: true, state: 'awaiting_source' },
  { key: 'agenda', label: 'Agenda', description: 'Agenda kantor yang boleh ditampilkan pada peta', geometry: 'point', sourceClass: 'operational', initialVisibility: false, state: 'awaiting_source' },
  { key: 'canvassing', label: 'Canvassing', description: 'Aktivitas dan penugasan sesuai mandat aktif', geometry: 'point', sourceClass: 'operational', initialVisibility: false, state: 'awaiting_source' },
]

export const gisFoundationLayerKeys = gisFoundationLayers.map(layer => layer.key)

export function gisFoundationLayerState(key: GisFoundationLayerKey) {
  return gisFoundationLayers.find(layer => layer.key === key)!
}
