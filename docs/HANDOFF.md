# Development Handoff

## Milestone aktif

V0.2 · impor Google Calendar bertahap dan penghematan kuota. Pratinjau privat serta penyalinan agenda dengan konfirmasi tersedia lokal. Rekonsiliasi dua arah terhadap agenda yang sudah ditautkan atau disalin masih terbuka.

## Pekerjaan selesai

- Pull manual membaca maksimal 40 event Google per permintaan, menyimpan page token sampai halaman terakhir, lalu menyimpan sync token. Cursor 410 memulai epoch pratinjau baru. Pembersihan row epoch lama dibatasi 40 per halaman sukses. Membuka dan memaginasi pratinjau lokal tidak memanggil Google.
- Pemilik koneksi dengan mandat aktif dapat meninjau acara terjadwal yang memenuhi syarat. Event pribadi, rahasia, berulang, seharian dan event yang sudah dikelola AYN dikecualikan. Google cancellation menghapus pratinjau. Pemilihan kalender lain atau pemutusan grant membersihkan cache tersebut.
- Dengan persetujuan eksplisit, AYN menyalin judul dan waktu ke agenda bersama. ETag melindungi pilihan pratinjau dari perubahan. Mapping unik mencegah duplikasi, termasuk setelah pemindaian ulang atau reconnect. Salinan tidak otomatis dihapus ketika event Google dibatalkan dan tidak dapat dipublikasikan balik pada checkpoint ini.
- Google rate limit mengaktifkan cooldown D1 per grant untuk pull dan pengiriman Cron. Cron memakai ulang satu access token selama satu batch ketika aman. Edit catatan/lokasi pada agenda yang telah sinkron maju secara atomik tanpa request Google.
- Sinkronisasi keluar, Meet, dan briefing dari checkpoint sebelumnya tetap diuji.

## File yang berubah

- `apps/api/src/google/`, `apps/api/src/sync/`, kontrak Google di `packages/contracts/src/`.
- `apps/office/src/google-import.tsx`, panel Calendar dan agenda.
- `database/migrations/0006_google_calendar_incremental_import.sql` dan `0007_google_skip_local_only_updates.sql`.
- Tes integrasi impor dan kuota, fixture Google, alur browser serta dokumentasi API, izin, database, deployment, pengujian dan registry.

## Migrasi terakhir

`0007_google_skip_local_only_updates.sql` terpasang setelah `0006_google_calendar_incremental_import.sql` pada simulator D1. Migrasi 0006 menambah cursor, cache pratinjau, mapping impor dan cooldown. Migrasi 0007 menambah indeks mapping dan trigger untuk perubahan internal saja.

## Hasil pengujian

| Pemeriksaan | Hasil |
| --- | --- |
| `pnpm db:migrate:local` | Kedua migrasi terpasang di D1 lokal. Pemeriksaan integritas menghasilkan `ok` tanpa pelanggaran foreign key. |
| `pnpm typecheck`, `pnpm lint`, `pnpm build` | Lulus. |
| `pnpm test` | 34 lulus, termasuk pagination dan delta, 410, perubahan privat dan pembatalan, consent dan impor paralel, cooldown lintas pull/Cron, reuse token, serta edit lokal tanpa panggilan ke Google. |
| `PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/chromium pnpm test:e2e` | 20 lulus pada Chromium desktop dan emulasi Pixel 7 dengan Google sintetis dan D1 simulator. |

## Commit

`35bd256` menyimpan sinkronisasi keluar, Google Meet dan briefing. Gunakan `git log -1 --oneline` untuk commit checkpoint impor.

## Batasan dan blocker

- Koneksi Google nyata dan staging Cloudflare belum tersedia. Pengujian memakai data sintetis, tanpa provisioning atau aktivasi layanan berbayar.
- AYN belum menyatukan perubahan yang dibuat pada kedua sisi. Pengguna mengimpor salinan dengan konfirmasi. Pembatalan dan perubahan berikutnya memperbarui pratinjau, sementara salinan lokal tetap dikelola sendiri. Agenda seharian dan berulang belum didukung.
- GitHub pernah menolak pembuatan repo privat dengan HTTP 403. Perubahan ada di Git lokal. Miniflare kadang memakai nilai `Request.cf` bawaan setelah lookup gagal.

## Pekerjaan berikutnya

1. Tambahkan rekonsiliasi terarah untuk event yang sudah ditautkan dan salinan yang sudah dibuat. Gunakan state versi di kedua sisi, ETag, dan keputusan eksplisit saat perubahan bersaing. Pertahankan tes kuota serta isolasi data.
2. Uji OAuth, Calendar, Meet, Cron dan respons rate limit pada staging privat ketika kredensial dan otorisasi akun siap.
3. V0.3 menyediakan UI undangan berjenjang, perpanjangan, pencabutan mandat dan kejadian domain notifikasi. V0.7 menambah Web Push per perangkat, quiet hours, deduplikasi dan deep link privat.
