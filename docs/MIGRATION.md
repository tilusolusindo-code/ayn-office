# Migration

Checkpoint V0.1 menerapkan migrasi IAM awal secara lokal. Simpan perubahan skema bernomor berikutnya di `database/migrations` dan uji secara lokal. Pertahankan ID, format waktu, integer uang, serta kontrak HTTP ketika memindahkan penyimpanan. Jalur PostgreSQL memerlukan pemetaan skema, adapter, latihan impor, cek foreign key, hitung record, rekonsiliasi dan rollback. Latih pemulihan sebelum cutover.

## Jalur PostgreSQL dan Supabase Storage

Baseline GitHub `11c8bca3a5d5a02fcaa6dbf87cfe3c7df6557752` diverifikasi sebelum percobaan di branch `migration/supabase-postgres-storage`. Backup lokal berisi Git bundle, ZIP sumber dan snapshot konsisten D1 simulator dengan checksum SHA-256. Simpan snapshot database di luar Git karena dapat memuat rahasia aplikasi.

### Inventaris port

| Bagian | Keterikatan saat ini | Kriteria verifikasi |
| --- | --- | --- |
| IAM, delegasi dan notifikasi | Views mandat rekursif, undangan, serah terima, kaskade pencabutan, audit, query D1 dan batch | Subjek dan scope yang sama, masa berlaku, penolakan akses lintas workspace, penerimaan idempoten serta audit yang rollback bersama perubahan |
| Agenda dan Google Calendar | Token terenkripsi, impor/sinkronisasi, outbox dan Cron | Round-trip timestamp, penjadwalan, retry tanpa penggandaan dan rollback |
| Tim, PORA dan sekretariat | Version CAS, persetujuan, relasi scope dan metadata lampiran | Riwayat, audit, isolasi per scope, dan tes dua transaksi bersaing |
| Keuangan dan LPJ | Rupiah bulat, buku terpisah, persetujuan lintas identitas, tanggal pembayaran, trigger snapshot | Jumlah record, saldo per buku, pencocokan tanggal posting, tangkapan LPJ atomik dan idempotensi berdasarkan ID |
| Lampiran privat | Tugas, bukti pengeluaran, dokumen dan LPJ menggunakan binding R2 simulator | Nama/key tetap, ukuran dan SHA-256, audit unduhan dengan pemeriksaan izin ulang, tidak ada akses publik |

Baseline memiliki 37 migrasi D1, 24 file API yang memakai tipe D1 dan 71 deklarasi view/trigger dalam riwayat migrasi, termasuk deklarasi yang kemudian diganti. Audit menemukan sintaks seperti `STRICT`, `unixepoch()`, `changes()`, `json_each()`, parameter `?N`, perbandingan `IS` dengan nilai null, dan trigger SQLite yang membuat sejumlah perubahan domain secara atomik. Port SQL dilakukan per modul dengan tes paritas. Padanan PostgreSQL untuk perbandingan null adalah `IS NOT DISTINCT FROM`. Port mutasi memakai `RETURNING`, transaksi dan trigger PostgreSQL sebagaimana dibutuhkan, dengan tipe `BIGINT` untuk rupiah dan waktu epoch. Jaga format kontrak HTTP dan konversi nilai integer sebelum mengirimkannya sebagai JSON.

### Checkpoint pertama

- `0001_iam_foundation.sql` membangun delapan tabel dasar IAM dalam schema privat `ayn_office`, views mandat dan undangan dengan `security_invoker`, serta RLS default deny. Aplikasi masih memakai D1. Trigger penerimaan, serah terima, pencabutan dan notifikasi belum dipindahkan.
- `apps/api/src/access/postgres-sessions.ts` menyediakan query terparameterisasi untuk baca scope, daftar mandat, mulai dan cabut sesi menggunakan audit atomik. Repository ini berjalan dalam tes PostgreSQL. Worker belum memakai koneksi Postgres.
- `node database/postgres/rehearse-iam.mjs <backup-sqlite>` mengimpor delapan tabel ke PostgreSQL dalam memori, membandingkan isi setiap baris dan menyelaraskan sequence audit. Latihan ini menguji data yang ada pada snapshot. Uji sintetis terpisah mencakup pohon mandat, penolakan lintas workspace, pencabutan dan kegagalan audit.
- `0002_private_storage_bucket.sql` khusus proyek Supabase AYN Office. Bucket privat membatasi file ke 5 MiB dan menolak role klien langsung. Storage Worker diuji dengan mock HTTP, sementara skrip kebijakan diuji dengan schema Storage tiruan pada PostgreSQL lokal. Aktivasi memilih `ATTACHMENT_PROVIDER=supabase`, `SUPABASE_PROJECT_REF`, dan Worker Secret `SUPABASE_STORAGE_SERVICE_ROLE_KEY`. Gunakan hanya proyek AYN Office khusus karena service role dapat melewati RLS Storage. Aplikasi memeriksa mandat dan SHA-256 sebelum unduhan. Mode produksi mempertahankan pembatasan akses byte.
- Selama migrasi, jenis penyimpanan dipilih secara eksplisit tanpa fallback jika operasi Supabase gagal. Ganti provider hanya pada database baru yang kosong atau setelah seluruh key referensi telah disalin dan dicocokkan dengan ukuran serta SHA-256. Inventarisasi referensi metadata sebelum pergantian R2.

