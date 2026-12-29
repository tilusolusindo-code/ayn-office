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
    id: 'jakarta-admin-boundaries-kelurahan',
    title: 'Batas administrasi kelurahan DKI Jakarta',
    publisher: 'Pemprov DKI Jakarta · DPMPTSP GIS',
    coverage: 'DKI Jakarta',
    granularity: 'Poligon kelurahan dengan kode PUM, kecamatan, kabupaten/kota',
    dataPeriod: 'Terakhir diedit 1 November 2024 menurut metadata layanan; isDataArchived=false',
    format: 'ArcGIS FeatureServer · GeoJSON · sumber EPSG:32748, ekspor diminta EPSG:4326',
    url: 'https://gis-dpmptsp.jakarta.go.id/arcgis/rest/services/Hosted/Batas_Administrasi_Kelurahan_DKI_Jakarta/FeatureServer/85',
    status: 'metadata_only',
    notes: 'Layer 85 bernama Batas Administrasi Kelurahan DKI Jakarta, geometri polygon, object ID fid, maxRecordCount 2.000, mendukung GeoJSON dan pagination. Metadata diperiksa 28 Desember 2026 menunjukkan isDataArchived=false dan editingInfo.lastEditDate=1 November 2024. copyrightText dan description pada layer kosong; ketiadaan teks atribusi bukan bukti izin penggunaan. Field terkonfirmasi: wadmkd, wadmkc, wadmkk, kdepum, kdcpum, kdpkab. Cakupan fitur, topologi, perubahan sejak 2024, atribusi, dan hak penggunaan tetap perlu audit. Bukan poligon RT/RW.',
  },
  {
    id: 'jakarta-rt-boundaries-dpmptsp',
    title: 'Batas administrasi RT DKI Jakarta',
    publisher: 'Pemprov DKI Jakarta · DPMPTSP GIS',
    coverage: 'DKI Jakarta',
    granularity: 'RT, RW, kelurahan, kecamatan, kota/kabupaten',
    dataPeriod: 'Tanggal edit layanan 20 Desember 2026; edisi data belum dinyatakan (metadata diperiksa 28 Desember 2026)',
    format: 'ArcGIS FeatureServer · GeoJSON / JSON / PBF · EPSG:3857',
    url: 'https://gis-dpmptsp.jakarta.go.id/arcgis/rest/services/Hosted/Batas_Administrasi_RT/FeatureServer/0',
    status: 'rights_review',
    notes: 'Layer 0 bernama Batas Administrasi RT view, geometri polygon, extent DKI, EPSG:3857, maxRecordCount 2.000, mendukung GeoJSON dan pagination. Metadata layanan yang diperiksa 28 Desember 2026 menyatakan isDataArchived=true dan editingInfo.lastEditDate=20 Desember 2026; timestamp edit layanan bukan bukti edisi atau kemutakhiran data. Ini berbeda dari catatan tanggal 23 Oktober 2024 yang tersimpan pada pemeriksaan sebelumnya, sehingga asal perubahan metadata perlu dikonfirmasi. Field terkonfirmasi: wilayah, kecamatan, kelurahan, no_rt, no_rw, no_kel, no_kec, no_kab, id_rt_ar, id_rw_ar, id_kel_ar, id_kec_ar, id_kab_ar, luas_area. Cakupan aktual, topologi, edisi data, perubahan sejak arsip, atribusi, dan hak penggunaan belum tervalidasi; status tetap rights_review.',
  },
  {
    id: 'jakarta-district-boundaries-dpmptsp',
    title: 'Batas administrasi kecamatan DKI Jakarta',
    publisher: 'Pemprov DKI Jakarta · DPMPTSP GIS',
    coverage: 'DKI Jakarta',
    granularity: 'Kecamatan dan kota/kabupaten administrasi',
    dataPeriod: 'Terakhir diedit 12 September 2024 menurut metadata layanan; isDataArchived=false',
    format: 'ArcGIS FeatureServer · GeoJSON · sumber EPSG:32748, ekspor diminta EPSG:4326',
    url: 'https://gis-dpmptsp.jakarta.go.id/arcgis/rest/services/Hosted/Batas_Administrasi_Kecamatan_Jakarta/FeatureServer/0',
    status: 'metadata_only',
    notes: 'Layer polygon batas_administrasi_kecamatan_dki, object ID fid, maxRecordCount 2.000, mendukung GeoJSON dan pagination. Metadata diperiksa 28 Desember 2026 menunjukkan isDataArchived=false dan editingInfo.lastEditDate=12 September 2024. copyrightText dan description pada layer kosong; ketiadaan teks atribusi bukan bukti izin penggunaan. Field terkonfirmasi: wadmkc, wadmkk, kdcpum, kdpkab, luaswh. Cakupan fitur, topologi, perubahan sejak 2024, atribusi, serta hak penggunaan perlu diverifikasi.',
  },
  {
    id: 'jakarta-dpt-2024-bawaslu',
    title: 'Rekapitulasi DPS, DPSHP, dan DPT Pemilu 2024 Provinsi DKI Jakarta',
    publisher: 'Bawaslu Provinsi DKI Jakarta',
    coverage: 'DKI Jakarta',
    granularity: 'Kabupaten/kota; rekap jumlah kecamatan, kelurahan, TPS, dan pemilih',
    dataPeriod: 'Pemilu 2024',
    format: 'Tabel dataset portal',
    url: 'https://www.satudata.bawaslu.go.id/dataset/detail/rekapitulasi-dps-dpshp-dan-dpt-pemilu-2024-provinsi-dki-jakarta',
    status: 'published_not_ingested',
    notes: 'Sumber menyajikan rekap DPT dan jumlah TPS per kabupaten/kota. Angka harus diimpor dan direkonsiliasi dengan KPU sebelum agregasi; bukan daftar pemilih individual dan bukan koordinat TPS.',
  },
  {
    id: 'jakarta-kpu-election-map-2024',
    title: 'Peta hasil penghitungan Pemilu 2024',
    publisher: 'Komisi Pemilihan Umum (KPU)',
    coverage: 'DKI Jakarta',
    granularity: 'Hasil C/D untuk Presiden, DPR RI, DPRD Provinsi, DPD, dan DPRD kabupaten/kota',
    dataPeriod: 'Pemilu 2024',
    format: 'Peta dokumen hasil C dan D',
    url: 'https://satupetadata.kpu.go.id/hasil_perhitungan',
    status: 'metadata_only',
    notes: 'Portal KPU menyatakan peta menggunakan acuan BIG dan menyediakan daftar hasil D untuk DKI Jakarta. Perlu ekstraksi dokumen resmi, pemeriksaan per jenis pemilihan, dan validasi silang; belum menjadi layer peta AYN.',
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
    notes: 'Dataset terbuka Satu Data Jakarta, 61.268 baris, periode 2025, diperbarui 26 Juni 2026. Field: periode_data, wilayah, kecamatan, kelurahan, rw, rt, jenis_kelamin, jumlah_kepala_keluarga, jumlah_penduduk. Data per jenis kelamin; agregasi total wajib menjumlahkan kategori secara terkontrol dan menghindari double count. Ini data penduduk, bukan DPT/pemilih dan bukan geometri. Perlu impor, audit duplikasi, normalisasi RT/RW, serta rekonsiliasi kode wilayah.',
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
    status: 'published_not_ingested',
    notes: 'Portal KPU menyediakan XLSX "Data Wilayah Penyusunan Daerah Pemilihan Pemilu 2024" untuk DPR RI, DPRD Provinsi, dan DPRD Kabupaten/Kota. Portal menyatakan data dapat digunakan dengan tidak mengubah isi dan wajib mencantumkan sumber. File XLSX sudah teridentifikasi, tetapi unduhan/ekstraksi dan validasi relasi wilayah belum selesai; belum ada poligon Dapil siap peta.',
  },
]

export function gisSourceStatusLabel(status: GisSourceStatus) {
  if (status === 'published_not_ingested') return 'Terbit · belum diimpor'
  if (status === 'rights_review') return 'Perlu tinjau hak penggunaan'
  return 'Metadata ditemukan · perlu verifikasi'
}
