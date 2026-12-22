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

### Checkpoint keempat · Transport Supavisor dan paritas PORA

- Driver Postgres.js memakai mode transaksi Supavisor (port `6543`), TLS dengan verifikasi host, prepared statement sisi driver nonaktif dan satu koneksi per probe. Nama role harus berawalan `ayn_` dan username harus merujuk pada project ref konfigurasi. Semua argumen data dikirim sebagai parameter. Mutasi PORA menggunakan kunci workspace yang sama dengan delegasi, mengecek mandat di setiap operasi, dan menyimpan audit melalui trigger yang sudah ada.
- Paritas lokal membandingkan D1 dan PostgreSQL untuk mutasi program/event, retry dengan ID yang sama, scope event, pagination, penolakan lintas workspace, penutupan, dan audit. Pilot kepanitiaan memakai lingkup yang sama untuk daftar dan mutasi divisi, anggota aktif, serta riwayat mandat setelah penutupan. Uji menolak pembacaan setelah mandat dicabut dan penulisan antar-workspace. Daftar program masih bergantung pada port LPJ untuk penghitungan laporan final. Repository pilot belum dipilih dari route runtime.
- Probe dibundel dan dijalankan pada Workerd lokal terpisah dari aplikasi. Jalankan `node --env-file=/jalur/privat/.env.ayn-probe tests/postgres/run-worker-probe.mjs` dari root dengan koneksi TCP ke Supavisor. Gunakan host transaksi dari menu **Connect** proyek AYN Office, set `SUPABASE_PROJECT_REF` dan `AYN_POSTGRES_URL` untuk role probe temporer dengan izin login saja. Simpan kredensial di luar repo dan cabut login role probe setelah pengujian. Probe menguji parameter, TLS, koneksi transaksi tetap, jalur rollback dan absennya izin schema privat.
- Berikan `SUPABASE_STORAGE_SERVICE_ROLE_KEY` melalui env file privat pengujian atau Worker Secret ketika menjalankan versi probe terisolasi di Cloudflare. Probe mencoba unggah, baca dan cleanup objek sintetis pada bucket privat. Tanpa binding itu hasil Storage adalah `not-configured`. Kedua pengujian live harus lulus sebelum menyimpulkan konektivitas staging.
- Sandbox menolak koneksi TCP port `6543` terhadap kandidat endpoint Singapore. Workerd mulai dan mengembalikan HTTP 502 pada probe diagnostik. Pemeriksaan terpisah dari konektor Supabase mengonfirmasi 15 tabel dengan RLS, schema privat untuk role klien, bucket privat, serta nol workspace, baris audit dan objek. Bukti tersebut mencakup konfigurasi database, sedangkan verifikasi transport dan operasi byte masih tertunda.

### Checkpoint kelima · Agenda dan state OAuth Google

- `0005_agenda.sql` mempertahankan epoch milidetik untuk jadwal dan epoch detik untuk audit. Mutasi memakai versi serta `RETURNING`, dan penulisan audit mengikuti transaksi agenda. Query menghitung benturan hanya pada jadwal yang berhak dilihat pengguna. Pagination menggunakan pasangan waktu mulai dan ID.
- `0006_google_oauth.sql` memindahkan state PKCE, metadata kalender, nilai grant yang sudah disegel, penanda generasi, klaim pencabutan dan audit. Bentuk grant tersegel dan kontrak hasil repository sama seperti pada D1. Sinkronisasi outbox, impor, rekonsiliasi, dan Cron akan dipindah sebelum route terkait beralih.
- Dua migrasi diterapkan pada proyek AYN Office. `database/postgres/smoke-agenda.sql` menjalankan audit agenda dan siklus koneksi dengan fixture sintetis yang di-rollback. Pengujian paritas lokal mencakup privasi jadwal, briefing, cursor, perubahan status, rollback saat audit gagal, klaim state sekali pakai, dan retry pencabutan. Akses schema untuk role klien tetap tertutup.

### Checkpoint keenam · Antrean keluar Google Calendar

- `0007_agenda_google_outbox.sql` menambahkan antrean keluar, metadata tautan impor dan trigger yang melewati sinkronisasi untuk perubahan lokal saja. Pilot memakai `FOR UPDATE SKIP LOCKED` saat memilih pekerjaan. Pencatatan hasil memeriksa token lease, dan pelaksanaan memeriksa mandat aktif, generasi koneksi, kalender, dan cooldown. OAuth serta agenda tetap memakai format waktu yang sudah diuji.
- Paritas mencakup penolakan agenda pribadi dan akses luar workspace, kepemilikan lease, retry, hasil Meet, edit lokal, dan pembatalan. SQL smoke pada Supabase menguji klaim dan trigger lalu me-rollback fixture. Verifikasi dua koneksi independen dan pengujian akses Worker ke PostgreSQL/Storage tetap syarat cutover. Port impor belum menjalankan pull, review, atau keputusan pengguna.

