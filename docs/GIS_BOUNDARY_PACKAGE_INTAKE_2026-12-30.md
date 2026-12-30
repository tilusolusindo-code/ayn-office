# Penerimaan paket batas wilayah (review-only) — keadaan 30 Des 2026

Status: dokumen kerja. Tidak ada data resmi yang diimpor. Peta Jakarta di staging tetap tampilan rujukan, bukan dataset resmi.

## Dua jalur validasi yang sudah ada di repo
1. **Validator Worker** (`apps/api/src/gis/geometry-validation.ts`): untuk data **sintetis**. Batas: 500 fitur, 1.000 titik per cincin, 20.000 titik total, 5 MB kanonis. Pemeriksaan tumpang-tindih bersifat kuadratik, sehingga batas ini melindungi Worker. Tidak dinaikkan.
2. **Penerimaan paket offline** (`tools/gis/verify-boundary-package.mjs`): untuk data **nyata**, dijalankan di laptop/CI, tidak pernah mengambil data dari jaringan dan tidak mengimpor. Batas: 4 MB, 120.000 titik, 4.000 fitur. Hasil selalu `review_required`, `canImport:false`, `official:false`.

Keputusan: data nyata memakai jalur 2 (validasi di luar Worker). Worker tetap sempit.

## Isi paket (dari kode)
- `manifest.json`: `schemaVersion 1`, `mode review_only`, `kind` (`administrative_boundary` oleh `BIG`, atau `electoral_district_boundary` oleh `KPU`), `datasetId`, `version`, cakupan (kode wilayah, level), masa berlaku, rilis (URL rilis dan artefak, atribusi), lisensi (label, URL ketentuan, `purpose: internal_review`), geometri (`geojson-polygon`, `OGC:CRS84`, `sha256`, jumlah fitur).
- `*.geojson`: FeatureCollection; tiap fitur hanya `properties.code` dan `properties.name`; Polygon/MultiPolygon; cincin tertutup, tanpa titik berulang, luas tidak nol.
- Checksum SHA-256 berkas harus sama dengan manifest.

## Celah yang ditemukan (perlu keputusan PO, belum diubah)
- **Penerbit hanya KPU atau BIG.** Batas administratif harus `publisher: BIG` dan URL harus di host BIG (`big.go.id`, `tanahair.indonesia.go.id`, `geoservices.big.go.id`, `simpatig.big.go.id`). Data dari Pemprov DKI (mis. Satu Data Jakarta, DPMPTSP) ditolak. Menambah penerbit dan host adalah perubahan daftar izin: perlu PO memastikan sumber dan domain resminya.
- **Tidak ada pemeriksaan topologi** (tumpang-tindih, celah, dan total rujukan). Itu tercatat sebagai tinjauan manual yang tersisa (`topology_and_reference_totals`).
- **Ukuran:** 4 MB dan 120.000 titik. Belum diketahui apakah batas kelurahan Jakarta asli muat; perlu data nyata untuk mengukur, mungkin dengan penyederhanaan geometri.

## Langkah setelah PO memberi sumber dan izin
1. Dapatkan berkas dari sumber resmi dan bukti izin pakai tertulis.
2. Susun manifest; jalankan `node tools/gis/verify-boundary-package.mjs manifest.json data.geojson`.
3. Tinjauan manual: penerbit dan cakupan hukum, lisensi, topologi dan total rujukan.
4. Baru setelah persetujuan PO tertulis: pendaftaran ke registry staging (belum ada rute HTTP; saat ini SQL).
