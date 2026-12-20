# AYN Office V1 · Kelanjutan desain Codex

Pemilik mengonfirmasi akses Android sudah pulih dan logo gelap sudah sesuai. Desain keseluruhan belum disetujui. Permintaan: lanjutkan dari Codex tanpa mengganti logo yang sudah benar.

## Acuan dan batas perubahan

- Acuan: `feat/v1-premium-ui`, commit Codex `da7b7d9809fc20d4a96e78e32672a0858cce0cc1`, cocok dengan vertical slice yang direview: Beranda dengan dua ringkasan, Agenda WIB, Tugas, dan panel detail. Perubahan terakhir Codex yang belum tercatat di GitHub tidak diklaim diikutsertakan.
- Kembalikan sumber Beranda (`apps/office/src/office-summary.tsx`) dan stylesheet vertical slice (`apps/office/src/executive-slice.css`) byte demi byte dari acuan. Navigasi, Agenda, Tugas dan panel detail yang telah terintegrasi dipertahankan. Jangan cabut integrasi lokasi agenda, kontrak API, atau hak akses.
- Logo WebP asli dengan perlakuan tema gelap yang pemilik setujui tidak diubah. Manifest credentialed dan mitigasi unduhan staging tetap tersedia. Pengembangan fungsi modul lain tidak dihapus.
- Preview memakai Chromium dan data sintetis lokal. Staging tetap di versi pemulihan Android `964212c7-b55b-49eb-87c7-4c79381d60f8` (sumber `447180f`); tidak mempromosikan preview sebelum arahan desain dikonfirmasi.

## Gerbang lain

Verifikasi histori lengkap dan proyeksi arsip Google yang sudah disaring dipisah di [preflight histori](V1_HISTORY_CUTOVER_PREFLIGHT.md). Delapan tes sintetis lulus; tidak ada backup, restore atau perpindahan data nyata. Google/Push nyata belum aktif. Scanner privat masih perlu host Rp0 yang terverifikasi. [Checklist pemilik](V1_OWNER_UAT.md) tetap satu sumber tindakan. Tidak ada perubahan production.

## Bukti preview

- Build profil staging, typecheck dan lint terfokus lulus. Gzip startup: JS 102737 / 115000 byte dan CSS 6236 / 6500 byte.
- Chromium: 8/8 skenario terfokus, termasuk dua retest penanganan API gagal dengan selector yang mengikuti konten Codex. Preview mencakup Beranda, Agenda, Tugas, panel detail, lima lebar viewport, tema terang/gelap, kondisi kosong, dan pemulihan permintaan. Tidak mengulang PWA fisik/Storage.
- Checkpoint preflight histori independen: `78447f65677d727d889f0b78f02257841ee30c3e`.
 
## Promosi 2fb2af5 ke staging privat
 
Pemilik menyetujui arah desain untuk staging pada 20 Desember 2026 WIB. Sumber runtime aktif 100%: `2fb2af5540634efaf1b5f7d2537efbaad1e4fadd`, versi Worker `e86f8878-08c0-4fd8-875a-a76ad1cec38e`, deployment `d977b299-2691-4fa1-84b2-824871625c60`. [Buka dari HP](https://ayn-office-postgres-staging.adityaluthfifatih.workers.dev/?build=2fb2af5).
 
- Artefak Worker aplikasi tidak berubah. Enam aset baru diunggah dengan MIME sesuai ekstensi; pengaman transport staging yang telah memperbaiki unduhan Android tetap dipakai. Uji offline dengan HTML build asli membuktikan respons sukses root mendapatkan `text/html`, bukan attachment, dan CSP tetap dipertahankan.
- Sebelas binding tetap, Access pemilik/TOTP dan preview off diverifikasi sebelum promosi. Browser tanpa sesi mencapai login Cloudflare Access untuk staging baru. UAT terautentikasi di HP masih menunggu pemilik. Versi rollback langsung `964212c7-b55b-49eb-87c7-4c79381d60f8` tetap tersedia; tidak perlu mengulang drill rollback yang sudah dilakukan tanpa indikasi regresi.
- Beranda dan stylesheet tetap byte-match Codex. Keuangan, Sekretariat, Persetujuan, dan Peta Wilayah dipastikan identik dengan modul yang sudah diuji serta tetap memakai tema bersama. Tidak ada redesign, edit API, migrasi ulang, pengaktifan provider nyata, Cron, atau perubahan production.
- [Checklist tunggal](V1_OWNER_UAT.md). Google belum punya akun fixture terotorisasi/klien staging yang terverifikasi. Push nyata belum dikonfigurasi dan menunggu jendela perangkat. Scanner privat belum memiliki host Rp0 terverifikasi. Preflight histori masih sintetis; tidak ada izin atau bukti backup/restore histori nyata.