### Checkpoint ketujuh · Impor dan rekonsiliasi Google

- `0008_google_reconciliation.sql` menambahkan pull cursor, kandidat, view sumber, antrean review, serta audit keputusan. Impor membuat tautan dan agenda dalam satu transaksi dengan foreign key yang diperiksa saat commit. Trigger menghapus kandidat dan menulis audit melalui trigger agenda yang sudah tersedia.
- Repository pilot menggunakan transaksi untuk stage, impor, serta keputusan. Penguncian baris pull menyelaraskan konsumsi kandidat dan perubahan cursor, dan kunci agenda/outbox mencegah keputusan memakai versi lama atau menimpa pekerjaan yang sedang dikirim.
- Suite native menggunakan database sintetis baru pada socket PostgreSQL lokal, dua sesi dengan PID berbeda, dan menghapus hanya database uji yang dibuatnya. Jalankan `AYN_TEST_PG_SOCKET=/jalur/socket AYN_TEST_PG_PORT=5432 AYN_TEST_PG_USER=nama_role pnpm exec vitest run --config vitest.postgres.config.ts --maxWorkers=1` pada server lokal terisolasi. Role harness memerlukan izin membuat database.
- SQL smoke Supabase lulus di proyek AYN Office. Port ini belum memilih PostgreSQL untuk route atau Cron dan belum mengganti transport ke Google.

### Checkpoint kedelapan · Kontrak lampiran dan probe Worker

- Unduhan pada endpoint Storage terautentikasi mengembalikan HTTP 400 dengan kode `NoSuchKey` dan status logis 404 untuk objek hilang. Adapter menormalkan respons tersebut menjadi `null` agar sesuai dengan R2. Kode `NoSuchBucket` dan kegagalan otorisasi tetap gagal pada respons HTTP 400/403.
- Runner `tests/postgres/run-worker-probe.mjs` memerlukan `SUPABASE_PROJECT_REF` dan menerima masing-masing `AYN_POSTGRES_URL` atau `SUPABASE_STORAGE_SERVICE_ROLE_KEY`. Jika keduanya tersedia, kedua probe tetap berjalan walaupun salah satu gagal. Hasil `not-configured` menandakan probe terkait belum dijalankan.
- Project API AYN Office menolak baca metadata bucket privat via publishable key. TCP langsung ke host database tidak terjangkau dari sandbox dan pooler menolak TCP. Gunakan Worker diagnostik terisolasi dengan secret proyek AYN Office pada lingkungan yang bisa menjangkau Supavisor sebelum cutover.

### Checkpoint kesembilan · Transport Hyperdrive dan staging tertutup

- Jalur langsung Supavisor tetap tersedia pada probe lokal. Jalur tambahan menerima binding Hyperdrive untuk Supabase Direct connection. Pada jalur ini schema tetap privat dan repository mempertahankan transaksi, savepoint, serta penguncian baris. Supabase Data API memerlukan kontrak RPC terpisah untuk operasi tersebut. Workerd memverifikasi parameter, peran `ayn_runtime_probe`, TLS origin, ketiadaan akses schema privat, sesi PostgreSQL yang tetap, serta rollback savepoint dengan membaca kembali nilai pada sesi yang sama.
- `apps/runtime-probe` membangun Worker tanpa rute publik. Uji lokal memakai Miniflare, PostgreSQL 17 loopback dengan TLS verify-full memakai CA uji serta Storage HTTP sintetis. Jalankan `SUPABASE_PROJECT_REF=nscbitmsewmixfcojaka AYN_LOCAL_HYPERDRIVE_URL=<DSN-loopback-pakai-TLS> node tests/postgres/run-worker-probe.mjs --mock-storage` pada PostgreSQL uji dengan role `ayn_runtime_probe` dan schema `ayn_office` tanpa hak akses bagi role itu. Runner membuat assertion Access sintetis dan menguji penolakan permintaan anonim atau lintas origin sebelum menjalankan probe.
- Storage kini menerima secret Supabase yang dapat dirotasi melalui `SUPABASE_STORAGE_SECRET_KEY`, dikirim hanya sebagai `apikey`; jalur legacy tetap tersedia untuk fallback. Konektor Supabase saat ini hanya menyediakan publishable key. Konfigurasi secret dan aktivasi Access memerlukan langkah dashboard pada [Deployment](DEPLOYMENT.md).
- Crash V8 pada proses Vitest yang menjalankan PGlite secara paralel pernah menghasilkan `SIGTRAP` dan `jit_page_->allocations_.erase(addr)`. Prosedur regresi adalah `pnpm test --maxWorkers=1 --testTimeout=45000` sampai runtime pengujian diketahui stabil. Tetap jalankan typecheck, lint dan build secara terpisah dari diagnosis crash.
