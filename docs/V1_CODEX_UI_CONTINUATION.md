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
