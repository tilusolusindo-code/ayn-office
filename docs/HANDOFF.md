# Development Handoff

## Milestone aktif

V0.1. Checkpoint pertama untuk fondasi lokal selesai pada 17 Desember 2026. Tahap fondasi data dan akses masih terbuka.

## Pekerjaan selesai

- Repository Git lokal mandiri pada branch `main` dan monorepo pnpm dengan lockfile.
- React/Vite/TypeScript dan Tailwind untuk halaman status responsif. Browser membaca health check Hono dari Worker lokal dan dapat memeriksa ulang saat API bermasalah.
- Cloudflare CLI dan Vite plugin membangun Worker dengan Static Assets. Rute API versi pertama tersedia di `/api/v1/health`.
- Kontrak lintas aplikasi, registry delapan kategori, validasi environment, laporan pengujian dan dokumentasi awal.

## File yang berubah

- `apps/office/`, `apps/api/`, `apps/public-web/README.md`.
- `packages/contracts/`, `packages/core/`, direktori modul, workspace, adapter dan UI, serta `configs/defaults.ts`.
- `database/` berisi penanda struktur migrasi, seed dan pengujian.
- Manifest dan lockfile workspace, konfigurasi TypeScript, lint, Vitest, Playwright, serta `tests/`.
- `AGENTS.md`, `README.md` dan `docs/`.

## Migrasi terakhir

Belum ada migrasi. Belum ada binding D1 atau data tersimpan.

## Hasil pengujian

| Pemeriksaan | Hasil |
| --- | --- |
| `pnpm build` | Lulus. Worker dan aset React dibangun. |
| `pnpm typecheck` | Lulus. |
| `pnpm lint` | Lulus. |
| `pnpm test` | 15 lulus. Mencakup konfigurasi, registry, kontrak dan integrasi Hono. |
| `PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/chromium pnpm test:e2e` | 6 lulus pada desktop dan emulasi Pixel 7. Mencakup health, pemulihan gangguan dan 404 rute yang belum tersedia. |
| `pnpm exec cf deploy --dry-run` dari `apps/office` | Lulus. Paket lokal diperiksa tanpa upload. |

Pengujian otorisasi lintas event, delegasi, kedaluwarsa, penyimpanan, cleanup dan snapshot ditunda hingga alur terkait tersedia.

## Commit

`ef71c2b` memuat fondasi awal. Commit checkpoint sesudahnya mencatat handoff dan penyesuaian lifecycle server Playwright. Gunakan `git log -1 --oneline` untuk HEAD.

## Known issues dan blocker

- GitHub mengembalikan `403 Resource not accessible by integration` saat membuat repository privat khusus AYN Office. Sumber tersimpan di Git lokal.
- Cloudflare CLI belum terautentikasi. Kuota akun belum diverifikasi dan belum ada provisioning atau deployment.
- Miniflare memakai nilai `Request.cf` lokal bawaan setelah lookup metadata jaringan timeout. Health check tidak bergantung pada metadata tersebut.

## Pekerjaan berikutnya

Tambahkan migrasi D1 lokal untuk workspace, identitas, sesi, undangan, mandat dan audit. Implementasikan verifikasi JWT Access, invite-only dan pemeriksaan cakupan di server beserta tes negatif. Setelah akses akun dan kuota terverifikasi, siapkan staging privat tanpa mengaktifkan layanan berbayar.
