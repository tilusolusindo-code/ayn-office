# Backup dan pemulihan staging AYN Office · Rp0

**Target:** Supabase `ayn-office` (`nscbitmsewmixfcojaka`), kandidat aplikasi `b435310`. Jangan pernah menjalankan restore ke database sumber.

## Temuan cloud · 20 Desember 2026 WIB

Paket Free tidak menyediakan Project Backups, sesuai dashboard yang diperiksa pemilik. Inspeksi baca-saja menemukan 66 tabel dalam `ayn_office`, satu objek pada bucket privat `ayn-office-private`, dan migrasi kandidat belum diterapkan. Isi objek maupun baris data operasional tidak dibuka.

| WIB | Error PostgreSQL | Penjelasan |
| --- | --- | --- |
| 15:50:41 | `column reference "oid" is ambiguous` | Query inspeksi katalog sebelum latihan; bukan kegagalan transaksi aplikasi. |
| 15:53:14 | `permission denied to set role "ayn_app_staging"` | Muncul segera setelah transaksi latihan `ayn-rollback-b435310` dimulai. Login konektor tidak boleh mengambil role runtime; ini bukan hasil tes login asli Worker. |

Latihan berikutnya dimulai pukul 15:53:59 WIB dan memverifikasi DDL serta grant statis sebelum rollback. Fingerprint katalog kembali ke baseline; lihat [bukti cloud](STAGING_B435310_CLOUD_REHEARSAL.md).

## Hasil latihan terisolasi

**Lulus untuk fixture sintetis saja.** `pg_dump` WASM melalui PGlite mengekspor skema baseline sampai 0037 dan fixture; hasil dibaca kembali dari berkas dan dieksekusi pada database lokal independen. Cocok: 68 tabel (66 aplikasi dan dua tabel Storage tiruan), 115 kebijakan, skema, kepemilikan, grant dan RLS yang diperiksa. Dua role klien tidak dapat membaca objek privat. Hak role runtime fixture sesuai, tetapi bukan autentikasi Hyperdrive. Satu objek fixture dipulihkan ke direktori terpisah dan cocok SHA-256 (`c279d93740ad5f853b0287e2433b1f34df21758b7b45f0031d07f37682e252d8`). Ini bukan restore cloud maupun uji ulang Storage fisik yang sudah lulus.

Untuk reproduksi, siapkan direktori sementara, pasang `@electric-sql/pglite@0.6.3` dan `@electric-sql/pglite-tools@0.5.3` di situ tanpa mengubah dependensi aplikasi, lalu salin [skrip fixture](../tools/release/rehearse-staging-backup-local.mjs) ke direktori itu. Jalankan `node rehearse-staging-backup-local.mjs /path/ke/repository`. Skrip hanya menerima path repo; tidak menggunakan koneksi cloud.

## Jalur Rp0 untuk backup sumber (masih menunggu akses)

