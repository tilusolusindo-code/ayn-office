# Matriks penerimaan AYN Office V1–V3.3 · 85 kriteria

**Cakupan bukti:** roadmap dasar `379bd72`, backend sampai `941165b`, dan kandidat frontend Codex `515cdd0` dengan salinan patch API `8312d7e` (asal `97231ff`). Bukti kandidat frontend bukan promosi staging, bukti role cloud, atau UAT perangkat. Staging privat yang tercatat di HANDOFF tetap `4bba853` pada acuan ini. Production **NO-GO**; pekerjaan sintetis tidak mengesahkan data nyata, konfigurasi penyedia, atau jadwal cloud.

Satu baris berbobot satu. Selesai = 1; sebagian selesai/parsial = 0,5; belum dikerjakan/terblokir = 0; bulatkan ke persen terdekat. Nomor dua digit dan judul baseline dipertahankan dari laporan *AYN Office – Roadmap dan Bukti V1–V3* (acuan `f3449e5`); awalan versi membedakan nomor berulang. Judul V3.x di tabel baseline adalah nomenklatur lama, bukan ruang lingkup baru G/C/A. Skor ini ukuran penerimaan berbasis bukti, bukan kesiapan produksi.

| Kelompok | Kriteria | Selesai | Parsial | Belum | Terblokir | Poin | Progres |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| V1 | 30 | 20 | 5 | 0 | 5 | 22,5 | 75% |
| V2 | 14 | 7 | 3 | 1 | 3 | 8,5 | 61% |
| V3 | 17 | 6 | 5 | 0 | 6 | 8,5 | 50% |
| V3.1 | 9 | 0 | 5 | 3 | 1 | 2,5 | 28% |
| V3.2 | 4 | 0 | 0 | 4 | 0 | 0 | 0% |
| V3.3 | 11 | 0 | 6 | 5 | 0 | 3 | 27% |
| Total | 85 | 33 | 24 | 13 | 15 | 45 | 53% |


## Bukti yang ditambahkan setelah laporan baseline

- Validasi G03 fixture: checksum/metadata rilis diuji pada dua versi sebelum replay. Checksum bukan sertifikasi penerbit atau persetujuan input resmi.

- `4bba853` (staging): tampilan Agenda kantor bulanan WIB dari API yang sudah ada; jika hasil dipaginasi, angka bukan total. Aplikasi tidak menghitung Agenda pribadi atau yang dibatalkan.
- `97231ff` (backend, uji PostgreSQL sintetis): agregat Agenda kantor 12/4/1 bucket bulan/kuartal/tahun WIB, tidak dibatasi halaman 30 baris; tidak mencakup modul lain atau histori laporan.
- `e100dd0`, `6005d3e`, `941165b` (rehearsal lokal): snapshot 03.00 → laporan 06.00 WIB, cek kelengkapan manifest per ID dan watermark, retry idempotent, publikasi tertahan bila data belum lengkap, serta preview revisi terlambat tidak menimpa data terbit. Bukti ini menguatkan A10/A11; belum ada jadwal/publikasi cloud.
- `515cdd0` (branch frontend): panel Analytics Agenda menggunakan kontrak di atas lewat cherry-pick `8312d7e`; kandidat terpisah, tidak otomatis menutup acceptance lintas modul, perangkat, atau staging. Tidak mengubah nilai baseline.

Lihat [roadmap](V2_V3_PRODUCT_ROADMAP.md), [HANDOFF](HANDOFF.md), [kontrak Codex](CODEX_FRONTEND_API_HANDOFF.md), dan [daftar blocker manual](V1_V3_MANUAL_GATES.md).

## Baseline V1 · Rilis privat fungsional

