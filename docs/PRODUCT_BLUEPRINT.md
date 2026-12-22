# Product Blueprint

AYN Office mendukung administrasi pimpinan, PA, tim inti, PORA, kepanitiaan, keuangan, sekretariat, CMS dan perdagangan demo. Data eksekutif, organisasi, event, penjualan dan bantuan menempati ruang lingkup terpisah.

| Milestone | Sasaran |
| --- | --- |
| V0.1 | Fondasi lokal dan PWA installable, lalu D1, Access, invite-only dan otorisasi aplikasi |
| V0.2 | Executive Office, Personal Assistant, agenda, Google Calendar OAuth dan sinkronisasi Google Meet |
| V0.3 | Tim, mandat, undangan berjenjang, akses sementara dan domain event notifikasi tugas, undangan, persetujuan serta deadline |
| V0.4 | Program PORA, event, kepanitiaan dan GIS administratif |
| V0.5 | Keuangan, sekretariat, dokumen dan LPJ |
| V0.6 | CMS, snapshot, gift card sintetis dan perdagangan simulasi |
| V0.7 | Sistem, pengelola data demo, pemulihan dan pengiriman Web Push melalui D1 dan Cron |
| V0.8 | Mobile, aksesibilitas, pengalaman pemasangan PWA dan performa |
| V0.9 | Integrasi, audit keamanan, latihan migrasi dan uji perangkat nyata Android/iPhone, lock screen, multi-device, deduplikasi serta pencabutan akses |
| V1.0 | Rilis privat fungsional dengan PWA, Web Push dan Google Calendar aktif |

Gunakan data sintetis untuk demonstrasi. Publikasi, transaksi, voucher nyata dan pengaitan situs resmi memerlukan otorisasi sesuai ruang lingkupnya.

## V2 dan V3

V2 **Intelligent Office** memperluas alur kerja, pelaporan, pengelolaan dokumen dan kolaborasi. V3 **Executive OS** mengonsolidasikan Command Center, GIS, tata kelola dan pemulihan operasional. AI/providernya tidak diasumsikan aktif. [Blueprint rinci dan roadmap V2/V3](V2_V3_PRODUCT_ROADMAP.md) menetapkan milestone, prioritas, status, dependensi, dan acceptance criteria sekaligus batas rilisnya. Fondasi desain V1 dan semua gerbang manual tetap berlaku.

### Arah produk V3.1–V3.3

