# Development Handoff

## Milestone aktif

V0.3 · serah terima jabatan turunan langsung. V0.1 dan checkpoint V0.2 tersedia dalam riwayat branch `main`.

## Pekerjaan tersimpan

- V0.1 mencakup fondasi workspace, Worker, D1, autentikasi, otorisasi, dan PWA. Lihat [changelog](CHANGELOG.md) untuk perubahan per checkpoint.
- V0.2 tersimpan di `84b7a3e`. Agenda Executive dan PA, Web Push, briefing, Google OAuth, sinkronisasi agenda dan Meet, serta rekonsiliasi perubahan Google sudah tersedia sesuai cakupan yang tercatat di changelog.
- V0.3 menyimpan kontrak dan endpoint backend untuk daftar, penerbitan, dan penarikan undangan. Checkpoint ini mencakup aturan delegasi berdasarkan mandat aktif, batas waktu akses turunan, serta audit undangan.
- Panel Undangan Tim memakai daftar peran dan cakupan dari API. Pengundang dapat membuat tautan sekali pakai, menyalinnya, melihat status terbaru, serta mengonfirmasi penarikan undangan aktif. Tautan berada di memori halaman setelah terbit. Riwayat hanya memuat metadata.
- Pemberi mandat bisa memperpanjang mandat turunan langsung yang masih aktif sampai batas mandat induk. API mendeteksi perubahan tanggal dari sesi lain dan D1 menyimpan audit bersama perubahan.
- Pencabutan menutup satu cabang akses beserta undangan tertunda di cabang itu. Riwayat dan mandat independen, termasuk penugasan pengguna yang sama di event lain, tetap tersimpan dan berlaku sesuai masa penugasannya.
- Panel mandat mengizinkan pemberi mandat menawarkan jabatan turunan langsung ke email penerus. Saat penerus menerima tautan, D1 membuat mandat dengan cakupan dan tanggal akhir yang sama, mengalihkan mandat turunan aktif, mencabut mandat lama, serta mencatat hubungan keduanya di audit.
- Undangan dari jabatan lama yang masih menunggu berhenti berlaku setelah pengalihan. Perubahan tanggal akhir atau pencabutan mandat sebelum penerimaan menutup tawaran serah terima. Pengalihan jabatan pimpinan tetap mengikuti proses operator.
- Aturan Git mengabaikan file environment, kredensial OAuth, VAPID private key, token, kunci privat, dan database lokal.

## File yang berubah

- `apps/api/src/access/delegation-repository.ts`, `delegation-routes.ts`, dan `packages/contracts/src/delegation.ts`.
- `apps/office/src/mandate-panel.tsx`, `invitation-panel.tsx`, dan `styles.css`.
- `database/migrations/0011_mandate_handover.sql`.
- `tests/unit/access.integration.test.ts` dan `tests/e2e/access.spec.ts`.
- `docs/API_CONTRACTS.md`, `DATABASE.md`, `PERMISSIONS.md`, `MODULE_REGISTRY.md`, `CHANGELOG.md`, dan `HANDOFF.md`.

## Migrasi terakhir

Migrasi `0011_mandate_handover.sql` terpasang di D1 lokal dan dipakai pada D1 sementara untuk pengujian serah terima. SQLite melaporkan `integrity_check=ok` dan 0 pelanggaran foreign key.

## Hasil pengujian

| Pemeriksaan | Hasil |
| --- | --- |
| `pnpm typecheck`, `pnpm lint`, `pnpm build` | Lulus pada checkpoint V0.3. |
| `pnpm test` | 41 lulus pada 8 file. |
| `pnpm exec vitest run tests/unit/access.integration.test.ts` | 7 lulus, termasuk penukaran serentak, penolakan penerima lain, tawaran kedaluwarsa karena perpanjangan, keberlanjutan tim, dan isolasi event. |
| `PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/chromium pnpm test:e2e tests/e2e/access.spec.ts` | 6 lulus pada Chromium desktop dan emulasi Pixel 7. Alur memakai sesi pengundang, pejabat lama, dan penerus yang berbeda dengan JWT Access sintetis dan D1 lokal. |
| `pnpm db:migrate:local` | Migrasi `0011` berhasil terpasang. |
| Regresi V0.2 pada `84b7a3e` | 37 Vitest dan 20 Playwright lulus dengan Worker, D1 lokal, dan Google sintetis. |

Staging Cloudflare dan Cloudflare Access nyata masih memerlukan verifikasi. Penerbitan bagi ketua pelaksana dan ketua divisi memakai event atau divisi yang sudah ada. UI untuk membentuk event dan divisi mengikuti milestone pengelolaan event.

## Commit dan backup

Branch aktif `main` melacak `origin/main`. Checkpoint perpanjangan dan pencabutan sebelumnya adalah `fcfe781`. Jalankan `git log -1 --oneline` untuk SHA checkpoint serah terima. Checkpoint V0.2 adalah `84b7a3e`.

Backup lokal checkpoint `48d2f21` tersedia di direktori sibling `../ayn-office-backup/`. `ayn-office-source.zip` memuat snapshot source. `ayn-office-full.bundle` memuat branch `main` beserta riwayatnya dan dapat dipulihkan dengan `git clone ../ayn-office-backup/ayn-office-full.bundle`. `SHA256SUMS` memuat checksum kedua arsip.

## GitHub

Pemilik membuat repository privat [tilusolusindo-code/ayn-office](https://github.com/tilusolusindo-code/ayn-office) setelah kredensial integrasi menerima HTTP 403 saat membuat repository. Konektor kemudian mengonfirmasi visibilitas privat dan izin push. Checkpoint `48d2f21` berhasil dipush tanpa force. SHA lokal dan `refs/heads/main` di GitHub cocok saat diverifikasi dengan `git ls-remote`.

## Pekerjaan berikutnya

1. Lanjutkan V0.3 dengan notifikasi perubahan akses dan pengujian penutupan milestone.
