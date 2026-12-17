# Development Handoff

## Milestone aktif

V0.2 · rekonsiliasi agenda Google dan AYN dengan keputusan eksplisit. Versi lokal dan perubahan Google kini dapat dibandingkan pada panel impor untuk agenda tertaut maupun salinan. Tahap lokal berikutnya dapat beralih ke V0.3, dengan verifikasi staging V0.2 tetap terbuka.

## Pekerjaan selesai

- Pull Google yang sudah ada sekarang membuat usulan perubahan judul, waktu dan pembatalan untuk agenda tertaut serta agenda yang disalin, tanpa panggilan per event. Pratinjau tetap dilindungi pemilik koneksi, workspace, generasi akun dan epoch cursor.
- Versi AYN serta revisi Google diperiksa saat keputusan. Peninjauan yang sudah basi, sesi di luar cakupan dan keputusan replay ditolak. Tampilan dan penerapan memakai D1 lokal.
- **Terapkan versi Google** mencatat audit dan memperbarui agenda AYN. Catatan serta lokasi lokal tetap tersimpan. Versi event tertaut ditandai sudah diterima sehingga Cron tidak memantulkan perubahan itu kembali ke Google. Perubahan AYN berikutnya tetap dilindungi fingerprint dan ETag.
- **Pertahankan AYN** mencatat keputusan tanpa menulis ke kalender Google. Event tertaut yang belum selaras tetap dijeda. Usulan yang berubah menjadi privat atau usang akibat reset 410 segera tidak ditampilkan.
- Impor bertahap, cooldown kuota, reuse token per batch, sinkronisasi keluar, Google Meet, briefing dan PWA tetap diuji.

## File yang berubah

- `apps/api/src/google/` dan `apps/api/src/sync/` menangani pemetaan, staging dan keputusan, fingerprint, serta perlindungan pengiriman.
- `apps/office/src/google-import.tsx`, status agenda Google, dan kontrak `packages/contracts/src/google-calendar.ts`.
- `database/migrations/0008_google_agenda_reconciliation.sql`, tes integrasi rekonsiliasi dan alur browser, README dan dokumen terkait.

## Migrasi terakhir

`0008_google_agenda_reconciliation.sql` terpasang di D1 lokal setelah `0007_google_skip_local_only_updates.sql`. Migrasi menambah usulan berbasis epoch, audit keputusan, fingerprint yang diterima serta penanda jeda. Pemeriksaan integritas SQLite menghasilkan `ok` tanpa pelanggaran foreign key.

## Hasil pengujian

| Pemeriksaan | Hasil |
| --- | --- |
| `pnpm db:migrate:local` | Migrasi rekonsiliasi terpasang. |
| `pnpm typecheck`, `pnpm lint`, `pnpm build` | Lulus. |
| `pnpm test` | 37 lulus, termasuk benturan versi, pembatalan salinan, replay, epoch 410, serta keberlanjutan pengiriman setelah versi Google diterima. |
| `PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/chromium pnpm test:e2e` | 20 lulus pada Chromium desktop dan emulasi Pixel 7 dengan Worker, D1 lokal, dan Google sintetis. |

## Commit

`8880ba5` menyimpan checkpoint impor dan kuota. Gunakan `git log -1 --oneline` untuk commit rekonsiliasi.

## Batasan dan blocker

- Koneksi Google nyata dan staging Cloudflare belum terkonfigurasi. Pengujian menggunakan akun sintetis dan D1 lokal. Tidak ada provisioning atau aktivasi layanan berbayar.
- Perubahan masuk ditemukan melalui pull manual. Pilihan mempertahankan AYN tidak menimpa versi Google, dan kasus agenda seharian/berulang belum tersedia.
- GitHub pernah menolak repository privat dengan HTTP 403. Perubahan tersimpan di Git lokal. Miniflare dapat memakai nilai `Request.cf` bawaan ketika metadata jaringan tidak tersedia.

## Pekerjaan berikutnya

1. V0.3 melanjutkan UI undangan berjenjang, perpanjangan, pencabutan mandat dan kejadian domain notifikasi. Backend otorisasi tetap memeriksa workspace, scope dan masa berlaku.
2. Saat staging privat serta kredensial resmi tersedia, verifikasi Access, OAuth, Calendar, Meet, Cron, dan respons rate limit dengan akun sintetis.
3. Bila alur kalender memerlukannya, tambah persetujuan khusus dengan ETag untuk mengirim versi AYN saat konflik, serta dukungan event seharian/berulang dan penarikan otomatis dengan kuota terbatas.
