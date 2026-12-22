# Runbook operator: satu sesi UAT Google Calendar dan Web Push

> **Mandat Completion Sprint:** live, Secret dan consent ditunda sampai UAT final. Cron dilarang; contoh Cron/tick berikut adalah referensi bersyarat lama, **bukan instruksi operasional yang berlaku**. Untuk Google, ikuti [pemeriksaan izin dan pembersihan UAT](GOOGLE_UAT_CLEANUP.md) serta gunakan satu aksi manual setelah kandidat dan risiko disetujui. Akun pribadi belum disetujui.

**Status: persiapan, bukan persetujuan aktivasi.** Tidak ada perubahan cloud
yang dilakukan dengan runbook ini. Jangan ulangi instalasi PWA Android/iPhone
atau uji Storage yang sudah lulus. Tidak menyentuh production, Rekhastha,
Access/TOTP, penyimpanan, struktur database, atau kredensial lain.

**Target tunggal:** Worker `ayn-office-postgres-staging`, akun pribadi staging
yang sama, dan [staging privat](https://ayn-office-postgres-staging.adityaluthfifatih.workers.dev/).
Operator mengurus konfigurasi; pemilik hanya memilih waktu, memakai perangkat
yang sudah terpasang, dan melakukan consent Google sendiri. Jangan meminta
sandi, kode TOTP, refresh token, secret OAuth, atau detail kalender lewat chat.

## 1. Pemeriksaan dan persiapan sebelum membuka sesi

1. Untuk Google, tunggu akun Google khusus fixture yang **sudah diizinkan**
   melalui Access/TOTP staging serta punya mandat yang dibutuhkan pada
   `AYN Office UAT Synthetic`. Email Google terverifikasi **harus sama persis**
   dengan email Access. Jangan mengubah kebijakan Access atau mengganti
   akun test dengan akun pribadi. Jika prasyarat ini belum ada, Google belum
   bisa dijalankan; Push bisa dijadwalkan terpisah untuk pemilik yang sudah
   berizin. Tidak membuat klien/proyek Google baru tanpa izin.
2. Jika klien staging sudah tersedia, verifikasi Calendar API, tipe OAuth
   **Web application**, pengguna uji yang telah diizinkan pada Google Auth
   Platform (bila audience External/Testing), dan Authorized redirect URI
   yang tepat:
   `https://ayn-office-postgres-staging.adityaluthfifatih.workers.dev/`.
   Jangan menambah URI longgar, mengubah audience untuk melewati proteksi, atau
   memakai klien production. Pakai kalender kosong **yang dimiliki akun
   sintetis**, bukan kalender bersama dengan izin edit saja. Mode Testing
   bukan bukti kesiapan OAuth production. Lihat [Google OAuth Web](https://developers.google.com/identity/protocols/oauth2/web-server)
   dan [pengguna uji OAuth](https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification).
3. Catat commit kandidat, **UUID versi aktif yang sudah diverifikasi untuk
   rollback**, persentase 100%, tidak ada Cron aktif, URL yang sedang
   dilindungi Access, preview nonaktif, dan paket/kuota Free. Cocokkan
   Hyperdrive HTTP dan runner terhadap pin di checker; periksa keanggotaan
   role login runner terbatas tanpa membaca DSN. Tegakkan pemisahan production.
   Siapkan bukti nama binding **tanpa nilai** sesuai
   [preflight](STAGING_PROVIDER_PREFLIGHT.md) dan jalankan lokal:

   ```sh
   node tools/release/staging-provider-preflight.mjs < /path/lokal/metadata-staging.json
   ```

   `ready:true` bukan bukti secret valid atau izin deploy. Bukti hanya
   boleh berisi metadata; jangan commit. Pastikan pemilik dan kedua
   perangkat siap sebelum memulai jendela.
4. Build **simulasi** lebih dulu dengan flag Google dan pengiriman keluar Push
   nonaktif. Semua ID Access/Hyperdrive disiapkan dari konfigurasi yang
   sudah diverifikasi sebagai variabel build lokal. Jangan memasukkan
   nilai Secret.

   ```sh
   AYN_OFFICE_TARGET=postgres-staging \
   AYN_STAGING_PUSH_SIMULATION=true \
   AYN_STAGING_WEB_PUSH=false \
   AYN_STAGING_GOOGLE_CALENDAR=false \
   pnpm --filter @ayn/office build
   ```

   Jangan mengulang suite yang sudah lulus. Simulasi hanya memverifikasi
   kandidat membuka jalur fixture dan tidak punya tujuan provider yang
   aktif. Jangan mengaktifkan Cron atau mengganti versi staging semata-mata
   untuk mengulang bukti simulasi yang sudah tercatat.
5. Setelah waktu disepakati, build versi uji dengan flag yang benar-benar
   dibutuhkan. Contoh keduanya, dengan `UTC_START`/`UTC_END` disetel operator:

   ```sh
   AYN_OFFICE_TARGET=postgres-staging \
   AYN_STAGING_PUSH_SIMULATION=true \
   AYN_STAGING_WEB_PUSH=true \
   AYN_STAGING_GOOGLE_CALENDAR=true \
   AYN_STAGING_PUSH_UAT_START_AT="$UTC_START" \
   AYN_STAGING_PUSH_UAT_END_AT="$UTC_END" \
   pnpm --filter @ayn/office build
   ```

   Jika Google belum sah, set Google `false`. Untuk Google saja, set
   Push nyata dan simulasi `false` dan abaikan variabel waktu. Gunakan
   UTC `YYYY-MM-DDTHH:mm:ssZ`; jendela maksimal **60 menit**, mulai
   tidak lebih dari 24 jam ke depan, dan belum kedaluwarsa saat build.
   Jalankan preflight lagi terhadap metadata final artifact, termasuk
   nama binding `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_TOKEN_KEY`
   untuk Google; `WEB_PUSH_VAPID_SUBJECT`, `WEB_PUSH_VAPID_PUBLIC_KEY`,
   `WEB_PUSH_VAPID_PRIVATE_KEY` untuk Push; serta Storage yang sudah terpasang.
   Masukkan nilai hanya sebagai **Worker Secret** langsung melalui jalur
   administrasi yang disetujui. Pertahankan kunci token Google untuk
   koneksi yang masih aktif. Jangan menyalin, merekam, atau mewariskan secret
   production ke staging.

### Perhatian tentang konfigurasi repo

- Build yang benar adalah **`@ayn/office` dengan target `postgres-staging`**.
  `@ayn/postgres-staging` sendiri tidak menyertakan aset Office. Jangan
  memakai instruksi migrasi D1 bagian historis `docs/DEPLOYMENT.md` untuk
  staging PostgreSQL.
- Konfigurasi build menyatakan **`workersDev:false` dan tanpa Cron** sebagai
  default aman. Penerapan pengaturan proyek mentah dapat mematikan hostname
  staging yang sekarang bergantung pada `workers.dev`. Operator harus memakai
  mekanisme versi yang **tidak** menerapkan ulang rute/settings, lalu
  membuktikan hostname yang sama tetap dilindungi dan preview tetap mati.
  Jangan menjalankan deploy konfigurasi buta. Jika akses/rute/secret tidak
  dapat dipertahankan atau versi lama tidak bisa dipulihkan, hentikan.
- Guard runtime Push menutup pengiriman pada akhir jendela; **Google tidak
  memiliki guard waktu Push**. Menutup Cron dan memulihkan versi dasar
  adalah tindakan wajib. Pengaturan Cron terpisah dari deployment versi.

## 2. Sesi operator dan pemilik

Setelah aktivasi staging yang terpisah benar-benar disetujui, operator
memeriksa target dan verifikasi anonim tanpa mencetak header/kuki:

```sh
curl -sS -o /dev/null -w '%{http_code}\n' \
  'https://ayn-office-postgres-staging.adityaluthfifatih.workers.dev/'
```

Harap respons gate autentikasi sesuai baseline, bukan HTML sukses anonim;
jangan otomatis mengikuti redirect saat memeriksa. Gunakan Cron staging
sementara `*/5 * * * *` hanya selama sesi yang disetujui dan pantau
invokasi yang benar-benar telah efektif. Perubahan Cron bisa butuh **hingga
15 menit** untuk tersebar ([Cloudflare Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/)).
Sisakan waktu tersebut sebelum titik mulai Push, atau geser jendela *sebelum*
aktivasi. Jika Cron belum efektif, jangan menandai uji gagal/passed hanya
berdasar jam jadwal dan jangan memperpanjang setelah jendela berakhir.

**Google:** di Agenda → Google Calendar, pemilik akun sintetis memilih
**Hubungkan Google Calendar**, menyelesaikan consent sendiri, lalu
**Pilih kalender** → pilih kalender kosong milik akun → **Simpan kalender**.
Buat agenda sintetis bersama tanpa peserta, lokasi, atau catatan pribadi.
Sinkronkan, verifikasi tepat satu event, ubah waktu, dan lihat pembaruan
outbox setelah satu atau lebih tick. Buktikan pembatalan dan penanganan
konflik/impor ulang dengan fixture lain; Meet hanya jika akun menyediakan.
Terakhir pilih **Putuskan Google Calendar**; verifikasi status terputus dan
tidak ada job grant aktif. Jangan mengambil tangkapan layar yang menampilkan
kode callback, state, email lengkap, token, atau isi kalender lain.

**Push:** gunakan dua PWA yang sudah terpasang, tanpa mengulang instalasi.
Di **Menu → Pengaturan notifikasi simulasi**, aktifkan perangkat masing-masing,
pilih **Izinkan push browser untuk uji**, centang **Agenda lokal**, dan
**Simpan preferensi simulasi**. Sisakan kategori lain nonaktif dalam
workspace fixture. Atur waktu hanya setelah opt-in dan Cron efektif:

- Pada awal jendela, agenda baru tanpa ikatan Google mulai sekitar +20 menit.
  Pengingat mulai memenuhi syarat 15 menit sebelumnya; kunci kedua layar.
  Catat satu notifikasi generik per perangkat, tujuan tap yang sah, dan tidak
  ada duplikat pada sedikitnya dua tick yang masih dalam rentang eligible.
- Setelah bukti pertama, pada satu perangkat pilih **Nonaktifkan push browser**
  dan **Nonaktifkan perangkat simulasi**. Buat agenda kedua tanpa ikatan
  Google dengan cukup waktu, ideal sekitar +35–40 menit dari awal dan minimal
  20 menit setelah penciptaan. Hanya perangkat yang masih terdaftar boleh
  menerima Push; simpan bukti waktu/tampilan, bukan ID atau endpoint.
- Jika masih cukup waktu, uji interval jam tenang yang meliputi tick agenda
  sintetis ketiga. Pastikan tidak ada kirim selama jam tenang dan hentikan
  fixture sebelum jendela berakhir. Pengaturan jam tenang dibagikan per akun,
  bukan tiap perangkat. Jangan menyimpulkan lulus bila tick belum diverifikasi.
  Hentikan atau jadwalkan skenario tersisa dalam jendela baru yang disetujui,
  bukan memperpanjang otomatis.

Terima HTTP 2xx bukan bukti tampilan layar kunci. Bukti yang boleh dicatat:
commit/versi staging, waktu tick UTC, skenario dan hasil, OS, status generik
grant/delivery, serta registrasi tersisa. Jangan catat isi file, token,
endpoint Push, kredensial, cookie atau PII.

## 3. Tutup sesi atau rollback

- Penutupan normal: cabut Google melalui aplikasi dan nonaktifkan subscription
  uji di kedua perangkat selagi jalur UI tersedia. Lalu hapus **hanya** Cron
  sementara dari Worker staging, dan kembalikan versi dasar staging
  terverifikasi ke 100%. Jangan mencabut binding yang dipakai versi lama;
  gunakan rollback versi tanpa membaca/menyalin nilai Secret.
- Jika ada akses anonim, target/secret tidak cocok, atau perilaku berisiko:
  segera hentikan Cron dan kembalikan 100% ke UUID versi dasar. Bila UI
  provider sudah tertutup, pemilik akun sintetis dapat mencabut izin Google
  melalui pengaturan akun Google miliknya; operator menangani metadata
  fixture melalui prosedur yang berizin. Jangan rollback migrasi atau DDL.
- Konfirmasi versi aktif, Cron kosong, Access/TOTP masih sama dan preview
  mati. Karena penghentian Cron juga bisa tertunda, andalkan rollback nyata
  ke versi dasar yang provider-nya nonaktif, bukan sekadar perubahan jadwal.
  Lihat [Cloudflare Worker rollbacks](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/).
  Jangan mengulang Storage/PWA yang sudah lulus. Jika tidak ada bukti yang
  diperlukan, catat sebagai belum diuji dan jangan buka production.