1. Pastikan referensi Supabase, Worker staging, versi rollback, dan jaringan/database tujuan yang terisolasi. Gunakan jendela tanpa penulisan ke database dan Storage agar kedua salinan mengacu keadaan yang sama. Jangan menonaktifkan Access/TOTP. Jangan melakukan dump melalui transaction pooler.
2. Dari [Supabase AYN Office → Connect](https://supabase.com/dashboard/project/nscbitmsewmixfcojaka), gunakan sesi terminal privat dengan `pg_dump` PostgreSQL 17 dan koneksi langsung atau Session Pooler sesuai dukungan koneksi. Verifikasi TLS, referensi proyek, serta hak baca semua baris cakupan ekspor; jangan beralih ke ekspor parsial akibat RLS. Gunakan kata sandi melalui prompt atau penyimpan kredensial privat atau kredensial singkat yang sah; jangan kirim melalui chat, simpan dalam GitHub, atau masukkan sebagai argumen perintah. Gunakan format custom untuk schema `ayn_office`; simpan ledger, dependensi terkelola, role/keanggotaan minimum dan ACL/RLS secara terpisah tanpa kata sandi maupun secret. Simpan backup di lokasi privat terenkripsi. Jangan melakukan dump terhadap proyek lain.
3. Unduh bytes tiap objek dari [bucket privat](https://supabase.com/dashboard/project/nscbitmsewmixfcojaka/storage/buckets/ayn-office-private) melalui sesi pemilik/API yang sah. Simpan inventaris sebelum/sesudah, ukuran, tipe dan SHA-256 di manifest privat. Dump PostgreSQL saja tidak mencadangkan konten Storage. Jangan gunakan URL publik dan jangan memulihkan objek dengan INSERT langsung ke tabel internal Storage.
4. Restore ke PostgreSQL dan Storage yang benar-benar terisolasi, tanpa kredensial staging aktif. Siapkan role, keanggotaan, dan prasyarat terkelola, lalu pakai `pg_restore --exit-on-error --single-transaction`. Bandingkan jumlah dan hash isi per tabel dengan snapshot, integritas relasi, sequence, index/trigger, owner/grant termasuk tingkat kolom, serta RLS/FORCE dan kebijakan. Uji role yang diizinkan serta penolakan untuk role/identitas lain. Unggah kembali bytes ke penyimpanan privat yang terisolasi via API resmi; unduh ulang dan cocokkan SHA-256 dan penolakan akses anonim. Jangan menulis nilai data, nama objek privat atau kredensial ke laporan.
5. Hanya setelah backup sumber dapat dipulihkan: terapkan 0038–0047 ke staging saja, verifikasi receipt dengan koneksi asli sebagai `ayn_app_staging`, periksa artefak, lalu promosikan Worker privat. Pertahankan build lama bila gerbang belum terpenuhi. Jika smoke test kandidat gagal, rollback trafik Worker ke versi terverifikasi; jangan restore di sumber. Google live, Cron, layanan berbayar dan production tetap nonaktif.

Referensi: [Supabase backup/restore CLI](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore), [Supabase Database Backups](https://supabase.com/docs/guides/platform/backups), [PostgreSQL 17 pg_dump](https://www.postgresql.org/docs/17/app-pgdump.html).

## Preflight terminal dan jalur pemulihan native

Preflight baca-saja melalui koneksi **Akun aditya** mengonfirmasi proyek `ayn-office` aktif di Singapura, PostgreSQL 17.12, 66 tabel aplikasi, dan satu objek pada bucket privat. Role SQL konektor mempunyai SELECT pada seluruh 66 tabel serta BYPASSRLS. Izin SQL itu berlaku di konektor. Terminal belum memiliki profil autentikasi PostgreSQL atau otorisasi pengunduhan objek privat. Upaya TLS tanpa kata sandi mendapat `Network is unreachable` pada host database langsung dan `Connection refused` pada kandidat Session Pooler Singapura. Endpoint status Storage lewat HTTPS merespons 200. Tidak ada percobaan login atau pembacaan nama dan isi objek.

**Handoff operator.** Jalankan runbook di terminal yang dapat mencapai host **Session Pooler** persis dari dialog Connect AYN Office pada port 5432 dengan `sslmode=verify-full` dan CA yang sesuai. Pakai login backup/owner sah yang sudah tersedia dan sesi pemilik/API Storage privat, melalui prompt atau secret binding privat. Gunakan penyimpanan terenkripsi yang dikuasai pemilik. Koordinasikan jendela tanpa penulisan sebelum membaca sumber. Jika salah satu jalur belum tersedia, simpan status gerbang **belum lulus** dan jangan promosikan kandidat. Kata sandi, token, URL bertanda tangan, nama objek dan dump tetap di saluran privat; catatan GitHub hanya berisi bukti agregat.

Skrip [smoke format custom PostgreSQL 17](../tools/release/rehearse-staging-pg17-custom.sh) **lulus** pada dua kontainer PostgreSQL 17.12 tanpa jaringan atau port dan dengan penyimpanan sementara. `pg_dump` menulis stream custom terenkripsi dan `pg_restore --single-transaction --exit-on-error` memulihkannya pada kontainer kedua. Digest isi, sequence, owner/ACL dan RLS cocok; role uji yang berizin melihat 2 baris dan role luar melihat 0. Fixture, arsip dan proses restore memakai data sintetis. Image `postgres:17.12-bookworm` yang diuji memiliki digest `sha256:b05ed042e6779f57c6a9b67eb475035c254a7ac8b6dfb1280491aa5bd83da3b8`. Reproduksi: `bash tools/release/rehearse-staging-pg17-custom.sh`. Backup aktual DB/Storage dan restore independennya masih terbuka.
