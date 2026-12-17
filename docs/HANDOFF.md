# Development Handoff

## Milestone aktif

V0.2 · sinkronisasi agenda keluar, Google Meet, dan briefing dalam aplikasi. Checkpoint gabungan selesai diuji secara lokal. Impor dan rekonsiliasi dua arah serta verifikasi Google nyata masih terbuka.

## Pekerjaan selesai

- OAuth dan pilihan kalender tetap mengikuti mandat workspace dan email Access. Sinkronisasi memakai persetujuan per agenda bersama dan menyimpan target akun Google, kalender serta generasi koneksi.
- Pengiriman hanya memuat judul serta waktu mulai/selesai. Outbox D1 mengikuti versi terbaru dari agenda. ID event stabil, lease, pemeriksaan mandat, dan ETag menjaga pemrosesan paralel serta konflik. Jadwal Worker memproses maksimal empat item per sepuluh menit. UI juga mendukung retry per agenda.
- Pembatalan AYN menghapus event Google yang dikelola AYN, kecuali perubahan eksternal atau peserta yang ditambahkan langsung menuntut pemeriksaan.
- Opsi Google Meet memakai ID permintaan stabil dan memproses status asinkron. Tautan HTTPS tampil pada detail agenda bersama bagi pengguna berwenang.
- Briefing hari ini menampilkan jumlah agenda yang terjadwal, berbenturan, dibatalkan, dan maksimal lima agenda berlangsung atau berikutnya. Zona waktu mengikuti perangkat. Akses pribadi tetap mengikuti mandat agenda.

## File yang berubah

- `apps/api/src/sync/`, `apps/api/src/google/client.ts`, briefing melalui rute dan repository agenda, serta entrypoint scheduled Worker.
- `apps/office/src/agenda-google.tsx`, `agenda-briefing.tsx`, panel agenda, CSS dan `cloudflare.config.ts`.
- `packages/contracts/src/agenda.ts`, `google-calendar.ts`, dan `database/migrations/0005_agenda_google_sync.sql`.
- `tests/unit/agenda-sync.integration.test.ts`, fixture Google, tes API serta Playwright. Dokumentasi deploy, izin, API, database, pengujian, registry, changelog dan handoff.

## Migrasi terakhir

`0005_agenda_google_sync.sql` terpasang pada simulator D1 setelah `0004_google_calendar_connection.sql`. Migrasi menambah generasi grant dan pemetaan/antrean agenda Google. Koneksi lama mendapatkan generasi saat migrasi.

## Hasil pengujian

| Pemeriksaan | Hasil |
| --- | --- |
| `pnpm db:migrate:local` | Migrasi antrean terpasang. Pemeriksaan integritas SQLite menghasilkan `ok` tanpa pelanggaran foreign key. |
| `pnpm typecheck`, `pnpm lint`, `pnpm build` | Lulus. |
| `pnpm test` | 29 lulus, termasuk otorisasi publikasi, briefing, retry, konkurensi, reschedule, pembatalan dan status Meet dengan provider sintetis. |
| `PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/chromium pnpm test:e2e` | 20 lulus pada Chromium desktop dan emulasi Pixel 7 dengan Google sintetis dan D1 simulator. |

## Commit

`ef63e26` menyimpan checkpoint koneksi OAuth. Gunakan `git log -1 --oneline` untuk commit checkpoint sinkronisasi, Meet dan briefing.

## Known issues dan blocker

- Belum ada staging Cloudflare atau OAuth client Google nyata terkonfigurasi. Cron hanya telah dikonfigurasi pada paket lokal. Pengujian sinkronisasi tidak memakai akun atau kalender nyata.
- Sinkronisasi dalam checkpoint ini satu arah dari AYN ke Google. Perubahan Google terdeteksi sebagai konflik saat item berikutnya diproses. Pembuatan agenda dari Google, pencarian perubahan dengan sync token dan pemulihan 410 belum tersedia.
- Agenda seharian, agenda berulang dan pengiriman briefing otomatis masih terjadwal. Pengguna yang kehilangan mandat atau memutuskan koneksi tidak dapat memproses pemetaan sampai akses kembali dan kelanjutan diberi izin.
- GitHub pernah menolak pembuatan repository privat dengan HTTP 403. Perubahan ada di Git lokal. Miniflare dapat memakai nilai `Request.cf` bawaan setelah lookup gagal.

## Pekerjaan berikutnya

1. Selesaikan impor dan rekonsiliasi Google dua arah dengan sync token, ETag, pembatalan dan pemulihan 410. Tetapkan cara menangani event seharian/berulang dan kejadian yang berubah di kedua sisi.
2. Uji alur OAuth, Calendar, Meet dan Cron di staging privat setelah konfigurasi akun, kuota serta kebijakan akses tersedia.
3. V0.3 menyediakan UI undangan berjenjang, perpanjangan, pencabutan mandat dan kejadian domain notifikasi.
4. V0.7 memakai Workers, D1 dan Cron untuk Web Push per perangkat, preferensi, quiet hours, deduplikasi dan deep link privat. V0.9 memverifikasi perangkat nyata.
