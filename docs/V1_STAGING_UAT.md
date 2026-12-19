# Data dan uji penerimaan privat V1

Target: Worker staging PostgreSQL privat yang sudah tersedia, di belakang Cloudflare Access dan MFA. Gunakan hanya workspace `AYN Office UAT Synthetic`. Jangan menghubungkan data, kredensial, akun kalender kerja, objek, publikasi, atau transaksi production.

## Menyiapkan skenario

[Fixture PostgreSQL](../database/postgres/seed-v1-uat.sql) bersifat opsional, bukan migrasi. Fixture menolak eksekusi tanpa opt-in di transaksi yang sama, nama dan ID workspace yang persis, serta satu mandat pimpinan aktif. UUID fixture tetap; menjalankan ulang tidak menimpa perubahan UAT, menggeser tanggal, atau mendebit kredit lagi. Agenda pertama mulai sekitar 10 menit setelah seed pertama, dan kegiatan berikutnya besok pukul 09.00 WIB. Pada hari berikutnya, pilih tanggal fixture di kalendar atau buat agenda sintetis baru dari aplikasi.

Jangan jalankan jika target belum diverifikasi sebagai **proyek staging AYN Office**, migrasi 0031–0036 belum lengkap, atau provider/Cron sudah terhubung pada workspace uji. Validasi hostname, proyek dan basis data dari konfigurasi staging yang dipercaya sebelum membuka koneksi operator. Tidak perlu mengubah RLS, grant, atau binding. Script tidak membuat akun login, sesi, mandat, undangan, pengaturan/izin Push, koneksi Google, atau metadata lampiran tanpa byte. Prosedur awal harus rollback:

```sql
-- psql pada koneksi staging AYN Office yang sudah diverifikasi.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL ayn.uat_seed = 'ayn-v09-uat:synthetic';
\i database/postgres/seed-v1-uat.sql
ROLLBACK;
```

Gunakan `COMMIT` sebagai pengganti `ROLLBACK` hanya setelah latihan berhasil dan target diperiksa ulang. Jangan masukkan script ke daftar migrasi otomatis. Jika nama workspace atau mandat tidak memenuhi guard, berhenti dan periksa konfigurasi staging; jangan longgarkan guard. Jangan menjalankan cleanup massal sebagai bagian UAT.

- **Pimpinan saja:** agenda biasa dan privat, lokasi GIS sintetis Utara/Selatan, program dan event PORA (termasuk event selesai dan divisi contoh), pemasukan/pengeluaran/RAB contoh, satu penggantian biaya menunggu, surat masuk, dokumen, template dan saldo/pesanan unit kredit sintetis. Catatan kas organisasi dimulai menunggu keputusan, sehingga tidak dianggap realisasi.
- **Skenario dua identitas:** pada lingkungan latihan yang sudah memiliki PA sintetis dengan subjek `ayn-v1-uat-pa` dan mandat langsung di bawah pimpinan, seed juga membuat tugas delegasi dan permintaan persetujuan dengan notifikasi dalam aplikasi, draf LPJ, serta draf CMS. Pada staging yang hanya membuka Access bagi pemilik, bagian ini sengaja dilewati. Jangan memperluas Access atau memberi pemilik wewenang menyetujui pengajuan sendiri untuk mengisi kekosongan ini.
- **Tidak di-seed:** masa berlaku undangan, riwayat perubahan mandat, byte Storage, pelanggan Push, slot token OAuth, instalasi PWA, dan konfigurasi provider. Ujikan lewat jalur aplikasi, dengan akun dan izin penguji yang sudah disetujui. Audit modul yang relevan tercatat oleh trigger biasa, bukan ditulis langsung oleh fixture.

