# V1 · UAT Android fisik · 20 Desember 2026, 09.09 WIB

Build yang diperiksa: `04604c9cbc3f1939d101f362dee38e65dece73d3`. Saat laporan diterima, metadata Cloudflare menunjukkan 100% trafik staging di versi `836197f5-ac4a-4400-8fba-2edf97515afa`, deployment `dfbf5710-f022-4f1b-a302-9f2e07c3d51e`, Cron kosong dan URL preview nonaktif. Deklarasi pemilik disalin sebagai temuan terstruktur, tanpa rekaman layar, akun, atau data privat. `25151bb` diterima sebagai checkpoint pengembangan, bukan build fisik yang diuji.

| Skenario perangkat | Bukti / hasil |
| --- | --- |
| Beranda, logo, identitas, tema dalam aplikasi, navigasi, subhalaman, kalender, filter Tugas/Persetujuan, formulir | **Lulus visual sesuai laporan pemilik**, dengan pengecualian di bawah. Desain V1 tetap dikunci. |
| Membuat agenda | **Lulus**: agenda sintetis berhasil dibuat pada Android. |
| Tombol Kembali di tab utama | **Lulus setelah buka ulang**; tombol tambahan hilang. |
| Bar navigasi sistem | **Terbuka**: merah terang pada dua tema; bedakan tema halaman, manifest terpasang, dan keputusan Android/Chrome. Uji ulang fisik; jangan menyamakan metadata dengan hasil bar sistem. |
| Titik pada kalender bulanan | **Terbuka**: semua tanggal bertitik. Bukti fisik berikutnya perlu bulan/tanggal WIB beserta agenda aktif/berulang, batal, dan batas 00.00 WIB; tampilan saja tidak membuktikan akar masalah. |
| Penghitung Tugas saya | **Terbuka**: tampil “1 aktif” ketika filter tidak cocok. Cocokkan jumlah dengan filter dan batas halaman. |
| Notifikasi, Peta, ikon perbarui | **Terbuka**: posisi tanggal-waktu, jarak Lokasi/Titik, dan konsistensi refresh termasuk PORA perlu regresi. |
| Scroll dengan keyboard aktif dan iPhone | **Belum diuji pada kandidat visual ini**. Instalasi PWA/standalone Android dan iPhone serta uji Storage terdahulu tetap tercatat lulus, tidak diulang tanpa alasan regresi. |

Ini bukan sign-off seluruh UAT atau persetujuan production. Lihat [daftar tindakan manual V1](V1_DESIGN_LOCK_RELEASE_CHECKLIST.md), dan [acceptance criteria V2/V3](V2_V3_PRODUCT_ROADMAP.md).
