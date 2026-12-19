# Build lokal profil PostgreSQL production V1

**Status: kandidat profil teknis tertutup, bukan pemenuhan release gate V1.0. Jangan deploy.**
Target `postgres-production` membangun UI dan API PostgreSQL same-origin dengan `APP_MODE=production`. Halaman, manifest, service worker, dan API semuanya memerlukan assertion Access dengan audience yang sesuai, dan origin dipatok. Tidak ada D1, R2, rute, Cron, demo, atau URL preview. Mode staging sebelumnya tetap terpisah. Gunakan ID sintetis untuk build lokal tanpa kredensial:

```sh
AYN_OFFICE_TARGET=postgres-production \
AYN_PRODUCTION_ACCOUNT_ID=11111111111111111111111111111111 \
AYN_PRODUCTION_HYPERDRIVE_ID=22222222222222222222222222222222 \
AYN_PRODUCTION_ACCESS_TEAM_DOMAIN=office-test.cloudflareaccess.com \
AYN_PRODUCTION_ACCESS_AUDIENCE="$(printf '%064d' 3)" \
AYN_PRODUCTION_ORIGIN=https://office.example.invalid \
pnpm build
```

Nama target yang salah gagal saat membaca konfigurasi, bukan otomatis membangun D1/R2. Konfigurasi tidak memiliki binding provider; runtime menolak binding Google, Storage, atau Push tak terduga. **Berkas lampiran, Google Calendar, dan Push perangkat nyata sengaja belum aktif di profil production**; jangan menghapus penolakan itu untuk memaksa rilis. Google/Push harus memakai profil produksi yang independen dari demo; Google memakai OAuth dan origin yang disetujui, Push memakai runner terpisah. Lampiran membutuhkan penyaringan malware, pembatasan laju, kebijakan retensi, bucket privat dan rekonsiliasi objek sesuai panduan deployment yang ada. Gunakan data sintetis untuk UAT. Lanjutkan hanya setelah semua release gate terpenuhi.

## Sebelum cutover yang diotorisasi

- Simpan build dengan SHA yang lulus regresi. Pastikan Access/MFA dan audience produksi terpisah dari staging; cek akun, resource, batas biaya Rp0, dan akses *default deny*. Uji dari origin yang tepat sebelum membuka rute. Simpan ID versi rollback dan bekukan penulisan sumber saat snapshot.
- Rekonsiliasi data yang disetujui untuk dipindah: jumlah baris, audit, saldo, serta byte lampiran. Jangan menggunakan kredensial produksi atau membuka rute/Cron tanpa persetujuan final. Jangan salin nilai Worker Secret ke log atau repo.
- Hentikan cutover jika ada gagal autentikasi/isolasi, konfigurasi target ambigu, ketidaksesuaian data, cek provider/perangkat gagal, atau biaya belum diketahui.

## Rollback

Nonaktifkan jadwal/rute kandidat dahulu dan pin versi Worker sebelumnya yang sudah tervalidasi. Verifikasi Access tetap tertutup dan health hanya dapat diakses setelah autentikasi. Pergantian versi Worker tidak mengembalikan perubahan SQL, Storage, atau event eksternal. Rekonsiliasi setiap penulisan sejak snapshot sebelum menyalakan lagi sumber lama; jangan jalankan rollback SQL destruktif dan jangan hapus D1/R2.
