# Amandemen lingkup GIS — mode Masa Kampanye dan mode Quick Count

Status: keputusan PO, 29 Des 2026 06.29 WIB. Dokumen ini tidak menerapkan migrasi, tidak mengaktifkan flag, dan tidak mengimpor data apa pun.

## 1. Keputusan

PO memutuskan GIS AYN harus melayani dua fase: **masa kampanye** dan **saat perhitungan quick count**. Keputusan ini mengubah pernyataan "Quick Count out of scope" yang tertulis di dokumen berikut. Pernyataan lama tetap sebagai sejarah; untuk Quick Count, dokumen ini yang berlaku, dan hanya sejauh syarat di bawah terpenuhi.

- `GIS_JAKARTA_STAGING_IMPLEMENTATION.md`, `GIS_JAKARTA_STAGING_AUDIT_ADDENDUM.md`, `GIS_JAKARTA_OFFICIAL_SOURCE_REGISTER.md`
- `GIS_CAMPAIGN_LOCATION_SEMANTICS.md` (baris "Electoral metric / Quick Count: Excluded")
- `GIS_GEOMETRY_FEATURE_STORAGE_DESIGN.md`, `GIS_GEOMETRY_PAYLOAD_INGESTION_READ_CONTRACT.md`
- `GIS_MAP_STACK_DECISION.md`, `GIS_HISTORICAL_ATTRIBUTION_V1_DESIGN.md`
- `GIS_MIGRATION_A_*` (lifecycle, preflight, SQL review)

Yang TIDAK berubah: batas geometri registry V3 tetap tanpa hasil pemilu/Quick Count di penyimpanan geometri; tidak ada PostGIS, produksi, atau data resmi tanpa gerbang G09.

## 2. Dua mode

| | Masa Kampanye | Quick Count |
|---|---|---|
| Isi | PORA, agenda, kegiatan, logistik, kesiapan saksi, canvasing agregat per RW | Hasil TPS sampel dari saksi, agregasi per wilayah, estimasi |
| Sifat angka | Operasional | Estimasi statistik; bukan hasil resmi |
| Akses | Mandat aktif sesuai peran | Hibah eksplisit tambahan, per Dapil, tercatat di audit |
| Waktu | Kapan saja | Dikunci embargo (lihat 3) |

Pengukuran tidak boleh dicampur: suara quick count ≠ hasil resmi KPU ≠ canvasing ≠ penduduk/DPT (aturan `gis-v3-national-electoral-analysis-foundation.md` tetap berlaku). Canvasing bukan bukti dukungan suara.

## 3. Aturan hukum yang sudah diverifikasi

Diperiksa 29 Des 2026 dari pemberitaan dan rujukan hukum (bukan nasihat hukum; PO perlu tinjauan penasihat hukum sebelum data nyata):

- Hasil quick count hanya boleh diumumkan **paling cepat dua jam setelah pemungutan suara selesai di wilayah Indonesia bagian barat** (UU 7/2017 Pasal 449; dipertahankan Mahkamah Konstitusi, Putusan 25/PUU-XVII/2019).
- Pelaksana wajib mengungkapkan **sumber dana dan metodologi** dan menyatakan bahwa hasilnya **bukan hasil resmi** penyelenggara pemilu (Pasal 449 ayat 4).
- Sanksi pidana: belum saya verifikasi dari sumber primer.

Konsekuensi untuk sistem:

1. Embargo ditegakkan **server-side**: respons Quick Count tidak mengembalikan angka sebelum `embargo_until`, yang hanya boleh diisi Owner dan tidak boleh lebih awal dari batas hukum. UI yang menyembunyikan tombol tidak cukup.
2. Setiap tampilan Quick Count wajib memuat label "Estimasi quick count, bukan hasil resmi KPU", metodologi, dan sumber dana.
3. Di staging selalu data sintetis dengan label "SIMULASI".

## 4. Data

