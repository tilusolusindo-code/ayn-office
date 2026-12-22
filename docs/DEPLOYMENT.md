# Deployment

Konfigurasi Cloudflare bertipe berada di `apps/office/cloudflare.config.ts`. Build Vite menghasilkan aset dan Worker dalam satu paket. Namespace `/api` menuju Worker, sedangkan aset office disajikan dari Static Assets. Jalankan `pnpm dev` dari root untuk simulasi lokal.

| Binding | Kebijakan |
| --- | --- |
| `APP_MODE` | Wajib bernilai `development` atau `production`. Konfigurasi lokal menetapkan `development`. |
| `APP_NAME` | Nama tampilan. Default AYN Office. |
| `ENABLE_DEMO` | Default `false`. Mode produksi menolak `true`. |

`workersDev` dan `previewUrls` dinonaktifkan pada checkpoint fondasi. Untuk staging privat, periksa akun, paket dan kuota Workers, D1 dan Access serta pastikan hak provisioning. Gunakan resource khusus AYN Office dan hostname sementara `workers.dev` dengan Access sebelum menyimpan data. Periksa perlindungan untuk tiap hostname. Tambah R2 dan Cron saat alur yang membutuhkan siap dan batas biaya sudah diverifikasi. Jangan menggunakan domain situs resmi saat tahap demo.

