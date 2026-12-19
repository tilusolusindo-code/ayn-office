# Integrasi visual AYN Office · persiapan baca-saja

**Belum disetujui, belum di-merge, belum deploy.** Pin ulang kedua head setelah
pengguna menunjuk desain yang benar-benar disetujui.

| Bukti | Commit terverifikasi |
| --- | --- |
| Basis bersama | `1d6386cc05a475dc826b2d4423cf867fa4bb2a32` |
| Kandidat Dot saat pemeriksaan | `2c26fe843d49f65ba305bead4fd15a18f2e6f987`, `feat/v1-release-candidate` |
| Preview lama Codex | `eaa5e697c599ca39def35cd836d44b2c703b07c0`, `feat/premium-executive-ui` |
| Sumber staging terakhir yang dikonfirmasi Dot | `40d484b8cda027e241530ebf92c4161fb7cdb44a`, turunan preview lama + hotfix manifest |
| Preview pribadi Codex terbaru | `da7b7d9809fc20d4a96e78e32672a0858cce0cc1`, `feat/v1-premium-ui` |

Preview terbaru menambah dua commit di atas preview lama dan bukan turunan
hotfix staging. Codex menyatakan Beranda/Agenda/Tugas adalah Tahap A–D;
Persetujuan, GIS, Sekretariat dan modul lain masih menunggu Tahap E. Jangan
menyamakan persetujuan arah dengan persetujuan seluruh UI.

## Tumpang tindih yang harus direkonsiliasi

1. `apps/office/index.html`: pertahankan warna tema yang akhirnya disetujui,
   plus atribut `crossorigin="use-credentials"` di manifest privat same-origin.
   Manifest, aset, SW dan API tetap di belakang Access; jangan menjadikannya publik.
2. `docs/HANDOFF.md`: pelihara sejarah kedua agen, sumber staging terpisah
   dari preview baru, tahap visual yang belum selesai, dan bukti backend.
3. `docs/V1_RELEASE_GATE.md`: pertahankan status gerbang Dot dan syarat
   persetujuan visual; jangan ubah bukti lokal menjadi klaim UAT.

## Setelah persetujuan penuh, urutan verifikasi

1. Ambil snapshot SHA yang disetujui dan SHA Dot terbaru ke branch integrasi
   terpisah. Cocokkan perubahan visual dengan arahan pemilik: nama tampilan
   **Adiyoga Nusyirwan**, tanpa pink, logo asli tetap terbaca di tema gelap.
   Aset sumber tidak boleh digambar ulang; jangan anggap turunan crop sudah
   disetujui bila pemilik belum menyetujuinya.
2. Hubungkan `agenda-editor.tsx` dan `agenda-panel.tsx` ke `locationId`
   sesuai `docs/GIS_AGENDA_CATALOG.md` dan migrasi PG 0037. Label bebas tetap
   teks; gunakan ID katalog eksplisit, bukan tebak nama. Clear kirim `null`,
   dan label lama tidak boleh menggambar ulang titik. Verifikasi filter/marker
   PORA, hak mandat, dan penggantian mandat. Ubah hanya wiring yang diperlukan.
3. Uji terfokus: agenda round-trip/clear dalam dialog/sheet, grid WIB dan
   agenda lintas tengah malam di browser dengan zona non-WIB, Google callback
   setelah sheet dibuka, fokus keyboard, daftar tugas berhalaman, GIS/PORA,
   pergantian mandat, device viewport serta kontras terang/gelap. Jalankan
   tes PWA manifest credential dan SW update/cache, budget/typecheck/lint.
   Fixture Codex port preview adalah sintetis dan bukan runtime cloud.
4. Deploy hanya setelah mendapat izin, ke staging yang sama setelah skema
   terverifikasi. Verifikasi Access anonim untuk HTML, API, ikon, manifest,
   SW, kemudian UAT autentik versi terintegrasi. Bukti staging lama tetap
   historis; ulang yang terdampak, satu regresi final untuk kandidat
   terintegrasi. Tidak ada persetujuan production implisit.

## Kandidat preview integrasi telah dibangun

Tindak lanjut pada branch terpisah menyelesaikan konflik HTML dengan
tema Codex dan atribut kredensial manifest. Rute Agenda menggunakan
pilihan lokasi eksplisit di atas migrasi lokal yang sudah ada. Daftar
tempat dan peta tetap sintetis; tidak ada API eksternal baru. Status ini
mengganti catatan rencana teknis sebelumnya, bukan persetujuan tampilan
atau izin promosi. Tidak ada instalasi cloud atau perubahan branch Codex.
Lihat [bukti preview](V1_UI_PREVIEW.md).
