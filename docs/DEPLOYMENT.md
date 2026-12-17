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