Rujukan [konfigurasi cf](https://developers.cloudflare.com/cf/projects/cloudflare-config/) dan [Workers Static Assets](https://developers.cloudflare.com/workers/static-assets/routing/worker-script/).

## D1 dan Access pada V0.1

`pnpm db:migrate:local` menggunakan ID simulator dari `configs/database.ts`. Binding `DB` pada konfigurasi saat ini menunjuk ID lokal tersebut. Untuk staging, gunakan ID database tersendiri dan buat konfigurasi target staging secara eksplisit. Pertahankan `workersDev` serta URL preview nonaktif sampai kebijakan Access siap diterapkan pada hostname target.

Tambahkan binding `ACCESS_TEAM_DOMAIN` berupa hostname tim `*.cloudflareaccess.com`, tanpa skema atau path, serta `ACCESS_AUDIENCE` dari aplikasi Access. Untuk percobaan lokal dengan Access yang valid, keduanya bisa diberikan melalui `apps/office/.dev.vars` yang diabaikan Git. Worker mengambil kunci publik Access dari issuer yang telah dikonfigurasi. Aktifkan MFA, periksa kuota dan gunakan issuer dan database staging yang konsisten sebelum menyimpan identitas.

`pnpm db:invite:local nama@example.invalid` menerbitkan undangan sintetis pimpinan pada D1 lokal serta menulis audit penerbitan. Jalankan setelah migrasi. Tautan rahasia yang ditampilkan berupa fragmen yang ditambahkan ke origin aplikasi. Perintah ini hanya memakai D1 lokal dan alamat sintetis. Penukaran masih memerlukan assertion Access valid dari email penerima. Integrasi otomatis menandatangani assertion sintetis dengan keyset pengujian terpisah.

Rujukan [validasi token Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/) dan [migrasi D1](https://developers.cloudflare.com/d1/reference/migrations/).

## Google Calendar OAuth

Gunakan proyek Google khusus AYN Office dengan Calendar API dan OAuth Client jenis **Web application**. Daftarkan URI pengalihan yang sama dengan `GOOGLE_REDIRECT_URI`, berupa origin kantor lengkap diikuti `/`. Worker menerima HTTPS atau HTTP loopback dalam mode pengembangan.

| Binding | Kegunaan |
| --- | --- |
| `GOOGLE_CLIENT_ID` | Identitas OAuth client dari proyek AYN Office. |
| `GOOGLE_CLIENT_SECRET` | Worker Secret untuk pertukaran token. |
| `GOOGLE_REDIRECT_URI` | URI root yang terdaftar di Google dan sesuai origin permintaan. |
| `GOOGLE_TOKEN_KEY` | Worker Secret berisi 32 byte acak dalam base64url tanpa padding. |

Untuk lokal gunakan `apps/office/.dev.vars` yang diabaikan Git. Untuk staging, terapkan migrasi `0004_google_calendar_connection.sql` dan gunakan penyimpanan rahasia pada Worker. Pertahankan kunci enkripsi selama koneksi masih aktif. Sebelum mengganti kunci tanpa migrasi ciphertext, cabut grant dan hubungkan ulang. Batasi pencatatan lintasan OAuth agar query code dan state, body token, dan header otorisasi tidak disimpan pada log yang dapat diakses operator umum.

Scope yang digunakan adalah `openid`, email terverifikasi Google, daftar kalender baca-saja serta event pada kalender milik akun. Pastikan akun uji memenuhi aturan consent dan domain Google Workspace. Jalankan uji staging dengan akun sintetis sebelum memberi akses operasional. Pengujian checkpoint ini memakai provider sintetis dan tidak mengaktifkan atau menerbitkan resource Google.

Rujukan [Scope Google Calendar](https://developers.google.com/workspace/calendar/api/auth), [OAuth aplikasi web Google](https://developers.google.com/identity/protocols/oauth2/web-server), dan [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect).

Migrasi `0005_agenda_google_sync.sql` perlu diterapkan sebelum mengaktifkan Worker dengan Cron `*/10 * * * *`. Setiap invokasi menjadwalkan maksimal empat item. Worker tidak menghubungi Google tanpa konfigurasi yang valid, agenda yang sudah diberi persetujuan, grant aktif dan mandat workspace yang masih berlaku. Uji akun Google nyata pada staging sebelum mengandalkan Cron atau Google Meet secara operasional.

Terapkan migrasi `0006` dan `0007` sebelum memakai import bertahap dan penghematan kuota. Tidak ada jadwal latar belakang untuk penarikan Google. Jeda yang diminta Google disimpan per grant dan menghambat pull serta pengiriman. Aplikasi memilih jeda antara satu menit dan satu hari sesuai `Retry-After` bila tersedia. [Panduan incremental sync Google](https://developers.google.com/workspace/calendar/api/guides/sync)


### Penyimpanan lampiran tugas

Binding `TASK_ATTACHMENTS` menunjuk nama simulator lokal `ayn-office-task-attachments-local` dengan `dev.remote=false`. Nama ini bukan bucket nyata. Dilarang menjalankan provisioning atau deployment dengan konfigurasi lokal. Worker membatasi upload/download byte ke mode development; produksi harus mendapat persetujuan terpisah, bucket nonpublik khusus AYN Office, evaluasi kuota dan biaya, kebijakan retensi, scanner malware, pembatasan laju dan rekonsiliasi R2-D1. Tidak berbagi infrastruktur dengan Rekhastha atau website publik.

### Aktivasi Cloudflare Access untuk staging migrasi

Di akun pribadi Cloudflare, buka **Zero Trust**, klik **Enable Access**, pilih paket **Free**, dan atur team domain. Pada Worker staging, buka **Workers & Pages → Settings → Domains & Routes**, lalu pilih **Enable Cloudflare Access** pada rute `workers.dev`. Di **Manage Cloudflare Access**, batasi kebijakan **Allow** ke email penguji yang disetujui dan gunakan MFA. Salin hostname tim dan **Application Audience (AUD)** ke `ACCESS_TEAM_DOMAIN` dan `ACCESS_AUDIENCE` pada konfigurasi staging. Verifikasi permintaan tanpa sesi ditolak dan penguji yang diizinkan dapat masuk memakai akun sintetis. Gunakan hostname staging tersendiri, nonaktifkan URL preview yang tidak tercakup Access, dan simpan kredensial Supabase di Worker Secrets. [Panduan Cloudflare untuk Access pada Workers](https://developers.cloudflare.com/changelog/post/2025-10-03-one-click-access-for-workers/).

### Worker diagnostik privat untuk PostgreSQL dan Storage

Gunakan proyek `apps/runtime-probe` untuk Worker terpisah bernama `ayn-office-runtime-probe`. Konfigurasinya menonaktifkan `workers.dev` dan URL preview, tanpa rute, aset, Cron, D1, atau R2. Worker hanya menerima `POST /api/runtime-probe` dengan origin yang sama dan assertion Access yang valid untuk aplikasi tersebut.

1. Di akun Cloudflare pribadi, periksa **Workers & Pages → Plans** dan kuota akun. Hyperdrive termasuk dalam Workers Free hingga 100.000 pernyataan SQL per hari. Ketika kuota Free habis, permintaan tambahan gagal. Konektor dapat membaca daftar Hyperdrive dan tidak memiliki izin **Billing Read** untuk memastikan paket akun. Tetap gunakan paket Free.
2. Di Supabase **ayn-office → SQL Editor**, buat role khusus dengan `CREATE ROLE ayn_runtime_probe LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 5;`. Siapkan password acak melalui prompt `\password ayn_runtime_probe` pada `psql` admin. Role diagnostik tidak menerima grant aplikasi atau keanggotaan role lain. Gunakan **Connect → Direct connection** untuk menemukan hostname dan port 5432, lalu masukkan host, username, password dan database `postgres` langsung ke **Cloudflare → Workers & Pages → Hyperdrive → Create Configuration**. Gunakan TLS dengan verifikasi identitas origin sesuai CA Supabase dan matikan query caching untuk probe. Jangan gunakan DSN dengan role `postgres` atau pooler di Hyperdrive.
3. Aktifkan **Cloudflare Zero Trust → Access** pada paket Free. Buat aplikasi Access khusus hostname staging dan kebijakan Allow hanya untuk penguji yang disetujui, dengan MFA. Siapkan `AYN_HYPERDRIVE_ID`, `AYN_PROBE_ACCESS_TEAM_DOMAIN` (hostname tim), dan `AYN_PROBE_ACCESS_AUDIENCE` (AUD aplikasi) sebagai variabel build. Jalankan `pnpm --filter @ayn/runtime-probe build` dan periksa target `ayn-office-runtime-probe`, `workersDev:false` dan `previewUrls:false` sebelum menerbitkan versi tertutup. Pasang rute sementara hanya setelah kebijakan Access aktif. Jika hostname belum bisa dilindungi, biarkan Worker tanpa rute.
4. Di **Supabase → ayn-office → Settings → API Keys → Secret keys** buat secret terpisah bernama `ayn-office-staging-storage`. Salin langsung dari dashboard ke **Cloudflare → Workers & Pages → ayn-office-runtime-probe → Settings → Variables and Secrets → Add → Secret** dengan nama `SUPABASE_STORAGE_SECRET_KEY`. Nilai `sb_secret_…` dikirim oleh Worker melalui header `apikey`. Jangan menaruh nilainya di konfigurasi teks, shell history, chat, Git, atau frontend. Secret ini memberi akses elevated pada proyek, jadi gunakan proyek khusus AYN Office dan rotasi secret tersebut bila dicurigai terekspos.
5. Cek permintaan tanpa assertion, assertion dengan AUD lain, serta origin lain ditolak. Setelah login sebagai penguji, jalankan `POST /api/runtime-probe` dari origin staging. Syarat lulus adalah HTTP 200 dengan `postgres: verified` dan `storage: verified`. Periksa ulang bucket untuk memastikan objek sintetis hilang. Status `not-configured` menandakan probe belum dijalankan.

**Rollback staging.** Simpan ID versi Worker yang sebelumnya lulus. Jika probe gagal, cabut rute staging atau kembalikan versi melalui **Workers & Pages → Deployments → Rollback**. Cabut login role diagnostik dengan `ALTER ROLE ayn_runtime_probe NOLOGIN` dan rotasi secret Storage khusus staging jika diperlukan. Probe memakai transaksi sintetis dan objek unik dengan cleanup. Worker aplikasi tetap memakai D1/R2, sehingga rollback diagnostik tidak memerlukan migrasi balik. Saat cutover aplikasi kelak, hentikan penulisan, ekspor dan rekonsiliasi perubahan sejak snapshot sebelum berpindah provider. Rollback versi Worker tidak mengembalikan data pada layanan terikat.

[Hyperdrive untuk Supabase](https://developers.cloudflare.com/hyperdrive/examples/connect-to-postgres/postgres-database-providers/supabase/) · [Paket Hyperdrive](https://developers.cloudflare.com/hyperdrive/platform/pricing/) · [TLS Hyperdrive](https://developers.cloudflare.com/hyperdrive/configuration/tls-ssl-certificates-for-hyperdrive/) · [Secret API Supabase](https://supabase.com/docs/guides/api/api-keys)

### Status staging tertutup setelah provisioning konektor

Aplikasi Access, role diagnostik, dan konfigurasi Hyperdrive telah dibuat. Worker `ayn-office-runtime-probe` sudah memiliki deployment diagnostik, dengan `workers.dev` dan URL preview nonaktif. Jangan mengulangi pembuatan resource. ID, status serta masa berlaku role tercatat pada [handoff](HANDOFF.md).

Saat memasang atau merotasi credential Storage, gunakan Secret pada Worker. Gunakan **Supabase → AYN Office → Settings → API Keys → Secret keys** untuk membuat key terpisah, lalu simpan langsung di **Cloudflare → Workers & Pages → ayn-office-runtime-probe → Settings → Variables and Secrets** dengan nama `SUPABASE_STORAGE_SECRET_KEY` dan tipe **Secret**. Biarkan rute dan URL preview tetap nonaktif. Penyiapan ini menggunakan Hyperdrive TLS `require` dengan verifikasi WebPKI bawaan Cloudflare. Penggunaan CA Supabase khusus dengan `verify-full` memerlukan pengunggahan CA regional terverifikasi.

### Uji edge tanpa membuka hostname

Worker diagnostik mendukung uji sementara dari Cron tanpa rute publik, sehingga PostgreSQL dan Storage dapat diperiksa sebelum mengaktifkan hostname Access. Siapkan versi diagnostik dari build teruji, warisi binding Secret yang sudah aktif dengan mode inheritance strict, dan biarkan `workers.dev` serta preview nonaktif. Beri binding teks `AYN_PROBE_CRON_UNTIL` berupa epoch milidetik paling lama 16 menit ke depan untuk mengakomodasi propagasi Cron. Handler melewati event di luar jendela tersebut. Jangan tambahkan binding ini pada versi normal.

Simpan versi aktif yang berisi Secret dan kondisi settings sebelum uji. Aktifkan hanya log diagnostik Worker ini, lalu pasang trigger satu menit selama jendela uji. Log `ayn-runtime-probe` memuat status PostgreSQL, Storage, dan kode kegagalan yang sudah disaring. Kode Storage menunjukkan tahap dan status HTTP, tanpa body, header, atau kredensial. Setelah hasil diperoleh atau jendela berakhir, kosongkan jadwal, kembalikan versi dan settings sebelumnya, lalu pastikan Secret tetap ada, rute tetap tertutup, dan bucket tidak menyimpan objek sintetis. Pengujian Cron menguji jalur data dari edge. Verifikasi routing HTTP dan penolakan Access pada edge dilakukan terpisah apabila hostname kelak diperlukan.

Retest edge setelah perbaikan redirect mencapai HTTP 200 untuk PostgreSQL dan Storage. Versi aktif memakai bundle yang sama tanpa binding jendela Cron. Status, versi dan jalur rollback tercatat pada [handoff](HANDOFF.md). Biarkan rute tetap tertutup sampai verifikasi routing HTTP dan Access diperlukan.

### Worker API staging aplikasi

`apps/postgres-staging` memerlukan `AYN_STAGING_HYPERDRIVE_ID`, `AYN_STAGING_ACCESS_TEAM_DOMAIN`, dan `AYN_STAGING_ACCESS_AUDIENCE` saat `pnpm --filter @ayn/postgres-staging build`. Hyperdrive hanya memakai role `ayn_app_staging` dan proyek Supabase AYN Office. Gunakan TLS `require`, cache nonaktif, dan lima koneksi maksimum. Pastikan role berjangka diperbarui melalui jalur secret pengelolaan Hyperdrive sebelum habis. ID dan masa berlaku terkini dicatat pada [handoff](HANDOFF.md).

Worker saat ini menyajikan API privat tanpa aset frontend atau jadwal. Konfigurasi Google provider staging belum dipasang. Pasang binding Secret langsung di Worker staging setelah OAuth client uji dan redirect origin disepakati. Konfirmasi kebijakan Access khusus hostname staging dan verifikasi respons anonim sebelum sesi penguji dipakai. Biarkan preview dan akses publik nonaktif. Gunakan rollback ke versi tertutup sebelumnya bila pengujian gagal. Pertahankan jalur D1/R2 pada Worker kantor.

Untuk mengaktifkan byte lampiran staging, buat secret key khusus di **Supabase → ayn-office → Settings → API Keys → Secret keys**. Simpan langsung melalui **Cloudflare → Workers & Pages → ayn-office-postgres-staging → Settings → Variables and Secrets** sebagai tipe **Secret** bernama `SUPABASE_STORAGE_SECRET_KEY`. Worker diagnostik menyimpan key terpisah. Konfirmasi pemasangan tanpa mengirim nilai credential. Setelah itu verifikasi nama binding serta upload/download, audit, dan cleanup sintetis dari edge sebelum mengaktifkan hostname.

Runner `node tests/postgres/build-storage-edge.mjs <direktori-output>` membangun varian uji Worker aplikasi. Varian ini hanya melayani Cron dengan jendela `AYN_STORAGE_SMOKE_AFTER` sampai `AYN_STORAGE_SMOKE_UNTIL`, maksimum 16 menit. Gunakan dua workspace sintetis dan masa berlaku mandat serta sesi yang meliputi seluruh jendela. Dispatch Cron dapat terlambat, sehingga guard memakai waktu eksekusi nyata. Probe memakai satu koneksi PostgreSQL untuk permintaan internal yang berurutan dan melewati fixture yang sudah memiliki metadata unggahan. Setelah uji, kosongkan jadwal, pulihkan versi yang memegang Secret, pastikan kedua URL tetap nonaktif, dan hapus hanya metadata fixture setelah bucket dipastikan bersih.
