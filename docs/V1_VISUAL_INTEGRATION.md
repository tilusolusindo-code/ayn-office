# Persiapan integrasi visual V1 (belum disetujui)

Perbandingan baca-saja: preview Codex ada di `feat/premium-executive-ui`
(`eaa5e697`), bukan placeholder `feat/v1-premium-ui`; basis bersama
`1d6386c`. Hotfix staging `40d484b8` adalah turunan preview yang hanya
mengubah link manifest. Kandidat backend tidak menerima UI dalam checkpoint
ini; tunggu persetujuan desain dan pastikan SHA yang benar-benar dilihat.

## Sesudah desain disetujui

1. Pin SHA desain dan kandidat backend terbaru pada branch integrasi, tanpa
   memindahkan cabang Codex atau langsung merge ke main. Periksa tiga file
   yang berubah di kedua jalur: `apps/office/index.html`, `docs/HANDOFF.md`,
   dan `docs/V1_RELEASE_GATE.md`. Pertahankan tema dari desain yang disetujui
   sekaligus `crossorigin="use-credentials"` untuk manifest privat. Gunakan
   hasil UAT Dot terbaru dan gabungkan bukti visual Codex, bukan memilih
   satu dokumen dan membuang bukti cabang lain.
2. Hubungkan editor dan peta Agenda ke [kontrak ID katalog](GIS_AGENDA_CATALOG.md).
   Preview lama masih memilih titik dari nama teks. Gunakan `entry.locationId`,
   POST/PATCH pilihan yang valid, dan `null` untuk melepas titik. Venue teks
   tetap bebas; nama sama tidak boleh memunculkan lagi titik yang dilepas.
   Periksa juga pergantian/pencabutan mandat pada tampilan GIS. Marker PORA
   interaktif dan daftar yang dapat diakses tetap dipertahankan. Tidak ada
   pengiriman lokasi pengguna ke layanan peta eksternal.
3. File logo sumber tidak berubah. Preview memakai turunan yang dipotong;
   cocokkan dengan logo yang disetujui pemilik dan gunakan file WebP asli
   bila persetujuan tidak mencakup turunan. Fixture PA visual bersifat
   sintetis, khusus staging, dan tidak ikut bundel/data production.
4. Jalankan typecheck, lint, budget, dan tes terfokus Agenda/PORA, sesi dan
   mandat, navigasi, manifest autentik dan pembaruan service worker. Terapkan
   0037 hanya pada staging privat yang diverifikasi bila diperlukan kandidat
   dan setelah tahapan yang diizinkan. Konfirmasi Access/MFA tetap utuh.
   Ulangi hanya UAT yang terdampak; satu regresi final pada versi terintegrasi.

Catatan setelah UAT iPhone: `feat/v1-premium-ui` telah bergerak ke
`da7b7d9`, sementara deployment yang dicek masih `40d484b`.
Perbandingan di atas hanya berlaku pada basis preview yang benar-benar
dilihat pengguna. Periksa ulang diff SHA yang disetujui nanti; jangan
menganggap branch baru sudah disetujui atau sudah di staging.
