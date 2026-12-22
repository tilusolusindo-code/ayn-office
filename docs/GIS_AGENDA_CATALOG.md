# Katalog peta Agenda dan kontrak integrasi

PORA tetap memakai ID katalog yang sudah tersimpan pada event dan izin
workspace/mandat yang sama. Filter wilayah dan status berlaku pada agenda/event
yang telah dimuat; bukan ringkasan seluruh workspace/halaman yang belum dimuat.
Katalog MapLibre lokal hanya memuat titik/batas sintetis. Aplikasi tidak
menggunakan alamat bebas untuk geocoding, koordinat pengguna, tile eksternal,
atau petunjuk arah. Blueprint V0.4 tidak mensyaratkan navigasi eksternal.

## Agenda API

- `POST /api/v1/workspaces/:workspaceId/agenda` dan
  `PATCH .../agenda/:id` menerima `locationId` opsional:
  `balai-utara`, `arena-utara`, `taman-selatan` atau `null`.
  Koordinat/ID lain tidak diterima. `location` tetap teks, bukan input geocoding.
- Saat pembuatan, `null` dan tidak mengirim `locationId` setara.
  Retry pembuatan membandingkan ID yang sudah tersimpan.
- Pada PATCH, ID yang dikirim dipakai; `null` melepas titik.
  Tanpa `locationId`, titik dipertahankan bila teks `location` tetap sama dan
  dilepas bila teks berubah. Versi dan aturan izin yang sama tetap berlaku.
- Daftar Agenda mengembalikan `locationId` hanya untuk agenda berizin yang
  punya titik. Frontend Codex dapat membaca koordinat dan wilayah dari
  `poraLocations[entry.locationId]`, tanpa pencarian nama teks atau permintaan
  ke penyedia eksternal. Untuk agenda tanpa ID, tampilkan teks saja; jangan
  menghidupkan kembali titik yang dilepas dengan menebak lokasi dari namanya.
- Tidak ada backfill nama lama (termasuk fixture yang sudah tersimpan).
  Tetapkan ID eksplisit lewat edit berizin; jangan jalankan backfill SQL dan
  jangan menimpa draf/riwayat. UI staging lama tidak diubah oleh checkpoint ini.
- Sinkronisasi ke Google tetap tidak mengirim lokasi atau katalog. Review
  perubahan Google hanya mengubah judul/waktu/status; Google tidak mengubah
  lokasi, dan impor baru menyimpan lokasi kosong tanpa ID.

## Migrasi dan pengujian

PostgreSQL `0037_agenda_catalog_location.sql` menambah kolom nullable dan
memberi UPDATE hanya pada peran API yang sudah dapat menyunting agenda.
D1 `0045_agenda_catalog_location.sql` menyamakan adapter lokal/rollback.
Kolom opsional, tanpa migrasi data atau perubahan binding cloud. Terapkan
migrasi sebelum build runtime baru; bila Worker lama perlu dikembalikan,
jangan menghapus kolom. Worker lama tidak membaca ID; jika ada penulisan
pada rollback, rekonsiliasikan titik pada agenda yang venue-nya berubah
sebelum runtime GIS baru dibuka kembali.

Pengujian terfokus: `pnpm exec vitest run tests/unit/agenda-catalog-location.test.ts`
menggunakan SQLite dan PGlite dengan skema repo serta data sintetis. Menguji
otorisasi workspace, konsistensi retry/versi, pelepasan titik, validasi nilai,
audit versi, dan perubahan lokasi yang tidak memicu kirim ulang agenda Google.
Pengujian staging dilakukan setelah build serta integrasi Codex disetujui.
