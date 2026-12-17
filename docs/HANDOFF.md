# Development Handoff

## Milestone aktif

V0.1. Checkpoint pertama untuk fondasi lokal selesai pada 17 Desember 2026. Subcheckpoint PWA lokal menambahkan manifest, ikon, service worker dan pemasangan. Tahap fondasi data dan akses masih terbuka.

## Pekerjaan selesai

- Repository Git lokal mandiri pada branch `main` dan monorepo pnpm dengan lockfile.
- React/Vite/TypeScript dan Tailwind untuk halaman status responsif. Browser membaca health check Hono dari Worker lokal dan dapat memeriksa ulang saat API bermasalah.
- Cloudflare CLI dan Vite plugin membangun Worker dengan Static Assets. Rute API versi pertama tersedia di `/api/v1/health`.
- Kontrak lintas aplikasi, registry delapan kategori, validasi environment, laporan pengujian dan dokumentasi awal.

- PWA installable di Chromium lokal dengan panduan Home Screen untuk iPhone. Service worker terdaftar tanpa menyimpan data atau mencegat permintaan.
- PWA, Web Push dan Google Calendar ditetapkan sebagai fitur aktif wajib V1. [Rincian implementasi dan syarat penerimaan](PWA_NOTIFICATIONS_CALENDAR.md).

## File yang berubah

- `apps/office/`, `apps/api/`, `apps/public-web/README.md`.
- `packages/contracts/`, `packages/core/`, direktori modul, workspace, adapter dan UI, serta `configs/defaults.ts`.
- `database/` berisi penanda struktur migrasi, seed dan pengujian.
- Manifest dan lockfile workspace, konfigurasi TypeScript, lint, Vitest, Playwright, serta `tests/`.
- `AGENTS.md`, `README.md` dan `docs/`.

Subcheckpoint PWA mengubah `apps/office/index.html`, `apps/office/public/`, `apps/office/src/`, `packages/core/src/index.ts`, `tests/e2e/pwa.spec.ts`, `README.md` dan dokumen terkait produk, registry, pengujian serta handoff.

## Migrasi terakhir

Belum ada migrasi. Belum ada binding D1 atau data tersimpan.

## Hasil pengujian

| Pemeriksaan | Hasil |
| --- | --- |
| `pnpm build` | Lulus. Worker dan aset React dibangun. |
| `pnpm typecheck` | Lulus. |
| `pnpm lint` | Lulus. |
| `pnpm test` | 15 lulus. Mencakup konfigurasi, registry, kontrak dan integrasi Hono. |
| `PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/chromium pnpm test:e2e` | 12 lulus pada desktop dan emulasi Pixel 7. Mencakup health, pemulihan gangguan, API 404, manifest, service worker, kriteria instalabilitas Chromium dan panduan pemasangan. |
| Smoke build dengan `vite preview` dan profil Chromium persisten | Lulus. Memeriksa CSP, health, aktivasi service worker dan kriteria instalabilitas Chromium. |
| `pnpm exec cf deploy --dry-run` dari `apps/office` | Lulus pada checkpoint sebelumnya. |

Pengujian otorisasi lintas event, delegasi, kedaluwarsa, penyimpanan, cleanup dan snapshot ditunda hingga alur terkait tersedia.

## Commit

`ef71c2b` memuat fondasi awal. `abd6342` mencatat checkpoint sebelumnya dan lifecycle server Playwright. Gunakan `git log -1 --oneline` untuk commit subcheckpoint PWA.

## Known issues dan blocker

- GitHub mengembalikan `403 Resource not accessible by integration` saat membuat repository privat khusus AYN Office. Sumber tersimpan di Git lokal.
- Cloudflare CLI belum terautentikasi. Kuota akun belum diverifikasi dan belum ada provisioning atau deployment.
- Miniflare memakai nilai `Request.cf` lokal bawaan setelah lookup metadata jaringan timeout. Health check tidak bergantung pada metadata tersebut.

- Pengiriman Web Push, Google OAuth dan sinkronisasi belum diimplementasikan. Pemasangan iPhone dan perilaku notifikasi pada perangkat nyata belum diuji.

## Pekerjaan berikutnya

Tambahkan migrasi D1 lokal untuk workspace, identitas, sesi, undangan, mandat dan audit. Implementasikan verifikasi JWT Access, invite-only dan pemeriksaan cakupan di server beserta tes negatif. Setelah akses akun dan kuota terverifikasi, siapkan staging privat tanpa mengaktifkan layanan berbayar.

Jadwal integrasi setelah fondasi data dan akses selesai.

1. V0.2 membuat agenda lokal, OAuth Google Calendar, sinkronisasi perubahan dan pembatalan, Meet, serta data sumber briefing harian.
2. V0.3 menyediakan kejadian domain yang diperlukan dan pencabutan mandat.
3. V0.7 mengimplementasikan Web Push, izin per perangkat, preferensi kategori, quiet hours, jadwal Cron, deep link terotorisasi dan deduplikasi terhadap pengingat kalender.
4. V0.8 menyempurnakan pemasangan. V0.9 memverifikasi keseluruhan integrasi dan perangkat nyata sebagai syarat rilis V1.