| ID (nomor asal) | Kriteria | Status | Lingkup penerimaan dan catatan | Bukti asal laporan |
| --- | --- | --- | --- | --- |
| V1-01 | Access, runtime & sesi | Selesai | Worker staging privat; Access satu akun, TOTP, preview off; sesi invite-only, logout/pencabutan sesi, PostgreSQL via Hyperdrive dan Storage privat. Routing anonim diuji; staging ≠ production. | HANDOFF; ARCHITECTURE |
| V1-02 | IAM & mandat berjenjang | Selesai | Workspace → event → divisi; owner, PA, administrator, bendahara, ketua pelaksana/divisi, anggota; undangan, penerimaan/penarikan, kedaluwarsa, perpanjangan, pencabutan cabang, serah terima dan riwayat per mandat. Fungsi dan tes sintetis tersedia; UAT cloud dua identitas dicatat terpisah. | PERMISSIONS; V1_STAGING_UAT |
| V1-03 | Beranda / Executive Office | Selesai | Agenda WIB dan briefing, ringkasan tugas, persetujuan, kas organisasi, PORA dan aktivitas/notifikasi dengan status kosong, memuat, gagal, dan batas halaman. Menggunakan API, bukan mock UI; angka staging berasal dari fixture. | V1_BERANDA_DESK; office-summary.tsx |
| V1-04 | Agenda dan kalender AYN | Selesai | Jadwal kantor/pribadi sesuai izin, hari/minggu/bulan, tambah/ubah/batal, benturan, audit, briefing/agenda berikutnya; lokasi teks atau titik katalog. Simpan agenda sintetis lulus fisik; bug titik pada tanggal kosong diperbaiki dan diuji browser. Retest tampilan perangkat tercakup pada gerbang UAT akhir. | PRODUCT_BLUEPRINT; UAT fisik |
| V1-05 | Google Calendar: implementasi | Sebagian selesai | OAuth terikat sesi/identitas, pemilihan kalender, disconnect, outbox dan deduplikasi, kirim agenda bersama, Meet, impor pratinjau, delta dan tinjauan konflik. Implementasi dan pengujian tiruan ada; operasi live dan beberapa alur lanjutan seperti impor berulang/seharian atau penarikan otomatis belum terbukti/tersedia sesuai dokumen. Tidak mengambil kalender pribadi nyata. | PWA_NOTIFICATIONS_CALENDAR; V1_RELEASE_GATE |
| V1-06 | Google Calendar: aktivasi live | Terblokir | Nonaktif. Perlu klien OAuth web staging, identitas dan kalender sintetis, consent pemilik, callback, sinkronisasi/Meet, konflik, deduplikasi, pencabutan dan jadwal yang sah. | V1_PROVIDER_OPERATOR_RUNBOOK |
| V1-07 | Team Office / Tugas | Selesai | Direktori anggota langsung, delegasi, mulai/ajukan/setujui/kembalikan, tenggat, checklist dengan audit versi, komentar, pengalihan dan generation, lampiran dengan izin per penugasan. Filter dan angka Tugas saya lulus fisik. Simpan tugas dan keputusan tidak diuji ulang pada UAT HP terbaru. | MODULE_REGISTRY; PERMISSIONS; UAT fisik |
| V1-08 | Persetujuan administratif | Selesai | Pengajuan, tarik, tinjau/setujui/tolak oleh atasannya pada mandat asli, hasil final, audit, pemberitahuan. Tidak menjalankan pembayaran, publikasi, atau perubahan domain otomatis. Bukti browser; UAT HP hanya membuka detail. | API_CONTRACTS; PERMISSIONS; UAT fisik |
| V1-09 | PORA / Program dan kegiatan | Selesai | Program/event dengan lifecycle, status, lokasi katalog, divisi dan kepanitiaan, mandat sementara, undang jabatan; penutupan event mencabut mandat/undangan tertunda dan menyimpan riwayat sesuai izin. | PRODUCT_BLUEPRINT; pora-panel.tsx |
| V1-10 | GIS administratif dasar (V0.4) | Selesai | Peta batas/titik, detail lokasi, filter wilayah/status, peta mini serta tautan lokasi Agenda/PORA. Lulus sesuai lingkup V1 yang memang memakai geometri sintetis. Batas administratif resmi bukan klaim V1. | GIS_AGENDA_CATALOG; pora-map.tsx |
| V1-11 | Buku kas dan bukti transaksi | Selesai | Kas organisasi/event, pribadi pimpinan, merchandise, dana bantuan; transaksi, pemeriksaan antaridentitas/rekonsiliasi, saldo dan realisasi server, bukti privat, ekspor CSV berlingkup/audit. Data uji bukan transaksi/transfer uang. | PRODUCT_BLUEPRINT; finance-panel.tsx |
| V1-12 | RAB / anggaran | Selesai | RAB dari organisasi/event/program/divisi sesuai cakupan, persetujuan terpisah, realisasi, ekspor yang diaudit. Semua angka staging contoh. | PRODUCT_BLUEPRINT; finance-panel.tsx |
| V1-13 | Penggantian biaya | Selesai | Pengajuan organisasi/event, pemeriksaan, bukti, catat pembayaran/rekonsiliasi. Hanya yang dibayar dihitung sebagai realisasi; tidak ada pembayaran sungguhan di pengujian. | PRODUCT_BLUEPRINT; reimbursement-panel.tsx |
| V1-14 | Sekretariat / persuratan | Selesai | Register masuk/keluar, nomor/perihal dan pihak, disposisi ke PA, riwayat/audit, pengarsipan. Isi surat, aktor uji tambahan dan kegiatan menggunakan fixture. | PRODUCT_BLUEPRINT; secretariat-panel.tsx |
| V1-15 | Dokumen & template V1 | Selesai | Dokumen teks privat, kategori/kerahasiaan, template versi tetap, draf/revisi, riwayat, finalisasi terpisah, PDF final dan lampiran berversi. | PRODUCT_BLUEPRINT; documents-panel.tsx |
| V1-16 | LPJ PORA | Selesai | LPJ event selesai, draf naratif PA, pengesahan pimpinan berbeda identitas, snapshot realisasi yang berizin, hitung LPJ final per program, PDF dan lampiran privat. | PRODUCT_BLUEPRINT; pora-report.tsx |
| V1-17 | Storage privat untuk staging | Selesai | Byte sintetis upload/download lulus fisik Android dan uji edge; kontrol REST privat dan akses berlingkup diuji pada cakupan yang dicatat. Tidak menyatakan setiap panel/file lulus UAT perangkat atau produksi. | V1_RELEASE_GATE; V1_STAGING_UAT |
| V1-18 | CMS privat & snapshot | Selesai | PA membuat/merevisi/mengajukan draf, pimpinan meninjau dan menyetujui/minta revisi; snapshot privat, simulasi import/remove public-web lokal. Publikasi situs resmi tidak diaktifkan dan tidak dinilai sebagai kewajiban demo V1. | PRODUCT_BLUEPRINT; cms-panel.tsx |
| V1-19 | Perdagangan demo | Selesai | Katalog/keranjang, gift card, saldo kredit, pesanan dan kontrol pengulangan order. Unit sintetis; terpisah dari kas dan sistem pembayaran. Kredit, voucher dan transaksi nyata di luar demo. | MODULE_REGISTRY; V2_V3_DELIVERY_TRACK |
| V1-20 | Kotak masuk / notifikasi internal | Selesai | Aktivasi/renew/serah terima/cabut, penugasan/checklist-komentar/pengalihan, persetujuan serta tenggat, baca/belum baca, deep link dan scope/generation sesuai jenis pemberitahuan. Waktu notifikasi diuji fisik Android. | PWA_NOTIFICATIONS_CALENDAR; UAT fisik |
| V1-21 | Web Push: fondasi teknis | Sebagian selesai | Preferensi per perangkat, kategori/jam tenang, briefing/pengingat, outbox/lease/retry/deduplikasi, payload layar kunci generik, runner terpisah. Simulator/transport tiruan dan guard ada; Cron dan provider live nonaktif. | PWA_NOTIFICATIONS_CALENDAR; V1_RELEASE_GATE |
| V1-22 | Web Push: penerimaan nyata | Terblokir | Belum ada uji opt-in, layar terkunci, dua perangkat, satu kiriman, jam tenang, deep link, subscription kedaluwarsa dan pencabutan pada provider sungguhan. Perlu perangkat terpasang, secret staging dan jendela maksimum 60 menit. | V1_PROVIDER_OPERATOR_RUNBOOK |
| V1-23 | PWA, pengaturan dan cache privat | Selesai | Manifest, ikon, instalasi asli Android/iPhone dan standalone lulus fisik; service worker tanpa cache privat, update/offline diuji lokal. Pengaturan tema, profil/mandat, logout, petunjuk pemasangan. Bar OS fisik dicatat terpisah. | V1_RELEASE_GATE; UAT fisik |
| V1-24 | Design system, responsivitas dan a11y | Sebagian selesai | Standar V1 3ceab00 dipertahankan; logo, tema, bottom nav/sidebar, dialog, keyboard, fokus, area aman dan state modul; kode label build perangkat tersedia. Retest perubahan tanggal, tipografi/fokus dan bar OS Android belum ditutup. | V1_DESIGN_LOCK_RELEASE_CHECKLIST; HANDOFF |
| V1-25 | System Management / pengelola data demo | Selesai | Plan, seed, status, backup, clean, restore, rehearse untuk batch sintetis tetap; tidak menerima sembarang dokumen/DB dan tidak memulihkan production. | DEMO_DATA |
| V1-26 | Audit, isolasi dan regresi rilis | Sebagian selesai | Audit append-only per domain, isolasi workspace/RBAC/RLS, kompatibilitas dan tes tersedia. Smoke staging anonim dan uji backend sebelumnya lulus pada cakupannya; UAT lintas identitas sah dan regresi final terintegrasi bukan terbukti dari itu. | SECURITY; PERMISSIONS; V1_RELEASE_GATE |
| V1-27 | Histori: latihan sintetis | Sebagian selesai | 48 tabel/5 objek pada latihan yang dicatat; tambahan 4 tabel surat/checklist direplay sintetis, 6 histori Google dibandingkan sebagai arsip privat, bukan runtime; bukan importir umum atau izin migrasi. | V1_RELEASE_GATE; V1_HISTORY_CUTOVER_PREFLIGHT |
| V1-28 | Histori: otorisasi, restore dan cutover | Terblokir | Sumber/cakupan/watermark, freeze, penulis tunggal, backup dan restore independen, cek jumlah/digest/relasi DB serta byte lampiran. Tidak ada import/migrasi nyata. | V1_HISTORY_CUTOVER_PREFLIGHT; V1_RELEASE_RUNBOOK |
| V1-29 | Scanner & kontrol dokumen production | Terblokir | ClamAV privat/transport lokal dan sebagian kontrol provenance diuji. Storage production tetap fail-closed menunggu host privat always-on Rp0, signature live, ACL/audit, kuota/retensi/legal hold dan pemulihan. Gateway Rekhastha bukan antivirus. | SCANNER_HOSTING_RP0; V1_PRODUCTION_ATTACHMENT_GATE |
| V1-30 | Rilis privat V1.0, rollback dan sign-off | Terblokir | Rollback kode Worker staging teruji; beda dari rollback data. Profil production lokal tertutup, target/isolasi/biaya production belum dibuktikan dan approval serta regresi final belum ada. Production NO-GO. | V1_RELEASE_RUNBOOK; HANDOFF |