### Verifikasi sebelum staging atau cutover

1. Untuk staging gunakan hanya proyek Supabase `ayn-office` (`nscbitmsewmixfcojaka`) pada organisasi pribadi `copukdilatrskisezwxx` dan akun Cloudflare pribadi `13e2dfb297f8a9691e35439e594d731d`. Verifikasi ref serta paket Free sebelum operasi cloud. Proyek Rekhastha terpisah.
2. Tuntaskan port mutasi IAM dan audit, lalu agenda, tim, PORA, keuangan, dokumen dan LPJ. Uji persaingan transaksi dengan dua koneksi PostgreSQL independen, termasuk rollback sebelum audit. Buat role server khusus dan batasi koneksi gateway publik.
3. Uji Supavisor mode transaksi dari Worker dengan koneksi TLS dan prepared statement sisi driver nonaktif. Ukur p95 dan jumlah koneksi dengan data sintetis, baca `EXPLAIN ANALYZE` untuk query dan pagination. Evaluasi Hyperdrive jika kuota gratisnya terverifikasi dan pengukuran mendukung.
4. Bandingkan data, saldo, lampiran dan audit versus D1/R2, lalu uji rollback. Staging sintetis memerlukan Access privat, identitas penguji, Worker terpisah dan pemeriksaan paket/kuota. Pertahankan D1/R2 selama kedua jalur belum setara. Setelah latihan migrasi, lanjutkan V0.6 CMS dan snapshot publik, gift card dan perdagangan demo.

### Checkpoint kedua · Mutasi IAM dan notifikasi akses

`0003_iam_lifecycle.sql` menambahkan mutasi atomik dengan trigger PostgreSQL untuk penyiapan identitas, klaim undangan, transfer anak mandat, audit dan notifikasi. Repository pilot menerima serta mencabut undangan, menerbitkan undangan workspace, serta memperpanjang, mengalihkan dan mencabut mandat. Repository notifikasi IAM menyediakan daftar berpaginasi dan penanda baca dengan pengecekan sesi, pemilik, dan scope. Undangan event/divisi dan penutupan event kemudian ditambahkan pada checkpoint ketiga. Notifikasi tugas dan persetujuan belum terhubung.

Mutasi IAM pilot memperoleh kunci baris workspace, lalu mengevaluasi ulang hak pada statement berikutnya. Driver harus menahan satu koneksi selama transaksi `READ COMMITTED`. Uji lokal mencakup permintaan ganda, rollback jika penulisan audit gagal, transfer anak mandat, pencabutan akses efektif dan penolakan lintas scope. Uji dengan dua koneksi PostgreSQL independen, port penutupan event dan pemeriksaan hak runtime tetap syarat cutover. PostgreSQL pilot belum dipilih oleh Worker.

Latihan impor kini membandingkan sembilan tabel IAM. Trigger lifecycle dipasang setelah histori audit termuat. Impor notifikasi historis menggunakan ID dan isi yang sudah ada agar audit lama tidak menerbitkan notifikasi ganda.

### Checkpoint ketiga · Proyek Free dan pilot scope PORA

- Proyek Supabase khusus `ayn-office` dibuat dengan taksiran biaya bulanan 0 pada region Singapore `ap-southeast-1`. PostgreSQL 17.12 menerima migrasi `ayn_0001_iam_foundation`, `ayn_0002_private_storage_bucket`, `ayn_0003_iam_lifecycle`, dan `ayn_0004_pora_events`.
- Bucket `ayn-office-private` terverifikasi privat dengan batas 5 MiB dan policy restriktif bagi klien. Role `anon` dan `authenticated` tidak memiliki akses penggunaan schema privat. Seluruh 15 tabel `ayn_office` yang sudah dipasang memiliki RLS. Akses byte end-to-end dari Worker belum diuji.
- Pilot PORA menggunakan kunci workspace yang sama untuk undangan dan perubahan event. Undangan mengikuti event/divisi yang sah dan menolak event/program final. Penutupan event mencabut undangan tertunda dan mandat event, serta menyimpan pelaku penutupan pada audit. SQL smoke dijalankan di proyek baru dengan fixture sintetis dalam subtransaksi rollback, lalu workspace, event dan audit diperiksa kembali kosong.
- Worker masih melayani D1/R2. Pembuatan/baca program/event dari Worker, alur finansial lain, role server, pooling dan uji dua koneksi PostgreSQL independen tetap syarat cutover. Cloudflare Access pada akun pribadi belum aktif. Belum ada Worker staging dan tidak ada migrasi data produksi.
