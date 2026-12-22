# AYN Office · Jalur awal V2/V3

Patokan visual V1: `3ceab00`. Branch V1, Beranda, logo, permission, dan backend tetap utuh. [Product Blueprint](PRODUCT_BLUEPRINT.md) mendefinisikan milestone sampai V1.0, bukan daftar fitur resmi V2/V3; saat mulai tidak ada isu GitHub terbuka yang mendefinisikannya. Ini adalah **increment pertama yang independen**, bukan pengesahan bahwa seluruh V2/V3 selesai.

| Area | Sudah tersedia | Increment atau hambatan |
| --- | --- | --- |
| Agenda dan tugas | Agenda WIB, tugas, delegasi, checklist, persetujuan, peran dan mandat | Google nyata dan Push perangkat tetap dalam [checklist V1 yang sama](V1_DESIGN_LOCK_RELEASE_CHECKLIST.md). Tidak digunakan sebagai syarat increment ini. |
| PORA dan GIS | Program, event, kepanitiaan, LPJ, peta katalog sintetis | V2 menambah pencarian nama program, event, dan lokasi pada **halaman yang sedang dimuat**. Bukan pencarian lintas workspace atau global. |
| Sekretariat | Register, disposisi, arsip, template, versi dokumen | V2 menambah pencarian perihal/nomor/pihak surat dan judul/kategori dokumen/template pada **halaman yang sedang dimuat**. Navigasi halaman serta izin server tetap. |
| Keuangan dan CMS | Kas, RAB, persetujuan, reimbursements, alur editorial privat, perdagangan simulasi | Tidak membuka pembayaran/publikasi nyata. Tidak ada fitur lintas-domain baru yang diasumsikan. |
| Kesiapan produksi | Profil build lokal PostgreSQL tertutup, runbook V1, target cloud production belum tersedia | V3 menambah pemeriksa artefak build offline yang gagal tertutup pada binding/jalur tidak semestinya, preview publik, konfigurasi staging, dan resep aset lemah. Mencetak status, bukan nilai konfigurasi. [Matriks operator](V2_PRODUCTION_PREPARATION.md). |
| Histori dan lampiran | Latihan migrasi sintetis, proposal kuota/provenance, adapter scanner lokal | Belum cutover; scope histori nyata, host/retensi, audit dan integrasi lampiran production masih tertahan. |

## Scanner: pembanding Rekhastha (baca saja)

[Secure File Gateway Rekhastha](https://github.com/tilusolusindo-code/Rekhastha-Finall-aps/blob/ee9128795e432e78603cecb8095450aa71f9ef9e/docs/secure-file-gateway.md) pada commit `ee91287` adalah gateway penyimpanan privat, karantina dan pelepasan, dengan [klien antivirus opsional](https://github.com/tilusolusindo-code/Rekhastha-Finall-aps/blob/ee9128795e432e78603cecb8095450aa71f9ef9e/artifacts/api-server/src/lib/private-antivirus.ts), **bukan host atau engine antivirus yang terverifikasi**. Dokumen pada commit itu tidak membuktikan endpoint live, definisi mutakhir, isolasi operasi, SLA, atau Rp0. Implementasi juga tidak memakai kontrak AYN (nonce, ukuran dan digest, machine Cloudflare Access, kredensial terpisah). Ambil pola karantinanya saja; jangan kirim file AYN ke Rekhastha, gabungkan identitas, atau gunakan endpoint bersama. AYN tetap memerlukan [host ClamAV privat sendiri](PRIVATE_SCANNER_SIDECAR.md) yang layak dan Rp0 terverifikasi. Rekhastha dan produksi tidak disentuh.

## Uji dan peluncuran

- Pencarian hanya berjalan di browser atas respons yang sudah diotorisasi; tidak membuat request atau indeks baru. Indikator halaman terlihat, keadaan kosong tidak berarti seluruh data kosong. Uji dengan data sintetis: cari kata yang ada, kata yang tidak ada, hapus, lalu buka detail yang ada.
- Verifikasi artefak tertutup: `node tools/release/verify-production-artifact.mjs <direktori-build-fixture>`. Status sukses `fixture-artifact-verified-not-authorized` **bukan** persetujuan release, verifikasi Access nyata, proof rollback data, atau izin buka provider. Tool tidak menghubungi layanan.
- Batch berikutnya harus dipetakan ke ruang lingkup produk yang terverifikasi; jangan menafsirkan label V2/V3 sebagai izin menambah transaksi nyata, publisher, scanner bersama, atau migrasi. Simpan checkpoint increment secara terpisah. Production tetap NO-GO.

### Bukti increment
Empat skenario browser terfokus lulus setelah locator formulir surat dibuat eksplisit: PORA dan Sekretariat pada desktop serta emulasi seluler. Tiga tes pemeriksa artefak production lulus. Build production sintetis lolos status offline tertutup, build staging lolos anggaran UI; Worker staging tetap byte-identik terhadap V1. Ini bukan verifikasi perangkat fisik, provider, histori nyata, atau deployment production.

Koreksi lintas modul sebelum menutup staging: satu impor ikon penyegaran yang tertinggal pada Perdagangan Demo dipulihkan. Dua tes browser CMS/demo (desktop/mobile), TypeScript, dan build artefak production sintetis diperiksa ulang sesuai dampaknya; tidak ada perubahan perilaku data atau persetujuan transaksi. Jangan memilih versi sebelum koreksi ini untuk UAT perdagangan demo.
