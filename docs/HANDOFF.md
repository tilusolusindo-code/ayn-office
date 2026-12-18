# Development Handoff

## Milestone aktif

V0.3 · panel undangan berjenjang dan verifikasi alur pengundang serta penerima. V0.1 dan checkpoint V0.2 tersedia dalam riwayat branch `main`.

## Pekerjaan tersimpan

- V0.1 mencakup fondasi workspace, Worker, D1, autentikasi, otorisasi, dan PWA. Lihat [changelog](CHANGELOG.md) untuk perubahan per checkpoint.
- V0.2 tersimpan di `84b7a3e`. Agenda Executive dan PA, Web Push, briefing, Google OAuth, sinkronisasi agenda dan Meet, serta rekonsiliasi perubahan Google sudah tersedia sesuai cakupan yang tercatat di changelog.
- V0.3 menyimpan kontrak dan endpoint backend untuk daftar, penerbitan, dan penarikan undangan. Checkpoint ini mencakup aturan delegasi berdasarkan mandat aktif, batas waktu akses turunan, serta audit undangan.
- Panel Undangan Tim memakai daftar peran dan cakupan dari API. Pengundang dapat membuat tautan sekali pakai, menyalinnya, melihat status terbaru, serta mengonfirmasi penarikan undangan aktif. Tautan berada di memori halaman setelah terbit. Riwayat hanya memuat metadata.
- Aturan Git mengabaikan file environment, kredensial OAuth, VAPID private key, token, kunci privat, dan database lokal.

## File yang berubah

- `apps/office/src/invitation-panel.tsx`, `access-labels.ts`, `access-panel.tsx`, `main.tsx`, dan `styles.css`.
- `tests/unit/access.integration.test.ts` dan `tests/e2e/access.spec.ts`.
- `docs/API_CONTRACTS.md`, `PERMISSIONS.md`, `MODULE_REGISTRY.md`, `CHANGELOG.md`, dan `HANDOFF.md`.

## Migrasi terakhir

Migrasi `0009_delegated_invitations.sql` terpasang di D1 lokal persisten dan dipakai pada D1 sementara untuk pengujian. SQLite melaporkan `integrity_check=ok`, 0 pelanggaran foreign key, dan 6 aturan delegasi.

## Hasil pengujian

| Pemeriksaan | Hasil |
| --- | --- |
| `pnpm typecheck`, `pnpm lint`, `pnpm build` | Lulus pada checkpoint V0.3. |
| `pnpm exec vitest run tests/unit/access.integration.test.ts` | 5 lulus. Cakupan tes meliputi rantai penerbitan, penukaran sekali pakai, penolakan lintas event, duplikasi, kedaluwarsa, dan penarikan. |
| `PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/chromium pnpm test:e2e tests/e2e/access.spec.ts` | 6 lulus pada Chromium desktop dan emulasi Pixel 7 dengan JWT Access sintetis dan D1 lokal. |
| `pnpm db:migrate:local` | Migrasi `0009` berhasil terpasang. |
| Regresi V0.2 pada `84b7a3e` | 37 Vitest dan 20 Playwright lulus dengan Worker, D1 lokal, dan Google sintetis. |

Staging Cloudflare dan Cloudflare Access nyata masih memerlukan verifikasi. Penerbitan bagi ketua pelaksana dan ketua divisi memakai event atau divisi yang sudah ada. UI untuk membentuk event dan divisi mengikuti milestone pengelolaan event.

## Commit dan backup

Branch aktif `main` melacak `origin/main`. Checkpoint backend V0.3 adalah `48d2f21954345b5a5374e11a72bed1ff6e2d9e1f`. Jalankan `git log -1 --oneline` untuk SHA checkpoint UI. Checkpoint V0.2 adalah `84b7a3e`.

Backup lokal checkpoint `48d2f21` tersedia di direktori sibling `../ayn-office-backup/`. `ayn-office-source.zip` memuat snapshot source. `ayn-office-full.bundle` memuat branch `main` beserta riwayatnya dan dapat dipulihkan dengan `git clone ../ayn-office-backup/ayn-office-full.bundle`. `SHA256SUMS` memuat checksum kedua arsip.

## GitHub

Pemilik membuat repository privat [tilusolusindo-code/ayn-office](https://github.com/tilusolusindo-code/ayn-office) setelah kredensial integrasi menerima HTTP 403 saat membuat repository. Konektor kemudian mengonfirmasi visibilitas privat dan izin push. Checkpoint `48d2f21` berhasil dipush tanpa force. SHA lokal dan `refs/heads/main` di GitHub cocok saat diverifikasi dengan `git ls-remote`.

## Pekerjaan berikutnya

1. Lanjutkan V0.3 dengan perpanjangan dan pencabutan mandat aktif, kemudian pergantian jabatan, serah terima, dan notifikasi akses.