## Baseline V2 · Intelligent Office

| ID (nomor asal) | Kriteria | Status | Lingkup penerimaan dan catatan | Bukti asal laporan |
| --- | --- | --- | --- | --- |
| V2-01 | V2.1 · Pencarian PORA | Selesai | Program/event dan lokasi dari halaman aktif yang sudah berizin; hasil kosong dan pagination tidak dianggap pencarian global. Browser sintetis lulus. | 04604c9 |
| V2-02 | V2.1 · Pencarian surat & arsip | Selesai | Perihal/nomor/pihak surat, judul dokumen dan template, filter kategori/status pada halaman dimuat. Tidak memperluas hak akses. | 04604c9; 5a693f5 |
| V2-03 | V2.2 · Antrean kas | Selesai | Perlu tindakan berdasarkan aksi server (approve/reject/reconcile); filter halaman aktif tidak mengubah saldo/total kas. | 25151bb |
| V2-04 | V2.2 · Paket agenda .ics | Selesai | Ekspor manual agenda aktif kantor pada hari WIB; tanpa catatan/lokasi/pribadi; ekspor ditahan bila data tidak lengkap. | 25151bb |
| V2-05 | V2.2 · Antrean tugas & tindak lanjut | Selesai | Perlu tindakan saya sesuai izin/transisi/checklist. Draf tindak lanjut hanya prefill judul; pilih penerima/tenggat, simpan eksplisit, retry ID/payload identik. Tidak ada tautan backend atau aksi otomatis. | 5a693f5; 698fcee; 4620310 |
| V2-06 | V2.2 · Pelaporan terukur | Selesai | Agenda resmi hari WIB; jumlah tugas/persetujuan berdasar mandat/halaman; saldo kas server organisasi hanya untuk pimpinan. Sumber/waktu/batas angka terlihat. | 5a693f5; 4620310 |
| V2-07 | V2.3 · Intelligent Document lokal | Selesai | Pencarian literal versi tersimpan, provenance versi template yang persis, dan compare dua versi dengan cek izin ulang, diff lokal terbatas. Tidak baca lampiran, kirim teks keluar, atau membuka izin baru. | 7019cfb; 2c71b79; e26c135 |
| V2-08 | V2.3 · Kolaborasi lintas divisi | Sebagian selesai | Akses dan tindakan sumber tetap dibatasi mandat; tugas/agenda/PORA, disposisi dan audit sudah ada. Perutean/orkestrasi sepenuhnya lintas divisi tidak tersedia. | V2_V3_PRODUCT_ROADMAP; PERMISSIONS |
| V2-09 | V2.3 · OCR dan ekstraksi isi file | Terblokir | Tidak aktif dan bukan hasil dari fitur cari isi dokumen. Perlu keputusan mesin lokal Rp0, izin data, cakupan dokumen sintetis dan kontrol scanner untuk byte file. | V1_V3_MANUAL_GATES |
| V2-10 | V2.3 · Pencarian semantik | Belum dikerjakan | Belum ditemukan indeks atau pencarian semantik dalam implementasi yang diperiksa. Pencarian saat ini eksplisit/literal dan terbatas pada data yang sudah berizin. | V2_V3_PRODUCT_ROADMAP; documents-panel.tsx |
| V2-11 | V2.3 · Ringkasan, retensi, perutean | Terblokir | Ringkasan berbasis model, retensi otomatis, dan perutean cerdas belum tersedia. Perlu izin data, kebijakan retensi/legal hold dan review manusia. Disposisi manual tidak dihitung sebagai otomasi. | V2_V3_PRODUCT_ROADMAP; V1_V3_MANUAL_GATES |
| V2-12 | V2.4 · Briefing dan intelijen non-AI | Sebagian selesai | Ringkasan WIB, indikator deterministik, sumber dan scope jelas. Analitik/KPI lanjutan dan rekomendasi terukur belum lengkap; perlu definisi KPI dan data sah. | 5a693f5; 4620310 |
| V2-13 | V2.4 · AI Assistant | Terblokir | Tidak ada model aktif/rekomendasi otomatis. Perlu persetujuan opsi lokal Rp0, privasi, data diizinkan, provenance dan evaluasi; fase pertama baca-saja. | V2_V3_PRODUCT_ROADMAP; V1_V3_MANUAL_GATES |
| V2-14 | Gate keluar V2 · UAT operator/RBAC | Sebagian selesai | Alur P0/P1 yang tersedia lulus tes fixture desktop/mobile; sebagian terlihat di HP, tetapi UAT terautentikasi lintas peran dan alur simpan/tinjau yang tersisa belum menjadi sign-off. | V1_V3_PHYSICAL_UAT; HANDOFF |

