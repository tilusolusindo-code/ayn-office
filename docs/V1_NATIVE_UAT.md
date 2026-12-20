# AYN Office V1 · UAT alur native mobile

Baseline `69e0e6d`: hasil UAT pemilik belum menerima desain final. Pemilik meminta struktur aplikasi mobile, bukan perapian CSS saja, dan mengizinkan UAT staging untuk perubahan UI. Logo yang telah disetujui, identitas merah-putih-hitam, backend, RBAC, API, logika, dan pemisahan Cloudflare/Supabase tetap dipertahankan. Staging hanya sintetis; tidak ada izin production.

## Struktur yang diuji

- **Beranda:** briefing kantor dengan prioritas, tugas yang terlambat, jadwal WIB dengan penanda berlangsung/berikutnya, dan kas tercatat. Angka halaman parsial tidak dianggap total lengkap. Tiap ringkasan menautkan ke modul, bukan menduplikasi formulir.
- **Agenda dan Tugas:** agenda diurutkan berdasarkan timestamp dengan batas hari WIB; acara yang melintasi tengah malam diberi label lanjutan. Tugas mempertahankan grup dan panel detail, dengan label/metadata dibungkus pada layar sempit. Editor dan detail memakai alur eksplisit.
- **Keuangan, Sekretariat, Persetujuan:** buka modul langsung ke ringkasan dan daftar. Pilih baris untuk detail, atau aksi baru untuk formulir pendek dalam lembar modal. Hak dan perilaku transaksi, pemeriksaan, disposisi, arsip dan dokumen tetap. Lead list tidak memperlihatkan form keputusan secara permanen.
- **Peta Wilayah:** peta dulu; filter serta daftar/detail lokasi dibuka terpisah. Lokasi dan batas sintetis melalui MapLibre lokal, dengan fallback daftar bila WebGL tidak tersedia. Tidak ada tile/geocoding pihak ketiga. MapLibre adalah perender [BSD-3-Clause](https://github.com/maplibre/maplibre-gl-js/blob/main/LICENSE.txt), bukan lisensi data. Untuk peta operasional, pilih cakupan dan rilis dataset secara eksplisit; verifikasi hak distribusi, tahun, CRS dan atribusi per layer, misalnya [BIG/Ina-Geoportal](https://geoportal.big.go.id/indekspetarbi/). [Kebijakan tile publik OSM](https://operations.osmfoundation.org/policies/tiles/) bukan izin distribusi tile offline atau jaminan kapasitas; tidak dipakai.
- **Alur sekunder:** pembuatan draf CMS, undangan, penggantian biaya, program dan event PORA melalui aksi eksplisit. Primitif `NativeSheet` dan `NativeState` memakai tema yang sama dan menjaga fokus saat lembar ditutup. Tema bar sistem mengikuti pilihan aplikasi; viewport-fit dan safe area dipertahankan. Tampilan bar sistem iOS/Android aktual tetap uji fisik, bukan asumsi dari emulasi.
- Logo dan jalur manifest PWA ber-kredensial tetap sama. Perubahan metadata `theme_color` tidak mengubah scope, `start_url`, atau perlindungan Access. Tidak mengganti service worker atau mengundurkan kontrol offline.

## Bukti kandidat

- Build profil PostgreSQL staging; bundle backend byte-for-byte sama. CSS startup 6.243 byte gzip (batas 6.500), JS 102.778 (batas 115.000).
- Tes agenda fokus 1/1: urutan lintas malam di Jakarta dan eksklusi batas hari. Pengujian browser terfokus desktop/mobile: 24 skenario suite utama dan 2 tambahan akses/undangan. Retest hanya kelompok yang perlu koreksi selector/isolasi fixture, bukan backend audit. Modul nyata di staging masih menunggu UAT owner.
- Pengiriman kandidat memakai MIME aset eksplisit dan penjaga outlet staging dari regresi Android. Data staging, token, integrasi provider dan cron tidak diubah.

## Satu UAT HP

Buka dari Android/iPhone yang sudah dipakai. Jangan instal ulang kecuali diagnosis benar-benar mengharuskan. Cek bar sistem terang/gelap dan pemotongan/keyboard/safe area; logo gelap tetap; Agenda urut WIB serta detail; Tugas dari daftar ke detail; Keuangan dan Sekretariat dari ringkasan ke detail lalu ke formulir; Persetujuan hanya menampilkan formulir saat diminta; peta dapat digeser/diperbesar dan daftar tetap tersedia. Verifikasi dengan data sintetis. Satu balasan berisi perangkat, langkah dan hasil/masalah sudah cukup; persetujuan final tetap terpisah.

[Checklist gerbang provider, scanner, dan histori](V1_OWNER_UAT.md) tidak berubah. Google dan Push nyata tetap memerlukan identitas/jendela uji; scanner perlu host privat Rp0; migrasi nyata memerlukan scope dan backup/restore. Tidak mengulang pemasangan PWA, Storage atau audit backend yang tidak terdampak.

Pemeriksaan visual akhir menemukan teks pemilih buku berpotensi terpotong ketika dua dropdown tampil berdampingan. Pemilih sekarang ada di lembar terpisah, dengan nama buku aktif terbaca pada ringkasan; transaksi memakai tanda panah teks, bukan emoji. Retest Keuangan desktop dan mobile lulus 2/2 setelah perubahan tersebut.

## Staging aktif

Checkpoint aplikasi: `abd113a39baf5bfc4caa7fed7eafa2bfded6b8c1`; versi Worker `0ffc9d79-daaa-477d-aa8e-40ef2ed37625` pada 100%; deployment `f509861a-fbe5-4bef-86e7-a5e981123dfb`. [Buka UAT dari HP](https://ayn-office-postgres-staging.adityaluthfifatih.workers.dev/?build=abd113a). Root, JavaScript, manifest, service worker, dan health API anonim semuanya dialihkan ke Access yang tepat. Access tetap hanya pemilik dengan TOTP, preview dan Cron nonaktif; tidak ada perubahan bucket, role, provider, migrasi atau production. Versi rollback: `e86f8878-08c0-4fd8-875a-a76ad1cec38e`. Tidak memutar ulang rollback yang telah teruji; kondisi aplikasi setelah login dan bar sistem fisik masih menunggu pemilik.
