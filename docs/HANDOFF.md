# Development Handoff

## Milestone aktif

V0.3 · notifikasi penugasan dan pengingat tenggat Team Office. V0.1 dan checkpoint V0.2 tersedia dalam riwayat branch `main`.

## Pekerjaan tersimpan

- V0.1 mencakup fondasi workspace, Worker, D1, autentikasi, otorisasi, dan PWA. Lihat [changelog](CHANGELOG.md) untuk perubahan per checkpoint.
- V0.2 tersimpan di `84b7a3e`. Agenda Executive dan PA, briefing dalam aplikasi, Google OAuth, sinkronisasi agenda dan Meet, serta rekonsiliasi perubahan Google tersedia sesuai cakupan yang tercatat di changelog.
- V0.3 menyimpan kontrak dan endpoint backend untuk daftar, penerbitan, dan penarikan undangan. Checkpoint ini mencakup aturan delegasi berdasarkan mandat aktif, batas waktu akses turunan, serta audit undangan.
- Panel Undangan Tim memakai daftar peran dan cakupan dari API. Pengundang dapat membuat tautan sekali pakai, menyalinnya, melihat status terbaru, serta mengonfirmasi penarikan undangan aktif. Tautan berada di memori halaman setelah terbit. Riwayat hanya memuat metadata.
- Pemberi mandat bisa memperpanjang mandat turunan langsung yang masih aktif sampai batas mandat induk. API mendeteksi perubahan tanggal dari sesi lain dan D1 menyimpan audit bersama perubahan.
- Pencabutan menutup satu cabang akses beserta undangan tertunda di cabang itu. Riwayat dan mandat independen, termasuk penugasan pengguna yang sama di event lain, tetap tersimpan dan berlaku sesuai masa penugasannya.
- Panel mandat mengizinkan pemberi mandat menawarkan jabatan turunan langsung ke email penerus. Saat penerus menerima tautan, D1 membuat mandat dengan cakupan dan tanggal akhir yang sama, mengalihkan mandat turunan aktif, mencabut mandat lama, serta mencatat hubungan keduanya di audit.
- Undangan dari jabatan lama yang masih menunggu berhenti berlaku setelah pengalihan. Perubahan tanggal akhir atau pencabutan mandat sebelum penerimaan menutup tawaran serah terima. Pengalihan jabatan pimpinan tetap mengikuti proses operator.
- Aktivasi, perpanjangan, serah terima, dan pencabutan mandat membuat notifikasi dalam transaksi audit D1 yang sama. Kotak masuk milik penerima memakai cursor dan menyimpan status baca lintas sesi. Saat mandat berakhir, server menyaring notifikasi yang masih menampilkan detail cakupannya.
- Direktori Team Office menampilkan anggota turunan langsung dengan email, peran, cakupan dan akhir mandat. Pemberi tugas memilih anggota dan tenggat yang berada dalam masa akses anggota.
- Penerima dapat memulai dan mengajukan tugas. Pemberi tugas dapat mengembalikan atau menyetujui hasil. Otorisasi mengevaluasi mandat yang dipilih, termasuk untuk pengguna dengan beberapa penugasan. Tugas dan riwayat versi tersimpan di D1.
- Kotak masuk terpadu menerima tugas baru, mulai dikerjakan, pengajuan pemeriksaan, pengembalian dan persetujuan dari audit tugas atomik. Penerima dapat menandai dibaca.
- Cron mengisi pengingat 24 jam dan keterlambatan untuk tugas terbuka, maksimal 50 masing-masing per eksekusi, idempoten per tugas/mandat. Pengingat tidak tampil lagi setelah pengajuan/persetujuan atau ketika mandat terkait berakhir. Detail tugas hanya terlihat setelah pemeriksaan hak akses terkini.
- Aturan Git mengabaikan file environment, kredensial OAuth, VAPID private key, token, kunci privat, dan database lokal.

## File yang berubah

