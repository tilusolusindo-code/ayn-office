# Rencana berurutan menuju V1 siap (26 Des 2026)

Status awal: skor 61,5/85, production NO-GO, staging Worker `1f194c80`, integrasi `9bf4b1b6`. Semua langkah Rp0. Setiap tahap punya bukti keluar; tahap berikutnya tidak dimulai sebelum bukti tahap sebelumnya tercatat. Production dan `main` tidak disentuh sampai Tahap 6 disetujui pemilik secara eksplisit.

## Tahap 1 — Kebersihan bukti (Claude, tanpa pihak luar)
1. Temukan tes unit yang gagal acak pada 25 Des (jalankan ulang tiga kali, simpan log), perbaiki atau catat.
2. Satu run e2e penuh bersih berurutan pada ujung integrasi terbaru, plus unit penuh dan `qa:ui-budget`.
3. Pemilik: buka alamat staging di jendela privat tanpa login, catat bahwa halaman minta login (bukti 401 dari luar). Foto atau tulis hasilnya.
Bukti keluar: V1-26 dapat dinaikkan (regresi bersih dan isolasi dari luar), tercatat di matriks.

## Tahap 2 — Lampiran siap operasi (V1-29)
1. Claude: skrip dan prosedur latihan operator (rekonsiliasi bucket dengan tabel, pemeriksaan hash, pemulihan dari salinan karantina) dan jalankan pada staging.
2. Claude: ekspor mandiri berkala objek `gate-*` (Rp0, cadangan luar bucket); prosedur dan uji ekspor-impor.
3. Pemilik: uji `.txt` di atas 64 KiB (ditolak) dan satu kali pemasangan ulang salinan (reseal) bila ada entri rusak buatan.
Bukti keluar: butir "Belum ada" di dokumen retensi tertutup; V1-29 ditinjau ulang.

## Tahap 3 — Restore independen (V1-28, V3-05)
1. Claude: terapkan skema ke proyek kosong `ayn-office-private-storage` dan pulihkan cadangan logis (66/68 tabel identik pada latihan lokal) lewat SQL.
2. Pemilik: buat secret key proyek itu, pasang lewat terminal (tidak di chat) untuk menyalin byte lampiran.
3. Claude: cek jumlah, digest dan relasi tabel serta hash byte lampiran; catat selisih.
Bukti keluar: laporan restore terpisah database dan objek; V1-28 dan V3-05 ditinjau.

## Tahap 4 — Google Calendar (V1-05, V1-06)
1. Pemilik: siapkan akun Google terisolasi (kalender uji kosong), bukan akun pribadi.
2. Claude: periksa binding dan callback staging, aktifkan hanya dengan pin kalender uji.
3. Pemilik dan Claude: UAT sinkronisasi, Meet, konflik, deduplikasi, pencabutan; cron tetap mati sampai lulus.
Bukti keluar: bukti provider nyata per alur; V1-05 dan V1-06 ditinjau.

## Tahap 5 — Web Push (V1-22)
Pemilik: perangkat terpasang (dua perangkat), izin notifikasi, jam tenang, layar terkunci. Claude: kirim satu simulasi terkontrol dalam jendela maksimum 60 menit, uji deep link, kedaluwarsa, pencabutan.
Bukti keluar: V1-22 ditinjau.

## Tahap 6 — Gerbang rilis privat (V1-30)
Keputusan pemilik: target production, biaya Rp0 terbukti, isolasi. Claude: regresi final, latihan rollback kode dan data, daftar periksa kunci (semua kunci bocor sudah diputar), tinjauan keamanan akhir. Pemilik: sign-off tertulis.
Bukti keluar: keputusan GO atau NO-GO tertulis. Sebelum itu production tetap NO-GO.

## Ditunda sampai V1 siap
- V3-12 poligon wilayah: perlu persetujuan sumber (BIG, Jakarta Satu, KPU), lisensi, atribusi.
- AI dan otomasi (V2-11, V2-13, V3-15, V3-16): perlu keputusan model lokal Rp0, privasi dan data.
- V3-14 provenance production: mengikuti Tahap 6.

## Urutan kerja yang disarankan
Tahap 1 dan 2 dapat berjalan hari ini tanpa menunggu pihak luar. Tahap 3 sampai 5 bergantung pada tindakan pemilik dan dapat dijadwalkan; Tahap 6 selalu terakhir.
