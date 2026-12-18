# Development Handoff

## Milestone aktif

V0.3 · undangan berjenjang. Implementasi dijeda pada checkpoint backend untuk mengamankan source ke GitHub. V0.1 dan checkpoint V0.2 tetap tersedia dalam riwayat branch `main`.

## Pekerjaan tersimpan

- V0.1 mencakup fondasi workspace, Worker, D1, autentikasi, otorisasi, dan PWA. Lihat [changelog](CHANGELOG.md) untuk perubahan per checkpoint.
- V0.2 tersimpan di `84b7a3e`. Agenda Executive dan PA, Web Push, briefing, Google OAuth, sinkronisasi agenda dan Meet, serta rekonsiliasi perubahan Google sudah tersedia sesuai cakupan yang tercatat di changelog.
- V0.3 menyimpan kontrak dan endpoint backend untuk daftar, penerbitan, dan penarikan undangan. Checkpoint ini mencakup aturan delegasi berdasarkan mandat aktif, batas waktu akses turunan, serta audit undangan.
- Aturan Git mengabaikan file environment, kredensial OAuth, VAPID private key, token, kunci privat, dan database lokal.

## File yang berubah

- `apps/api/src/access/delegation-repository.ts`, `apps/api/src/access/delegation-routes.ts`, dan `apps/api/src/index.ts`.
- `packages/contracts/src/delegation.ts` dan `packages/contracts/src/index.ts`.
- `database/migrations/0009_delegated_invitations.sql`.
- `.gitignore` dan `docs/HANDOFF.md`.

## Migrasi terakhir

Migrasi dalam source adalah `0009_delegated_invitations.sql`. Lingkungan D1 sementara untuk tes integrasi menerapkan migrasi ini. D1 lokal persisten terakhir tercatat pada `0008_google_agenda_reconciliation.sql`, dengan pemeriksaan integritas SQLite `ok` dan tanpa pelanggaran foreign key di checkpoint V0.2.

## Hasil pengujian

| Pemeriksaan | Hasil |
| --- | --- |
| `pnpm typecheck`, `pnpm lint`, `pnpm build` | Lulus pada checkpoint V0.3. |
| `pnpm exec vitest run tests/unit/access.integration.test.ts` | 3 lulus pada checkpoint V0.3. Miniflare membutuhkan akses loopback untuk tes D1 lokal. |
| Regresi V0.2 pada `84b7a3e` | 37 Vitest dan 20 Playwright lulus dengan Worker, D1 lokal, dan Google sintetis. |

UI dan tes khusus alur undangan berjenjang V0.3 masih tertunda. Staging Cloudflare dan koneksi Google nyata masih memerlukan verifikasi.

## Commit dan backup

Branch aktif `main`. Jalankan `git log -1 --oneline` untuk mendapatkan SHA checkpoint ini. Commit implementasi sebelumnya adalah `84b7a3e`.

Backup lokal tersedia di direktori sibling `../ayn-office-backup/`. `ayn-office-source.zip` memuat snapshot source. `ayn-office-full.bundle` memuat branch `main` beserta riwayatnya dan dapat dipulihkan dengan `git clone ../ayn-office-backup/ayn-office-full.bundle`. `SHA256SUMS` memuat checksum kedua arsip.

## Blocker GitHub

Kredensial integrasi sebelumnya menerima HTTP 403 `Resource not accessible by integration` saat membuat repository. Pemeriksaan ulang mengonfirmasi akun `tilusolusindo-code`. Instalasi Codex Connector melaporkan akses ke semua repository akun, tetapi pencarian `tilusolusindo-code/ayn-office` melalui kredensial yang tersedia belum menemukan repository. Pada checkpoint ini `origin` belum disetel dan push belum terverifikasi.

## Pekerjaan berikutnya

1. Setelah pemilik membuat repository privat kosong `tilusolusindo-code/ayn-office` dan konektor dapat mengaksesnya, verifikasi visibilitas, tambahkan `origin`, push `main` tanpa force, lalu cocokkan SHA lokal dengan `refs/heads/main` di GitHub.
2. Setelah push terverifikasi, lanjutkan V0.3 dengan UI dan tes undangan berjenjang, kemudian perpanjangan, pencabutan mandat, dan notifikasi akses.