## Baseline V3 · Executive OS

| ID (nomor asal) | Kriteria | Status | Lingkup penerimaan dan catatan | Bukti asal laporan |
| --- | --- | --- | --- | --- |
| V3-01 | V3.1 · Pemeriksa artefak dan kandidat | Selesai | Build fixture fail-closed, cek tipe/anggaran startup, validasi binding/preview, provenance SHA, secret tidak ditampilkan; status offline tidak mengotorisasi production. | 159aa97; V2_PRODUCTION_PREPARATION |
| V3-02 | V3.1 · Isolasi runtime staging | Selesai | Access/TOTP, preview tertutup, Cron kosong, binding Hyperdrive aplikasi/runner terpisah, 7 rute anonim berhenti di Access. Tidak membuktikan consent/provider nyata. | 05d5fbb; HANDOFF |
| V3-03 | V3.1 · Rollback kode staging | Selesai | Peralihan/rollback versi Worker sudah dibuktikan di staging, beserta kontrol Access. Pin versi rollback terdekat pada tiap deployment, tidak mengembalikan data. | V1_RELEASE_GATE; HANDOFF |
| V3-04 | V3.1 · Enterprise audit dan bukti runtime | Sebagian selesai | Audit domain, otorisasi, isolasi dan hasil uji staging ada. Kontrol produksi, UAT lintas peran akhir, backup/restore runtime riil dan pemantauan rilis akhir belum tuntas. | V1_RELEASE_RUNBOOK; SECURITY |
| V3-05 | V3.1 · Restore independen data | Terblokir | Butuh lingkup sumber resmi, freeze/checkpoint satu penulis, restore DB+objek terpisah serta rekonsiliasi. Lulus pemeriksa artefak atau rollback Worker tidak menggantikannya. | V1_HISTORY_CUTOVER_PREFLIGHT |
| V3-06 | V3.2 · Command Center baca-saja | Selesai | Antrean Tugas/Persetujuan dan drill-down; modul sumber cek ulang daftar pada mandat yang sama, tidak menyimpan ID detail di URL, tidak melakukan mutasi. Bukti iPhone: laporan dan membuka detail persetujuan. | 4620310; UAT fisik |
| V3-07 | V3.2 · Organizational Management lanjutan | Sebagian selesai | Ringkasan mandat langsung, tenggat 7/30 hari, status serah terima dan masa berlaku tautan dari riwayat undangan berizin. Bukan seluruh organisasi, bukti akses penerus masih aktif, atau audit lengkap. | 4620310; 05d5fbb |
| V3-08 | V3.2 · Orkestrasi aksi lintas modul | Terblokir | Belum berjalan. Butuh kontrak dan KPI lintas modul, kewenangan, persetujuan eksplisit, idempotensi dan audit. Retry draf Tugas tidak membuktikan orkestrasi lintas domain. | V2_V3_PRODUCT_ROADMAP |
| V3-09 | V3.3 · Peta tanpa WebGL dan layer | Selesai | Schematic SVG interaktif/fallback daftar, layer batas/titik, marker/detail, sumber Agenda kantor/PORA, opsi wilayah/status sesuai view. MapLibre tersedia pada jalur peta terkait; tidak memakai geocoding/tile eksternal. | GIS_AGENDA_CATALOG; pora-map.tsx |
| V3-10 | V3.3 · Filter waktu dan wilayah | Sebagian selesai | Satu tanggal WIB pada perbandingan; PORA dapat semua tanggal atau tanggal pilihan, Agenda kantor hari ini/tanggal pilihan. Filter wilayah dan lapisan ada; bukan pemilih rentang arbitrer atau laporan mingguan/bulanan GIS. | gis-panel.tsx; V3_SMART_GIS_INCREMENT |
| V3-11 | V3.3 · Agregat per wilayah | Selesai | Komparasi hitung PORA, Agenda dan titik unik pada Utara/Selatan sintetis, dari halaman yang dimuat dan memiliki titik katalog. Tombol dua sumber sesuai mandat, paginasi independen, tidak memunculkan agregat saat salah satu sumber belum berhasil. Selesai untuk kriteria fixture, bukan total workspace. | 0593501; V3_SMART_GIS_INCREMENT |
| V3-12 | V3.3 · Batas/geografi operasional | Terblokir | Belum ada poligon administratif resmi/geometri wilayah aktual. Perlu wilayah, sumber, tahun, CRS, lisensi, atribusi dan hak redistribusi. Tidak ada navigasi, pelacakan orang atau perluasan akses data. | GIS_AGENDA_CATALOG; V1_V3_MANUAL_GATES |
| V3-13 | V3.3 · Digital Secretariat | Sebagian selesai | Jejak versi/sumber template, referensi, compare lokal, disposisi dan register tersedia; retensi/arsip menyeluruh, jaminan scan dan UAT end-to-end belum tuntas. | 7019cfb; 05d5fbb |
| V3-14 | V3.3 · Bukti scan/provenance production | Terblokir | Host Rp0 privat, signature mutakhir, policy retensi, akses dan audit produksi belum terverifikasi; produksi gagal tertutup. | V1_PRODUCTION_ATTACHMENT_GATE |
| V3-15 | V3.4 · Executive AI | Terblokir | Belum tersedia. Menunggu V2.4, model/provider yang sah, evaluasi sumber, saran yang bisa diaudit/ditolak, kontrol data dan Rp0. | V2_V3_PRODUCT_ROADMAP |
| V3-16 | V3.4 · Intelligent Workflow | Terblokir | Belum ada otomatisasi yang mengambil keputusan. Butuh kontrak aksi V3.2, izin/approval, replay/idempotensi/audit dan pemisahan instruksi tak tepercaya dari tindakan. | V2_V3_PRODUCT_ROADMAP |
| V3-17 | Gate keluar V3 · UAT/recovery | Sebagian selesai | Staging dan sebagian alur lulus uji sintetis/HP; pemulihan data, UAT cakupan V3 dan dependensi P2 belum disahkan. Itu tidak mengizinkan deployment production. | V1_V3_PHYSICAL_UAT; HANDOFF |

