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
  { key: 'administrative', label: 'Batas administrasi nasional', description: 'Provinsi, kabupaten/kota, kecamatan, desa/kelurahan, RW dan RT', geometry: 'polygon', sourceClass: 'official', initialVisibility: true, state: 'awaiting_source' },
  { key: 'population', label: 'Penduduk', description: 'Agregat penduduk per wilayah dan periode data; bukan data pemilih individual', geometry: 'polygon', sourceClass: 'official', initialVisibility: false, state: 'awaiting_source' },
  { key: 'dapil', label: 'Dapil lintas pemilihan', description: 'Dapil DPR RI, DPRD provinsi, DPRD kabupaten/kota, dan pemilihan lain menurut tahun', geometry: 'polygon', sourceClass: 'official', initialVisibility: false, state: 'awaiting_source' },
  { key: 'tps', label: 'TPS dan hasil pemilu', description: 'Lokasi serta rekapitulasi resmi per TPS menurut jenis dan tahun pemilihan', geometry: 'point', sourceClass: 'official', initialVisibility: false, state: 'awaiting_source' },
  { key: 'pora', label: 'PORA', description: 'Titik kegiatan dan cakupan operasional yang berizin', geometry: 'point', sourceClass: 'operational', initialVisibility: true, state: 'awaiting_source' },
  { key: 'agenda', label: 'Agenda', description: 'Agenda kantor yang boleh ditampilkan pada peta', geometry: 'point', sourceClass: 'operational', initialVisibility: false, state: 'awaiting_source' },
  { key: 'canvassing', label: 'Canvassing', description: 'Aktivitas dan penugasan sesuai mandat aktif; dipisahkan dari hasil pemilu', geometry: 'point', sourceClass: 'operational', initialVisibility: false, state: 'awaiting_source' },
]

export const gisFoundationLayerKeys = gisFoundationLayers.map(layer => layer.key)

export function gisFoundationLayerState(key: GisFoundationLayerKey) {
  return gisFoundationLayers.find(layer => layer.key === key)!
}
