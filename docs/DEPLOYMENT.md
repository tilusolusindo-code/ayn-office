# Deployment

Konfigurasi Cloudflare bertipe berada di `apps/office/cloudflare.config.ts`. Build Vite menghasilkan aset dan Worker dalam satu paket. Namespace `/api` menuju Worker, sedangkan aset office disajikan dari Static Assets. Jalankan `pnpm dev` dari root untuk simulasi lokal.

| Binding | Kebijakan |
| --- | --- |
| `APP_MODE` | Wajib bernilai `development` atau `production`. Konfigurasi lokal menetapkan `development`. |
| `APP_NAME` | Nama tampilan. Default AYN Office. |
| `ENABLE_DEMO` | Default `false`. Mode produksi menolak `true`. |

`workersDev` dan `previewUrls` dinonaktifkan pada checkpoint fondasi. Untuk staging privat, periksa akun, paket dan kuota Workers, D1 dan Access serta pastikan hak provisioning. Gunakan resource khusus AYN Office dan hostname sementara `workers.dev` dengan Access sebelum menyimpan data. Periksa perlindungan untuk tiap hostname. Tambah R2 dan Cron saat alur yang membutuhkan siap dan batas biaya sudah diverifikasi. Jangan menggunakan domain situs resmi saat tahap demo.

Rujukan [konfigurasi cf](https://developers.cloudflare.com/cf/projects/cloudflare-config/) dan [Workers Static Assets](https://developers.cloudflare.com/workers/static-assets/routing/worker-script/).