## Ekstensi V3.1 · GIS & Electoral Intelligence

| ID | Kriteria penerimaan | Status, skor, dan bukti |
| --- | --- | --- |
| G01 | Pengelola berizin dapat membuat, memeriksa dan mengarsipkan konfigurasi Dapil tanpa menyentuh fakta. Multi-Dapil bisa dipilih dan dibatasi per mandat. Uji lintas workspace dan mandat ditolak. | Belum, 0 |
| G02 | Status sementara dan resmi dibedakan jelas. Promosi resmi memerlukan referensi resmi, tanggal berlaku, persetujuan dan audit; versi lama tetap bisa dibuka. Tidak ada aktivasi resmi otomatis. | Belum, 0 |
| G03 | Setiap batas menyimpan versi, periode berlaku, CRS, atribusi, checksum, dan dataset. Validasi geometri; titik tepi/tumpang tindih/tanpa padanan ditangani dengan aturan eksplisit dan tidak terhitung diam-diam. | Parsial, 0,5: dua amplop fixture diverifikasi checksum, versi, periode, CRS, rilis dan atribusi sebelum replay. Belum ada geometri resmi, verifikasi penerbit atau penyimpanan versi. |
| G04 | Pilih dua versi dari Dapil yang sama atau terkait; tampilkan wilayah yang ditambah/dihapus serta hasil yang tidak dapat dipetakan. Uji fixture split/merge dan perubahan batas tanpa mengedit fakta. | Parsial, 0,5: perbandingan split dan arah balik pada adapter fixture. Belum ada pemilih versi dalam aplikasi atau geometri resmi. |
| G05 | Jalankan ulang statistik historis untuk periode dan versi batas tertentu; hasil paralel memuat versi sumber/area, definisi, waktu proses dan jumlah tak terpetakan. Hasil lama dan hash fakta tetap, dan re-run tidak menambah duplikat. | Parsial, 0,5: periode WIB dan proyeksi deterministik dengan provenance sumber/versi; belum ada snapshot simpan, hash fakta, atau job. |
| G06 | Koordinat (atau alasan tidak tersedia) dan wilayah administratif dasar tersimpan independen dari versi Dapil dengan sumber, tanggal, presisi dan riwayat koreksi; transformasi batas tidak melakukan update/delete fakta. | Parsial, 0,5: ID lokasi sintetis sudah dipakai, belum ada penyimpanan dasar mandiri. |
| G07 | Gunakan peta yang ada untuk lapisan PORA, kampanye, Agenda kantor, DPT, TPS, demografi agregat dan hasil pemilu historis. Tampilkan periode, satuan, sumber dan cakupan; filter versi/area/periode dan akses per lapisan; tidak membuka agenda privat. | Parsial, 0,5: PORA/Agenda pada katalog sintetis tersedia. Layer lain dan integrasi berversi belum ada. |
| G08 | Storage/API agregat membedakan fakta sumber, hitungan kegiatan dan data elektoral. Uji bahwa penggantian batas hanya menambah proyeksi hasil; fixture memiliki versi resmi/simulasi yang jelas dan tidak memuat DPT individu. | Belum, 0 |
| G09 | Import nyata gagal tertutup jika rilis data resmi, lisensi, atribusi, tahun dan cakupan belum terdokumentasi. Koordinat privat tetap privat; untuk agregat kecil gunakan kebijakan pembatasan yang disetujui sebelum rilis. UAT memvalidasi versi dan total. | Terblokir, 0: sumber resmi, izin penggunaan dan kebijakan akses belum tervalidasi. |

