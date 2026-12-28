export type GisSourceStatus = 'published_not_ingested' | 'metadata_only' | 'rights_review'
export type GisSourceRecord = {
  id: string
  title: string
  publisher: string
  coverage: string
  granularity: string
  dataPeriod: string
  format: string
  url: string
  status: GisSourceStatus
  notes: string
}

/** Public source discovery. These records are not imported datasets and must never be rendered as live layers. */
export const gisSourceCatalog: readonly GisSourceRecord[] = [
  {
    id: 'big-village-boundaries',
    title: 'Batas administrasi desa/kelurahan',
    publisher: 'Badan Informasi Geospasial (BIG)',
    coverage: 'Nasional',
    granularity: 'Desa / kelurahan; atribut kode provinsi, kabupaten/kota, kecamatan, desa/kelurahan',
    dataPeriod: 'Semester 1 Tahun 2025 · metadata BIG',
    format: 'ArcGIS Feature Layer / GeoJSON query',
    url: 'https://geoservices.big.go.id/rbi/rest/services/BATASWILAYAH/BATAS_DESAKEL_AR/MapServer/0',
    status: 'metadata_only',
    notes: 'Feature layer polygon nasional, EPSG:4326, mendukung GeoJSON; atribut kode BPS/PUM untuk provinsi, kabupaten/kota, kecamatan, desa/kelurahan tersedia. Copyright Text pada layer kosong dan metadata memuat kode serta status batas. Audit cakupan, status batas, geometri, atribusi, dan izin penggunaan sebelum registry. Tidak menyediakan poligon RW/RT.',
  },
  {
    id: 'jakarta-population-rt-2025',
    title: 'Data penduduk tingkat RT DKI Jakarta',
    publisher: 'Satu Data Jakarta · Dinas Dukcapil',
    coverage: 'Provinsi DKI Jakarta',
    granularity: 'RT, RW, kelurahan, kecamatan; jumlah penduduk dan kepala keluarga',
    dataPeriod: '2025 · metadata diperbarui 26 Juni 2026',
    format: 'CSV / XLSX / JSON portal',
    url: 'https://satudata.jakarta.go.id/dataset/data-penduduk',
    status: 'published_not_ingested',
    notes: 'Dataset dinyatakan terbuka dan berisi 61.268 baris. Agregat demografi, bukan data pemilih dan bukan geometri batas RT. Perlu unduh, audit skema, deduplikasi, dan rekonsiliasi kode wilayah.',
  },
  {
    id: 'kpu-dapil-2024',
    title: 'Data wilayah penyusunan daerah pemilihan Pemilu 2024',
    publisher: 'Komisi Pemilihan Umum (KPU)',
    coverage: 'Nasional',
    granularity: 'Dapil DPR RI, DPRD Provinsi, DPRD Kabupaten/Kota',
    dataPeriod: 'Pemilu 2024',
    format: 'XLSX (tautan unduh pada portal)',
    url: 'https://opendata.kpu.go.id/ds/190',
    status: 'metadata_only',
    notes: 'Metadata dataset tersedia pada portal KPU. File harus diunduh dan diperiksa struktur, kode wilayah, edisi, serta relasi geometri sebelum dipakai sebagai overlay.',
  },
]

export function gisSourceStatusLabel(status: GisSourceStatus) {
  if (status === 'published_not_ingested') return 'Terbit · belum diimpor'
  if (status === 'rights_review') return 'Perlu tinjau hak penggunaan'
  return 'Metadata ditemukan · perlu verifikasi'
}
