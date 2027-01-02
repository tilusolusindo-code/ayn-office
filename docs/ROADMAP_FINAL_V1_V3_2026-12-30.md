# Rencana kerja menuju aplikasi final (V1 sampai V3) — 30 Des 2026

Dokumen hidup. Diperbarui setiap tahap selesai (lihat "Catatan pembaruan" di bawah). Pelacak ringkas ada di GitHub Issues dengan judul sama. Skor resmi tetap yang ada di `V1_V3_ACCEPTANCE_MATRIX.md`; dokumen ini tidak menaikkan skor.

**Status awal (30 Des 2026, 18.45 WIB):** skor 61,5/85 (50 selesai, 23 parsial, 12 terblokir), production NO-GO. Staging aktif: Worker versi #65 `f5d4dda6` (kandidat UI PR #81 `1b85dc6`: PR #75 + #80 + #77). Biaya Rp0.

## Definisi "final"
1. **Final V1:** rilis privat siap GO (gerbang Tahap 6 ditandatangani pemilik).
2. **Final V2:** kriteria V2 selesai, kecuali yang bergantung pada keputusan AI (V2-11, V2-13).
3. **Final V3:** kriteria V3 selesai, kecuali yang bergantung pada keputusan poligon resmi (V3-12, G09) dan AI (V3-15, V3-16).
4. Butir bergantung keputusan baru masuk rencana setelah keputusan tertulis (Fase 10).

## Aturan kerja (berlaku di semua fase)
- Rp0. Data sintetis. Default-deny. Tidak menyentuh production atau `main` tanpa persetujuan eksplisit.
- Setiap migrasi baru ke staging, impor data resmi, pengaktifan fitur, dan promosi versi staging perlu persetujuan pemilik per batch.
- Claude bekerja di cabang sendiri dengan PR Draft. Pemilik memasang versi ke staging dan mengaktifkannya.
- Tiap fase punya **bukti keluar**. Fase berikutnya tidak dimulai sebelum bukti fase sebelumnya tercatat di dokumen ini.
- Laporan akhir tiap fase menyebut skor dan status production apa adanya.

## Fase

