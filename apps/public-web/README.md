# Public Web · demo lokal

Worker ini hanya membaca snapshot JSON sintetis yang dibundel. Tidak ada binding D1, R2, kredensial, akses Office, atau rute tulis. Build tidak melakukan deployment. Endpoint hanya merespons pada localhost saat mode demo aktif; `workers.dev` dan preview dinonaktifkan.

## Publikasi dan pencabutan simulasi

1. Jalankan Office lokal dengan `APP_MODE=development` dan `ENABLE_DEMO=true` (variabel lokal; misalnya `apps/office/.dev.vars` yang tidak dipush). Masuk dengan akun sintetis Pimpinan, setujui draf yang diajukan PA, lalu pilih **Unduh snapshot demo**. Ekspor tidak menerbitkan konten.
2. Tinjau bahwa semua isi sintetis. Impor secara eksplisit: `pnpm --filter @ayn/public-web snapshot import /path/ayn-snapshot-contoh.json --synthetic`. File dibatasi 32 KiB dan slug yang sudah ada tidak ditimpa. Impor menulis hanya ke direktori demo yang diabaikan Git.
3. Jalankan `pnpm --filter @ayn/public-web exec vite --host 127.0.0.1 --port 4189`. Buka localhost port 4189, pilih artikel, dan cocokkan kontennya. Untuk build terpisah gunakan `pnpm --filter @ayn/public-web build`.
4. Untuk mencabut artikel dari demo lokal: `pnpm --filter @ayn/public-web snapshot remove contoh --synthetic`. Muat ulang server demo atau build ulang, lalu pastikan URL artikel mengembalikan 404. Build lama yang disalin terpisah tidak ikut terhapus.

Sumber Office tetap privat; JSON berisi `schema`, `slug`, `title`, `content` saja. Jangan masukkan informasi asli ke demo. Tidak ada sinkronisasi otomatis, layanan live, situs resmi, atau otorisasi produksi.
