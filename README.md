# AYN Office

Ruang kerja privat untuk administrasi pimpinan dan tim. Checkpoint pertama V0.1 menyediakan halaman status dan API health pada simulasi lokal Cloudflare Workers.

## Pengembangan lokal

Gunakan Node.js 24 dan pnpm 11.25.0.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Buka URL lokal yang ditampilkan terminal. Aplikasi memakai `GET /api/v1/health` pada origin yang sama.

```sh
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm exec playwright install chromium
pnpm test:e2e
```

Untuk Chromium yang sudah tersedia, isi `PLAYWRIGHT_CHROMIUM_EXECUTABLE` dengan path executable.

Lihat [checkpoint](docs/HANDOFF.md), [arsitektur](docs/ARCHITECTURE.md), dan [deployment](docs/DEPLOYMENT.md).

Panduan pemasangan Android dan iPhone tersedia di [PWA, Notifikasi dan Kalender](docs/PWA_NOTIFICATIONS_CALENDAR.md).

## Fondasi identitas dan akses

Jalankan `pnpm db:migrate:local` untuk membuat skema D1 lokal. `pnpm db:invite:local nama@example.invalid` menghasilkan tautan pimpinan sintetis untuk pemeriksaan lokal. Penukaran link membutuhkan JWT Access yang valid untuk email penerima. [Konfigurasi D1 dan Access](docs/DEPLOYMENT.md#d1-dan-access-pada-v01)

## Agenda Executive dan Personal Assistant

Setelah migrasi dan pembukaan sesi, mandat pimpinan atau asisten di tingkat workspace menampilkan **Agenda pimpinan**. Pilih periode harian, mingguan atau bulanan. Agenda bersama dapat dikelola kedua peran. Pimpinan dapat membuat agenda pribadi yang tersimpan terpisah melalui pilihan akses pada formulir. [Izin agenda](docs/PERMISSIONS.md#agenda)

## Google Calendar

Di bagian agenda, pilih **Hubungkan Google Calendar** dengan akun Google yang memakai email Access yang sama. Setelah consent, pilih kalender milik akun dan simpan. Pada agenda bersama, buka bagian **Google Calendar** untuk menyetujui pengiriman judul dan waktu serta meminta Meet. Briefing harian tersedia di panel agenda. **Impor agenda dari Google** juga menampilkan usulan perubahan agenda tertaut atau salinan yang dapat dibandingkan dan dikonfirmasi. [Konfigurasi Google Calendar](docs/DEPLOYMENT.md#google-calendar-oauth)