Untuk review visual oleh pemilik, [fixture PA visual](../database/postgres/seed-v1-visual-pa.sql) bisa dijalankan sebelum fixture UAT di transaksi opt-in yang sama. Fixture hanya memberi keanggotaan maksimum 48 jam pada alamat `.invalid` di workspace sintetis yang persis. Tidak ada pendaftaran Access, undangan, sesi, atau perubahan kebijakan. Pimpinan bisa meninjau tugas dan persetujuan contoh. Verifikasi 19 Desember 2026 menemukan masing-masing satu entri dan nol sesi PA setelah latihan rollback dan penerapan pada staging privat.

Pengujian fixture terarah, menggunakan skema lokal sampai 0036: `node --test tests/postgres/seed-v1-uat.test.mjs`. Keberhasilan lokal tidak membuktikan UAT cloud.

## Daftar cek bukti UAT

Catat commit, versi Worker, profil/peran penguji, OS/browser, dan hasil untuk tiap skenario. Jangan menyimpan token, isi dokumen, endpoint Push, atau detail identitas di log.

| Skenario | Bukti yang dicatat |
| --- | --- |
| Access, MFA, sesi dan mandat | Pengunjung tanpa sesi berhenti di Access; pemilik menuntaskan MFA dan membuka workspace uji; peran yang sah melihat modulnya, sementara peran yang tidak berwenang tidak memperoleh data. |
| Beranda dan agenda | Agenda hari ini, lokasi, kalender, konflik waktu, perubahan dan pembatalan berdasarkan API; agenda privat tidak tampil di sesi yang tidak berwenang. |
| PORA dan GIS | Ubah filter Utara/Selatan serta status, klik lokasi sintetis yang sudah diketahui, uji event/divisi serta batas akses dan tampilan event selesai. |
| Tugas, persetujuan dan tim | Delegasikan tugas, tindak lanjuti dan periksa notifikasi; PA mengirim persetujuan dan pimpinan berbeda identitas memutuskan; uji undangan sintetis terotorisasi, mandat sementara dan pencabutan. |
| Keuangan, RAB, penggantian biaya | Pastikan klasifikasi per buku dan event, pemeriksaan biaya disetujui/dibayar, rekonsiliasi dan ekspor; uang tidak diproses. Pengajuan sendiri tidak boleh disetujui. |
| Sekretariat, LPJ dan Storage | Disposisi surat, histori versi dokumen, finalisasi dan unduh PDF; unggah lalu unduh berkas teks sintetis pada panel yang berwenang; status final dan sesi tanpa cakupan ditolak. Jangan mengganti uji byte dengan metadata fixture. |
| CMS dan perdagangan | PA → tinjauan pimpinan → ekspor snapshot privat; tidak ada publikasi live. Uji saldo kredit sintetis dan satu pengulangan order tanpa debit ganda. |
| Google Calendar | Pemilik kalender uji memberi consent sendiri; uji koneksi, sinkronisasi, dan pemutusan pada kalender sintetis. Tidak menghubungkan kalender kerja. |
| PWA dan Web Push | Android dan iPhone fisik: instalasi, opt-in perangkat, kirim dan terima di layar terkunci, ketuk tujuan, dua perangkat, deduplikasi dan pencabutan. Jangan ganti bukti perangkat nyata dengan emulator. |
| Rollback dan rilis | Konfirmasi versi rollback Worker, kompatibilitas skema, dan pertahankan D1/R2 lama; jangan mengubah production atau menandai siap production sebelum seluruh gerbang dibuktikan. |

Ketersediaan identitas penguji berbeda, perangkat fisik, consent OAuth, aktivasi provider, uji Storage melalui browser terautentikasi, dan verifikasi rollback dijaga sebagai gerbang terpisah dari seed.

### Catatan: preview integrasi baru belum berada di staging

Catatan deployment di atas adalah bukti checkpoint visual terdahulu.
Preview integrasi `feat/v1-ui-finalization` diuji dengan data
sintetis di komputer kerja, bukan deployment staging. Setelah persetujuan
tampilan, periksa ulang target aman sesuai [runbook](V1_RELEASE_RUNBOOK.md).
Tidak ada pengulangan UAT Storage/perangkat untuk versi staging lama.
