# Daftar penerimaan staging akhir (GIS V3 + UI/UX) — 30 Des 2026

Status: draf untuk PO. Skor 61,5/85 dan production NO-GO tidak berubah oleh dokumen ini. "Staging final" berarti **kandidat staging yang terbukti dan tercatat**, bukan produksi.

## A. Bukti versi (saya, hanya baca)
- [ ] Versi aktif tercatat (ID, waktu, pemilik) dan 14 binding identik dengan versi sebelumnya (hash).
- [ ] Skrip Worker aktif = build dari commit PR #75 yang tercatat (hash sama dengan build lokal).
- [ ] Setiap perubahan yang sudah masuk staging ada di repo (cabang + commit). **Terbuka:** versi #64 "gis fullscreen" belum ada di repo.
- [ ] `AYN_STAGING_GIS_GEOMETRY_INGEST` tidak diisi (pintu ingest tertutup).

## B. Pemeriksaan browser (PO, dengan tangkapan layar)
- [ ] `/gis-uji/index.html` terbuka, peta tampil (tile OSM), tanpa galat CSP di konsol.
- [ ] Layer Kelurahan dan Kecamatan tampil; layer RT: catat apa adanya (data RT belum ada).
- [ ] Layer Dapil memuat label "contoh, belum terverifikasi KPU, bukan batas resmi".
- [ ] Panel Registry tampil hanya untuk pemilik; peran lain tidak melihatnya.
- [ ] Halaman utama (peta, beranda) terbuka tanpa galat; tampilan ponsel tidak terpotong.
- [ ] Mode gelap dan terang terbaca (kontras teks redup).

## C. Keamanan (tidak boleh ada yang gagal)
- [ ] Tanpa login Access, halaman ditolak.
- [ ] Tidak ada data resmi/nyata di staging; semua angka berlabel sintetis.
- [ ] Tidak ada perubahan pada produksi, `main`, atau Supabase produksi.

## D. Keputusan PO yang menentukan "selesai"
1. PR #77 (tampilan baru): Draft sampai QA visual, lalu digabung ke cabang integrasi.
2. Perubahan "gis fullscreen": di-commit ke cabang untuk ditinjau.
3. Aturan canvasing (`dikunjungi` oleh pemilik dan asisten): konfirmasi bahwa itu keputusan PO.
4. Sumber dan izin data batas wilayah (BIG/KPU/Pemprov DKI), tertulis.
5. Menonaktifkan pemicu "Workers Builds" yang selalu gagal.

## E. Di luar staging final (jangan dikerjakan sebelum A–D)
Impor data resmi, PostGIS, produksi, penggabungan ke `main`, Quick Count sungguhan (teks hukum primer harus dibaca dulu).
