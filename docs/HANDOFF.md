# Development Handoff

## Milestone aktif

V0.1. Fondasi lokal, PWA dan subcheckpoint identitas serta akses sudah diuji. Staging privat masih menunggu akses dan verifikasi kuota Cloudflare. Tahap pengembangan lokal berikutnya adalah V0.2.

## Pekerjaan selesai

- Monorepo pnpm, React/Vite, Hono, kontrak API, registry, Cloudflare Worker dan PWA installable di Chromium. Panduan iPhone tersedia. Pengiriman Web Push dan koneksi Google Calendar masih terjadwal sebagai fitur aktif wajib V1.
- D1 lokal menyimpan workspace, identitas, undangan, sesi, mandat, cakupan event/divisi dan audit. Undangan menerima satu penukaran dengan email Access yang cocok. Token undangan dan sesi tersimpan sebagai hash.
- Worker memverifikasi JWT Access sebelum akses privat. Mutasi auth memeriksa origin. Browser dapat menerima undangan, melihat mandat aktif dan mengakhiri sesi aplikasi.
- Akses turunan diperiksa terhadap peran, cakupan dan batas waktu seluruh rantai mandat. Pencabutan atau akhir masa mandat induk memutus cabangnya tanpa menghilangkan akses sah di cabang lain.
- Perintah operator lokal untuk migrasi serta penerbitan undangan pimpinan sintetis. Penerbitan undangan berjenjang dari UI, perpanjangan, pengalihan mandat dan serah terima tetap berada di V0.3.

## File yang berubah

- `apps/api/src/access/`, `apps/api/src/env.ts`, `apps/api/src/index.ts`, `packages/contracts/src/index.ts`.
- `apps/office/cloudflare.config.ts`, `apps/office/src/access-panel.tsx`, `apps/office/src/main.tsx`, `apps/office/src/styles.css`.
- `configs/database.ts`, `database/migrations/`, `database/local.mjs`, manifest workspace dan lockfile.
- `tests/support/access.ts`, `tests/unit/access.integration.test.ts`, `tests/e2e/access.spec.ts`.
- `README.md` serta dokumentasi API, database, deployment, registry, migrasi, izin, keamanan, pengujian, changelog dan handoff.

## Migrasi terakhir

`0002_atomic_invitation_identity.sql`, sesudah `0001_identity_and_access.sql`. Migrasi pertama memasang skema keamanan dan yang kedua menyatukan pembuatan identitas, mandat dan audit dengan penukaran undangan dalam satu statement D1.

## Hasil pengujian

| Pemeriksaan | Hasil |
| --- | --- |
| `pnpm db:migrate:local` | Kedua migrasi terpasang. Pemeriksaan integritas SQLite pada penyimpanan lokal menghasilkan `ok`. |
| `pnpm db:invite:local checkpoint-v01@example.invalid` | Berhasil menerbitkan satu undangan sintetis. Token tidak dicatat pada handoff. |
| `pnpm typecheck`, `pnpm lint`, `pnpm build` | Lulus. |
| `pnpm test` | 18 lulus, termasuk JWT RS256, origin, penukaran paralel, hash, audit dan isolasi serta kedaluwarsa mandat di D1. |
| `PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/chromium pnpm test:e2e` | 16 lulus pada desktop dan emulasi Pixel 7. Alur positif memakai assertion RS256 fixture dan Hono/D1 asli secara lokal. |

## Commit

`c43714c` adalah checkpoint PWA sebelumnya. Gunakan `git log -1 --oneline` untuk commit checkpoint IAM.

## Known issues dan blocker

- Cloudflare CLI belum terautentikasi. Login melalui Access edge, kebijakan MFA, rate limiting, kuota, dan hostname staging belum diverifikasi. Binding D1 saat ini menargetkan simulator.
- GitHub menolak pembuatan repository privat dengan HTTP 403. Pekerjaan masih tersimpan di Git lokal.
- Miniflare dapat menggunakan nilai `Request.cf` lokal bawaan setelah lookup metadata jaringan timeout.
- Pengujian perangkat iPhone fisik, Web Push dan koneksi Google belum dilakukan. Uji backup, pemulihan dan cleanup demo menunggu kemampuan terkait.

## Pekerjaan berikutnya

1. V0.2 membangun agenda lokal Executive dan PA dengan cakupan serta izin tindakan eksplisit, lalu menambah Google OAuth, sinkronisasi perubahan dan pembatalan, Meet, pengingat serta sumber briefing harian.
2. V0.3 menyediakan UI undangan berjenjang, perpanjangan dan pencabutan mandat serta kejadian domain notifikasi.
3. V0.7 memakai Workers, D1 dan Cron untuk Web Push per perangkat, preferensi, quiet hours, deduplikasi dan deep link privat. V0.9 memverifikasi perangkat nyata.
4. Setelah akses akun dan kuota terverifikasi, siapkan staging privat dengan resource independen dan uji Access edge tanpa mengaktifkan layanan berbayar.
