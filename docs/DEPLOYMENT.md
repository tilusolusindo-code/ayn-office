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