- `database/migrations/0014_team_task_notifications.sql`, `apps/api/src/team/reminders.ts`, `apps/api/src/access/notification-repository.ts`, `apps/api/src/index.ts`.
- `packages/contracts/src/access-notifications.ts`, `apps/office/src/access-notifications.tsx`, tes integrasi akses dan browser, dokumen kontrak, basis data, izin, registry, notifikasi serta changelog.

## Migrasi terakhir

`0014_team_task_notifications.sql` terpasang bersama 13 migrasi sebelumnya pada D1 lokal di lingkungan chat. SQLite melaporkan `integrity_check=ok` dan 0 pelanggaran foreign key. Tidak ada migrasi database staging/production. Tidak ada replay audit historis; pengingat yang masih berlaku untuk tugas lama akan dibuat oleh Cron.

## Hasil pengujian

| Pemeriksaan | Hasil |
| --- | --- |
| `pnpm install --frozen-lockfile` | Lulus dengan lockfile asli. |
| `pnpm typecheck`, `pnpm lint`, `pnpm build` | Lulus. |
| `pnpm test` | 44 lulus pada 8 file. |
| `pnpm exec vitest run tests/unit/access.integration.test.ts` | 10 lulus; skenario Team Office mencakup notifikasi transisi, replay, pembacaan lintas sesi, isolasi, Cron paralel, tenggat, keterlambatan dan pencabutan. |
| `pnpm db:migrate:local` | Semua 14 migrasi sukses dan integritas diperiksa. |
| `PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/chromium pnpm test:e2e` | Tertunda: dev server awal gagal enumerasi antarmuka jaringan; inspector dinonaktifkan hanya untuk percobaan lokal dan konfigurasi dikembalikan. Dua tes HTTP lulus, 20 tes yang perlu browser gagal meluncurkan executable Chromium yang tidak terpasang. Skenario browser notifikasi telah ditambah dan perlu dijalankan kembali di lingkungan yang mendukung Chromium. |

Staging Cloudflare dan Cloudflare Access nyata belum diverifikasi. Checklist, komentar, lampiran, pengalihan tugas ke mandat lain dan engine persetujuan lintas modul masih tertunda. Web Push, VAPID, preferensi kategori dan jam tenang mengikuti V0.7. Tidak ada layanan berbayar, deployment atau pengiriman eksternal.

## Commit dan backup

Checkpoint dasar untuk sesi chat adalah `e753f6b` (Team Office). Source dimaterialisasi dari snapshot GitHub melalui konektor karena clone HTTPS membutuhkan autentikasi. Periksa commit terbaru repository untuk checkpoint notifikasi ini; gunakan riwayat GitHub sebagai sumber kebenaran. Checkpoint V0.2 adalah `84b7a3e`.

Backup lokal checkpoint `48d2f21` tersedia di direktori sibling `../ayn-office-backup/`. `ayn-office-source.zip` memuat snapshot source. `ayn-office-full.bundle` memuat branch `main` beserta riwayatnya dan dapat dipulihkan dengan `git clone ../ayn-office-backup/ayn-office-full.bundle`. `SHA256SUMS` memuat checksum kedua arsip.

## GitHub

Pemilik membuat repository privat [tilusolusindo-code/ayn-office](https://github.com/tilusolusindo-code/ayn-office) setelah kredensial integrasi menerima HTTP 403 saat membuat repository. Konektor kemudian mengonfirmasi visibilitas privat dan izin push. Checkpoint `48d2f21` berhasil dipush tanpa force. SHA lokal dan `refs/heads/main` di GitHub cocok saat diverifikasi dengan `git ls-remote`.

## Pekerjaan berikutnya

1. Jalankan regresi Playwright pada lingkungan Chromium yang berfungsi. Periksa fitur kotak masuk terpadu pada desktop dan mobile.
2. Lanjutkan satu submilestone V0.3 berikutnya: checklist tugas atau engine persetujuan administratif sesuai blueprint; catat progres dan jangan mengulang checkpoint ini.
3. Setelah V0.3 ditutup, lanjutkan V0.4 program, event dan struktur kepanitiaan administratif. Pertahankan batas otorisasi dan data sintetis.
