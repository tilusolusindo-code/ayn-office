# Development Handoff

## Milestone aktif

V0.3 · checkpoint backend undangan berjenjang sudah tersimpan di GitHub. V0.1 dan checkpoint V0.2 tersedia dalam riwayat branch `main`.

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

Branch aktif `main` melacak `origin/main`. Checkpoint implementasi V0.3 adalah `48d2f21954345b5a5374e11a72bed1ff6e2d9e1f`. Checkpoint V0.2 adalah `84b7a3e`.

Backup lokal checkpoint `48d2f21` tersedia di direktori sibling `../ayn-office-backup/`. `ayn-office-source.zip` memuat snapshot source. `ayn-office-full.bundle` memuat branch `main` beserta riwayatnya dan dapat dipulihkan dengan `git clone ../ayn-office-backup/ayn-office-full.bundle`. `SHA256SUMS` memuat checksum kedua arsip.

## GitHub

Pemilik membuat repository privat [tilusolusindo-code/ayn-office](https://github.com/tilusolusindo-code/ayn-office) setelah kredensial integrasi menerima HTTP 403 saat membuat repository. Konektor kemudian mengonfirmasi visibilitas privat dan izin push. Checkpoint `48d2f21` berhasil dipush tanpa force. SHA lokal dan `refs/heads/main` di GitHub cocok saat diverifikasi dengan `git ls-remote`.

## Pekerjaan berikutnya

1. Lanjutkan V0.3 dengan UI dan tes undangan berjenjang, kemudian perpanjangan, pencabutan mandat, dan notifikasi akses.
