# AYN Office V1 · Preview UI untuk persetujuan

> Referensi historis `b1151fe`. Untuk hasil penyempurnaan setelah persetujuan arah staging, lihat [UI V1.0](V1_UI_POLISH.md).

**Preview build lokal, data sintetis; belum ditayangkan pada staging.**
Render desktop dan mobile terang/gelap dikirim sebagai gambar, bukan mockup
yang digambar ulang. Preview ini berangkat dari vertical slice Codex
`da7b7d9`; basis backend `5354563`. Persetujuan desain dan persetujuan
production adalah dua tindakan yang berbeda.

## Apa yang berubah

- Beranda, Agenda WIB, dan Tugas mempertahankan hirarki, navigasi bawah
  mobile, sidebar desktop, serta panel detail Codex.
- Modul internal memakai permukaan, kontras, judul, formulir dan ritme
  jarak yang konsisten. Tidak ada status atau angka operasional tambahan
  yang dibuat-buat. Logo asli versi crop Codex tidak digambar ulang.
- Pilihan titik agenda tersimpan sebagai ID katalog eksplisit. Menghapus
  titik tidak membuat alamat teks ditafsirkan sebagai koordinat. Peta
  sintetis tetap punya daftar lokasi jika WebGL tidak tersedia.
- No-store, otorisasi aplikasi, manifest privat berkredensial, service
  worker, dan kontrol sesi dipertahankan. Guard backend/kontrak tidak
  diturunkan. Dua perbaikan tipe adalah pada fixture tes; satu import
  eksplisit diperlukan untuk build staging.

## Bukti dan reproduksi terfokus

1. Build lokal Office (target staging PostgreSQL dengan ID konfigurasi
   staging yang sudah sah, bukan secret). Budget memakai
   `node tests/tools/office-ui-budget.mjs`. CSS workspace tidak lagi
   dibawa ke halaman masuk.
2. `pnpm exec tsc --noEmit` dan lint file yang berubah. Uji browser dengan
   `--config playwright.preview.config.ts` atas build tadi. Konfigurasi ini
   menjalankan fixture Hono/Miniflare baru dengan loopback saja. Jangan
   mempublikasikan harness fixture atau menganggap fixture pengganti Access.
3. Cakupan uji mencakup agenda/WIB, titik lokasi dan pembatalan, Google
   dengan respons provider tiruan, transfer tugas dan pencabutan, navigasi
   keyboard/320 px, empty state, tema dan modul internal. Dua tes pemulihan
   chunk diulang setelah matcher membedakan dev dari artifact build.
4. Foto yang dikirim memperlihatkan Beranda, Agenda, Tugas, Persetujuan,
   Keuangan, Sekretariat serta Peta wilayah. Logo dan tema juga diperiksa
   melalui render asli. Fixture tidak menyertakan pengguna asli.

## Persetujuan dan tahap berikutnya

Setelah pemilik menyetujui tampilan, periksa ulang SHA ini dan jalankan
promosi ke staging privat dari versi yang diverifikasi. Kandidat memakai
kontrak Agenda yang memerlukan skema PostgreSQL 0037 (dan migration lokal
D1 0045 pada harness); jangan membuka editor versi ini di staging dengan
backend lama. Jangan menggunakan migrasi untuk rollback yang destruktif.
Google/Push nyata, scanner privat dan rekonsiliasi/cutover data belum
selesai. Production memerlukan gerbang lulus **dan** persetujuan eksplisit.

Detail: [hand-off](HANDOFF.md), [gerbang rilis](V1_RELEASE_GATE.md),
[runbook](V1_RELEASE_RUNBOOK.md).