| # | Fase | Siapa | Bukti keluar | Kriteria terkait | Status |
|---|---|---|---|---|---|
| 0 | Landasan: kandidat UI di staging, repo sinkron | Claude + pemilik | Versi aktif tercatat; perubahan "gis fullscreen" (#64) terwakili di repo (digantikan PR #80); keputusan PR #77 | – | Sedang berjalan |
| 1 | Kebersihan bukti | Claude; pemilik: uji jendela privat | Unit 3x bersih (selesai pada PR #81: 598 lulus); e2e penuh dan `qa:ui-budget` pada ujung integrasi; bukti 401 dari luar | V1-26 | Sebagian |
| 2 | Lampiran siap operasi | Claude; pemilik: uji `.txt` > 64 KiB | Latihan operator, ekspor berkala, butir "Belum ada" retensi tertutup | V1-29 | Belum |
| 3 | Restore independen | Claude; pemilik: secret key proyek restore (via terminal) | Laporan restore database dan objek terpisah | V1-28, V3-05 | Belum |
| 4 | Google Calendar | Pemilik: akun Google terisolasi; Claude | UAT sinkron, Meet, konflik, dedup, pencabutan; cron tetap mati sampai lulus | V1-05, V1-06 | Belum |
| 5 | Web Push | Pemilik: dua perangkat; Claude | Satu simulasi terkontrol maks 60 menit; deep link, kedaluwarsa, pencabutan | V1-22 | Belum |
| 6 | GIS Dapil runtime | Claude (sintetis) | Rute siklus hidup registry + UI staging; mandat per Dapil; tes lintas workspace | G01, G02, G07, G08, C03 | Sedang berjalan: irisan 1 sampai 4 dari 5 selesai (PR #83) |
| 7 | Laporan tahunan dan analitik otomatis | Claude; pemilik: setujui migrasi dan cron | Cron 03.00 dan 06.00 WIB di staging; ekspor PDF/XLSX diuji di HP; manifest | A02, A06–A11 | Irisan 7.1 selesai: migrasi 0064 diterapkan ke staging (2 Jan 2027, 28 pemeriksaan lulus di database sementara); keputusan: tombol manual dulu, Cron belakangan; berikutnya irisan 7.2 dan 7.3 ([dokumen](FASE7_LAPORAN_TAHUNAN_ANALITIK_RANCANGAN_2027-01-02.md)) |
| 8 | Organisasi, aksi lintas modul, sekretariat, dokumen | Claude | Alur diuji lintas peran; OCR dan pencarian semantik sesuai batas Rp0 | V3-07, V3-08, V3-13, V2-09, V2-10 | Belum |
| 9 | UAT lintas peran dan pemulihan | Claude + pemilik | Laporan UAT per peran (HP dan desktop); latihan pemulihan data | V2-14, V3-04, V3-17 | Belum |
| 10 | Poligon resmi dan AI | Pemilik memutuskan (30 Des, lisan); Claude menyiapkan | Poligon: BIG Batas Kecamatan 2026 lolos pemeriksa offline dan izin dicatat. AI: Workers AI read-only dengan batas harian dan jejak audit, diuji sintetis | V3-12, G09, V2-11, V2-13, V3-15, V3-16 | Keputusan diterima; syarat di bagian bawah |
| 11 | Gerbang rilis privat | Claude: rollback kode+data, daftar periksa kunci, tinjauan keamanan; pemilik: target, biaya Rp0, sign-off | Keputusan GO/NO-GO tertulis | V1-30, V3-14 | Belum |

## Keputusan pemilik, 30 Des 2026 18.46 WIB
1. **Poligon wilayah:** "ambil dari yang paling baru". Kandidat terbaru yang ditemukan: **BIG, Batas Kecamatan AR 2026** (database Juni 2026, terbit di data.go.id 21 Agu 2026, cakupan nasional). Catatan: halaman hanya berlabel akses "Terbuka" **tanpa kolom lisensi**, menyebut ketidaksesuaian batas di DKI Jakarta, dan statusnya "masih dalam proses pemenuhan Prinsip SDI". Tingkat kelurahan terbaru belum ditemukan. Syarat sebelum impor: pemilik mencatat tertulis bahwa label "Terbuka" BIG diterima sebagai dasar pakai, atribusi dicantumkan, file diunduh pemilik, lalu lolos `tools/gis/verify-boundary-package.mjs`. Hasil verifikasi tetap `review_required`; impor ke staging perlu persetujuan terpisah.
2. **AI:** Cloudflare Workers AI. Terverifikasi dari dokumentasi Cloudflare: 10.000 Neurons per hari gratis, berlaku di Workers Free; saat melebihi batas pada paket Free, permintaan **gagal dengan galat** (tidak ditagih), sehingga Rp0 terjaga. Cloudflare menyatakan Customer Content tidak dipakai melatih model dan tidak disimpan setelah permintaan selesai (kecuali fitur penyimpanan seperti AI Gateway, R2, KV). Syarat desain: AI hanya membaca dan menyarankan; tidak mengambil tindakan; keluaran dapat ditolak dan masuk jejak audit; tidak mengirim data personal; tanpa AI Gateway berlog; batas harian diterapkan di aplikasi. Tidak diaktifkan sebelum desain disetujui.
3. **Canvasing:** `dikunjungi` boleh dilakukan **pemilik dan asisten** (dikonfirmasi pemilik). Peta di manajemen canvasing hanya untuk canvasing: menandai dan alur kerja; tanpa layer elektoral.
4. **PR #77 (tema):** tetap dipakai; penyempurnaan UI/UX dilakukan setelah fungsi selesai.
5. **Pemicu "Workers Builds":** pemilik menonaktifkannya.

## Hal yang perlu keputusan atau tindakan pemilik (ringkas)
- Fase 0: selesai di sisi keputusan (lihat Keputusan pemilik). Sisa: pemilik menonaktifkan pemicu "Workers Builds".
- Fase 1: buka staging di jendela privat tanpa login, catat hasilnya.
- Fase 3, 4, 5: secret key proyek restore, akun Google terisolasi, dua perangkat Web Push.
- Fase 10: catatan tertulis penerimaan label "Terbuka" BIG; unduh file Batas Kecamatan 2026 dan jalankan pemeriksa offline.
- Fase 11: target production dan sign-off tertulis.

## Catatan pembaruan
- 2026-12-30: dokumen dibuat. Fase 0: kandidat UI PR #81 aktif di staging (#65). Fase 1: unit 3x bersih pada PR #81.
- 2026-12-30 18.50: keputusan pemilik dicatat (poligon BIG 2026 sebagai kandidat, AI Workers AI, aturan canvasing, tema). Fase 10 berubah dari "menunggu keputusan" menjadi "keputusan diterima; syarat terbuka".
- 2026-12-31: Fase 6 irisan 1 selesai (rute buat dan arsip dataset, PR #83, 601 tes lulus, gerbang tulis mati secara bawaan). Pemilik memperbarui peta sendiri; perbaikan peta oleh Claude hanya dilakukan di atas pembaruan itu dan atas permintaan.
- 2026-12-31: Fase 6 irisan 2 selesai (ajukan versi dan catat bukti, PR #83, unit 603 lulus). Berikutnya irisan 3 (keputusan versi).
- 2026-12-31: Fase 6 irisan 3 selesai (keputusan versi, PR #83, unit 605 lulus). Berikutnya irisan 4 (cakupan per mandat).
- 2026-12-31: Fase 6 irisan 4 selesai (beri dan cabut cakupan per mandat, PR #83, unit 607 lulus, efek baca diuji nyata). Tersisa irisan 5 (panel UI Registry); itu menyentuh area Peta wilayah, jadi dikerjakan di atas pembaruan peta pemilik.
- 2027-01-02: staging aktif #67 (PR #84: peta layar penuh pemilik + filter Dapil). Versi #68 "tema gelap" diunggah pemilik, belum aktif; 14 binding identik, kode server sama (hanya tampilan); sumbernya belum ada di repo. Fase 7: rancangan selesai (batas Workers Free: 10 ms CPU per Cron, jadi Cron hanya memanggil satu fungsi SQL); tidak ada yang diterapkan.
- 2027-01-02: keputusan pemilik: jadwal 03.00/06.00 WIB dimulai dari tombol manual, Cron belakangan. Fase 7 irisan 7.1: proposal migrasi snapshot dan laporan harian ditulis dan dibuktikan di PostgreSQL 16 sementara (28 pemeriksaan lulus, rollback terbukti). Tidak diterapkan ke staging.
- 2027-01-02: migrasi 0064 (snapshot dan laporan harian) diterapkan ke staging setelah persetujuan pemilik; pemeriksaan read-only sesuai rancangan, tabel kosong, tanpa Cron. Versi Worker tidak berubah.