- Sumber input: hasil TPS dari saksi (formulir hasil/foto bukti), kode TPS, kode wilayah terverifikasi. Tidak ada daftar pemilih individu, tidak ada DPT per orang.
- Setiap catatan menyimpan: pengisi, waktu, rujukan bukti, versi. Koreksi append-only; tidak ada penimpaan.
- Agregasi memakai ambang pengungkapan minimum (kebijakan final ditetapkan PO; ambang fixture bukan kebijakan produksi).
- TPS yang belum terpetakan ke batas terverifikasi dikecualikan dari agregasi, bukan ditebak.
- RT bukan unit sumber hasil resmi; analisis RT tetap `not_estimable`.

## 5. Gerbang pelaksanaan

| Gerbang | Isi | Syarat |
|---|---|---|
| QC-0 | Dokumen ini dan halaman contoh sintetis `gis-uji.html` | Selesai di branch PR #73; staging, statis, mudah dicabut |
| QC-1 | Model data dan migrasi (tanpa PostGIS) | Persetujuan PO; uji migrasi non-superuser |
| QC-2 | Input saksi dan validasi | Uji otorisasi dua identitas, isolasi mandat/Dapil |
| QC-3 | Embargo dan pengungkapan | Uji embargo di server; label wajib |
| QC-4 | UAT sintetis | Hasil dilaporkan; tanpa data nyata |
| QC-5 | Data nyata | G09, tinjauan hukum, persetujuan PO tertulis |

## 6. Tetap dilarang

Data pemilih individu, jejak canvasing per orang, data pribadi di kolom keluhan, klaim "hasil resmi", PostGIS tanpa persetujuan, produksi, dan impor data resmi tanpa G09.

## 7. Halaman contoh QC-0

Manajemen kerja canvasing (aturan, analisis, gerbang CV-0..CV-5) ada di `GIS_CANVASSING_MANAGEMENT_DESIGN_2026-12-29.md`.


`apps/office/gis-uji.html` berasal dari paket `ayn-gis-kampanye_1.zip` buatan pemilik. Perubahan dari paket asli:

- Leaflet 1.9.4 dibundel lewat npm; tidak ada skrip atau CSS dari `unpkg.com` (CSP `script-src 'self'` tidak dilonggarkan).
- Ubin OSM memakai `tile.openstreetmap.org` tanpa subdomain agar cocok dengan CSP staging.
- Leaflet adalah pengecualian **hanya untuk halaman contoh**. `GIS_MAP_STACK_DECISION.md` menetapkan MapLibre; implementasi QC-1 dan seterusnya memakai MapLibre.
- `dapil.json` tidak punya sumber, tahun, atau lisensi; pemetaannya ke Dapil KPU belum diverifikasi. Ia hanya contoh dan tidak masuk registry V3.
- Semua angka (DPT, suara, saksi) dihasilkan kode dan berlabel "DATA CONTOH".
- Indeks "kesiapan operasional" kini memakai agenda, saksi, canvasing, dan APK saja; komponen suara elektoral dikeluarkan, dan tab "Capaian Elektoral" dihapus dari mode kampanye agar ukuran tidak tercampur.
- Titik lapangan disimpan di `localStorage` perangkat; jangan memasukkan nama atau nomor telepon warga.

Pencabutan: rollback ke versi Worker sebelumnya atau revert commit halaman. Tidak ada perubahan database, registry, secret, atau produksi.

## Sumber

- Bisnis.com, "Hasil Quick Count Pilpres 2024 Diumumkan 2 Jam Setelah Pemungutan Suara", 14 Feb 2024
- Putusan MK 25/PUU-XVII/2019 (uji materi UU 7/2017): hanya judul pemberitaan hasil pencarian yang saya lihat (Hukumonline, pasal.id); teks putusan dan Pasal 449 belum saya baca dari sumber primer. Verifikasi primer wajib sebelum QC-5.