## Ekstensi V3.2 · Campaign Operations

| ID | Kriteria penerimaan | Status, skor, dan bukti |
| --- | --- | --- |
| C01 | Ruang kampanye sintetis punya register kegiatan/kunjungan, periode dan status terpisah. Menautkan ke Agenda/Tugas/lokasi yang diizinkan tanpa copy data privat; kampanye tidak otomatis membuat kegiatan PORA. | Belum, 0 |
| C02 | Petugas berizin mencatat rencana, realisasi dan bukti kunjungan nonpersonal. Perubahan status/mandat, hasil edit dan retry tercatat; pengulangan submit tidak menggandakan kunjungan. | Belum, 0 |
| C03 | Peta menampilkan jumlah kegiatan per area/periode dan, jika heatmap diaktifkan, intensitas **kegiatan**, bukan elektabilitas. Cakupan/pemerataan kunjungan menampilkan penyebut yang eksplisit (wilayah dalam rencana yang sebanding), yang dikunjungi, nol kunjungan serta data tanpa lokasi. Filter periode/regresi total diuji dengan fixture V3.1. | Belum, 0 |
| C04 | Pengelola dapat merekonsiliasi rencana vs realisasi dari ringkasan ke sumber berizin; jumlah berbeda atau data belum lengkap ditandai; tidak ada aksi otomatis atau pembukaan data lintas kampanye/mandat. | Belum, 0 |