Baseline V1–V3 tetap **61 kriteria penerimaan** (30/14/17) dan tidak dicampur dengan skor ekstensi. Nama milestone V3 pada roadmap sebelumnya dipertahankan dengan alias B-V3.1–B-V3.4; ruang lingkup keamanan, pemulihan, Command Center, Sekretariat dan AI yang belum lulus tidak dianggap selesai. [Kriteria dan bukti tiap ekstensi](V2_V3_PRODUCT_ROADMAP.md#ekstensi-v3--arah-produk-20-desember-2026) menjadi sumber status terperinci.

- **V3.1 · GIS & Electoral Intelligence:** Dynamic Dapil Management, konfigurasi sementara/resmi, multi-Dapil, perbandingan versi batas dan penghitungan ulang statistik historis. Koordinat dan wilayah administratif adalah fakta dasar permanen; perubahan batas hanya menghasilkan proyeksi statistik versi baru, tidak mengubah/menghapus sumber lama. Integrasikan PORA, kampanye, Agenda, DPT agregat, TPS, demografi agregat dan hasil pemilu historis; pisahkan dataset sumber, statistik kegiatan dan statistik elektoral dengan mandat serta provenance masing-masing.
- **V3.2 · Campaign Operations:** kegiatan dan kunjungan yang dapat direncanakan, dicatat dan ditinjau menurut peran; pakai ulang Agenda/Tugas/GIS secara berizin. Heatmap dan pemerataan kunjungan, bila tersedia, menunjukkan aktivitas dan cakupan area/periode. Aktivitas organisasi atau kampanye tidak mengukur dukungan politik maupun probabilitas kemenangan.
- **V3.3 · Organizational Performance & Annual Report:** histori lintas tahun, evaluasi dampak berbukti, statistik bulanan/kuartalan/tahunan, kinerja organisasi/divisi dan perbandingan geografis/antarperiode. Annual Executive Report, laporan tahunan PORA dan pertanggungjawaban keuangan mempunyai ekspor PDF dan Excel, bahan pendukung, sumber dan audit trail.
- **Jadwal produk (WIB):** analitik otomatis 03.00, laporan eksekutif 06.00. Laporan bergantung pada snapshot analitik terverifikasi. Jadwal adalah persyaratan produk, bukan klaim Cron sudah aktif.
- **Horizon:** 2026 fondasi; 2027 pengumpulan histori dan evaluasi program; 2028 laporan untuk pimpinan serta konfigurasi Dapil berdasarkan sumber resmi; 2029 operasional terintegrasi jika gerbang terpenuhi. V4–V6 ditunda.

Design system V1 tetap dikunci. Kerjakan jalur baseline independen tanpa menunggu ekstensi, gunakan fixture sintetis dan layanan yang telah dipastikan Rp0. Production tetap NO-GO tanpa persetujuan.

## Syarat rilis V1

PWA installable di Android dan iPhone, Web Push dan integrasi Google Calendar wajib tersedia dan dikonfigurasi aktif pada rilis V1. Pengiriman Web Push tetap mengikuti izin browser dan preferensi pengguna. Koneksi Google Calendar tetap memerlukan persetujuan OAuth dari pemilik akun. Jalur implementasi, perlindungan data dan kriteria uji tercatat di [PWA, Notifikasi dan Kalender](PWA_NOTIFICATIONS_CALENDAR.md).


## Rincian V0.4

1. Fondasi program/event administratif pada workspace dan IAM yang ada — tersedia lokal. Lifecycle direncanakan, berjalan, selesai/dibatalkan (final); lokasi berupa teks. Program/event tidak memicu tindakan lintas modul otomatis.
2. Struktur kepanitiaan dengan tampilan divisi, jabatan, dan masa mandat efektif berdasarkan scope event — tersedia lokal.
3. Pembuatan dan perubahan nama divisi pada scope IAM, dengan audit dan batas event terbuka — tersedia lokal.
4. Penugasan jabatan lewat undangan IAM dari panel kepanitiaan — tersedia lokal.
5. Siklus akses sementara dan penutupan event mencabut mandat serta undangan tertunda secara atomik. Riwayat event final tersedia untuk pimpinan/PA dengan mandat workspace aktif.
6. GIS administratif memakai MapLibre dan GeoJSON sintetis, filter wilayah, layer batas/titik, lokasi event tersimpan, dan peta mini privat.

## Status V0.5

Buku kas dan RAB organisasi/event tersedia lokal dengan persetujuan terpisah, rekonsiliasi manual dan ringkasan realisasi. Register surat masuk/keluar, disposisi internal dan pengarsipan surat tersedia lokal. LPJ naratif tersedia untuk event berstatus selesai. PA membuat draf, pimpinan dengan identitas berbeda mengesahkan, dan program menghitung LPJ final. Pengesahan juga merekam angka realisasi event yang tersedia hanya bagi pimpinan. LPJ final dapat diunduh sebagai PDF sesuai akses yang sama. Buku kas organisasi/event dapat diekspor sebagai CSV berlingkup dan diaudit. Dokumen teks privat, riwayat versi, template versi tetap, finalisasi dan PDF final tersedia di Sekretariat. Bukti file privat untuk pengeluaran tersedia di simulator. Penggantian biaya organisasi/event tersedia dari pengajuan hingga pencatatan pembayaran dan hanya masuk realisasi setelah dibayar. RAB program dan divisi mencakup lingkup, realisasi dan ekspor CSV yang diaudit. Dokumen dan LPJ mendukung lampiran privat berversi melalui simulator. Buku kas pribadi, merchandise, dan dana bantuan dipisah dari organisasi/event. Buku pribadi milik identitas pimpinan, dan merchandise serta dana bantuan memakai persetujuan antaridentitas.

V0.5 menutup cakupan lokal. Validasi staging Cloudflare Access dan R2, serta aktivasi publikasi dan transaksi nyata, tetap memerlukan persetujuan dan pemeriksaan rilis.


## Status V0.6

Alur editorial internal tersedia lokal: PA membuat, merevisi, dan mengajukan draf teks; Pimpinan berbeda identitas menyetujui atau meminta revisi. Draf serta revisi tetap privat. Ekspor snapshot terpisah dan simulasi import/remove pada public-web localhost tersedia. Gift card dan perdagangan simulasi tersedia lokal di Office: Pimpinan menerbitkan kredit sintetis dan Pimpinan/PA dapat membuat pesanan sintetis. Tidak ada transaksi atau efek finansial nyata. Publikasi live dan staging autentikasi tetap di luar checkpoint lokal.


## Status V0.7

Operator dapat membuat, meninjau, membackup dan memulihkan satu batch tetap data sintetis, serta menjalankan latihan cleanup D1/R2 lokal terisolasi. Tidak ada pemulihan produksi atau koneksi ke proyek lain.


V0.7 juga mempunyai preferensi lokal, D1/Cron dengan deduplikasi per perangkat, retry, pengingat agenda AYN dan briefing harian. Adaptor Web Push development tersedia dalam keadaan off. Perangkat nyata, penerimaan provider, konfigurasi staging dan rilis tidak disimpulkan dari tes sintetis.


## Status V0.8

Cakupan lokal mencakup navigasi cepat yang sadar panel/mandat, reflow mobile, fokus keyboard, pemulihan kegagalan modul, pemasangan PWA dengan fallback manual, serta pemuatan chunk privat hanya sesudah login. Tidak ada migrasi baru atau perubahan backend. Instalasi native, staging, dan Web Push pada ponsel nyata tetap menjadi gerbang V0.9.