## Ekstensi V3.3 · Organizational Performance & Annual Report

| ID | Kriteria penerimaan | Status, skor, dan bukti |
| --- | --- | --- |
| A01 | Fakta kegiatan ber-ID dan versi dapat dipanggil lintas tahun. Fixture dua tahun membuktikan batas tahun WIB, tidak ada duplikat, dan perubahan Dapil tidak menghapus sejarah. | Belum, 0 |
| A02 | Evaluasi dampak mengaitkan indikator dengan baseline, target, metode, sumber/bukti dan reviewer. Keluaran kegiatan tidak disebut dampak tanpa metodologi; nilai tidak tersedia dibedakan dari nol. | Belum, 0: LPJ naratif per event adalah fondasi, belum menyediakan model evaluasi dampak. |
| A03 | Statistik bulanan, kuartalan dan tahunan cocok dengan rincian fixture; periode WIB, definisi, coverage, data terlambat, dan aturan pembetulan terlihat. | Parsial, 0,5: agregat lokal bulan/kuartal/tahun dan cakupan eksplisit; Laporan Eksekutif memakai API Agenda berizin untuk satu bulan WIB. Backend Agenda kantor kini menghasilkan 12/4/1 bucket WIB dari satu tahun PostgreSQL (fixture teruji, belum staging). Codex membawa UI Analytics bulan/kuartal/tahun pada kandidat `515cdd0`, belum promosi; agregasi lintas modul, snapshot terbit di runtime, dan kebijakan koreksi tetap terbuka. |
| A04 | Evaluasi organisasi dan divisi menggunakan indikator terdefinisi dalam mandat yang berlaku. Hasil agregat dapat ditelusuri tanpa membuka detail divisi bagi pihak tanpa hak. | Belum, 0 |
| A05 | Bandingkan periode dan wilayah berdasar definisi, cakupan dan versi geografis yang tercatat. Jika dasar berbeda, tandai tidak sebanding atau hitung ulang transparan; jangan campur statistik elektoral dengan kinerja organisasi. | Belum, 0 |
| A06 | Annual Executive Report menampilkan ringkasan, definisi, sumber dan keterbatasan. Hasil tahunan mempunyai draf, tinjauan eksplisit dan snapshot final yang tidak ditimpa oleh data terlambat; ikuti mandat pimpinan/PA. | Parsial, 0,5: laporan eksekutif berizin tersedia, bukan laporan tahunan berversi. |
| A07 | Laporan tahunan PORA dan pertanggungjawaban keuangan menjumlahkan kegiatan/LPJ yang relevan, merekonsiliasi buku kas/RAB dan bukti; batasi rincian keuangan per mandat dan hindari hitung ganda transfer. | Parsial, 0,5: LPJ/snapshot keuangan per event tersedia; konsolidasi/rekonsiliasi tahunan belum ada. |
| A08 | Ekspor **PDF dan Excel (.xlsx)** dari snapshot dan izin yang sama; totals, tahun, sumber dan redaksi konsisten; aman membuka sel yang berasal dari input pengguna. Uji file secara offline dan di HP. | Parsial, 0,5: PDF LPJ berizin tersedia; belum ada kedua format laporan tahunan. |
| A09 | Manifest laporan mendokumentasikan sumber dan versi data, boundary, KPI, cakupan, lampiran berizin, perubahan, pengesah dan audit trail unduh. Uji replay snapshot dan penolakan lampiran lintas workspace. | Belum, 0: audit domain dan versi dokumen ada, manifest tahunan belum tersedia. |
| A10 | Analitik otomatis **03.00 WIB** menghasilkan snapshot berdasarkan tanggal bisnis WIB; retry idempotent per workspace/tanggal/versi metrik; watermark, data terlambat, dan status gagal terlihat. | Parsial, 0,5: rehearsal PostgreSQL lokal memverifikasi jadwal WIB, batas cakupan, retry, dan penolakan revisi yang akan menimpa snapshot. Manifest sintetis sekarang mencocokkan ID, waktu masuk, revisi dan rentang sumber sampai tertutup; runner cloud, telemetry dan migrasi belum aktif. |
| A11 | Laporan eksekutif otomatis **06.00 WIB** hanya memakai snapshot 03.00 yang tervalidasi. Jika gagal/telat, tampilkan status tertunda atau label snapshot terakhir beserta tanggal, bukan laporan terkini palsu. Retry tidak menerbitkan duplikat. | Parsial, 0,5: rehearsal PostgreSQL lokal menunggu snapshot dengan kunci yang sama, tidak menduplikasi penerbitan dan melabeli hari laporan sebelumnya. Payload Executive Report lokal membaca snapshot yang direferensikan; preview terpisah bisa membandingkan angka dan provenance dengan sumber terbaru tanpa menerbitkan koreksi. Belum ada penerbitan atau job cloud. |
