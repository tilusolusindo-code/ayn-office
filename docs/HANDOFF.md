# Development Handoff

## Milestone aktif

V0.3 · checklist tugas Team Office (implementasi dan regresi lokal selesai; regresi browser tertunda). V0.1 dan checkpoint V0.2 tersedia dalam riwayat branch `main`.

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
- Checklist tugas: pengelola langsung dapat menambah dan menghapus maksimal 20 item aktif saat tugas terbuka. Penerima mencentang atau membuka kembali item saat tugas dikerjakan. Progres n/m tersedia di kedua sisi, dan pengajuan ditolak server bila ada item belum selesai. Semua perubahan memakai version tugas yang sama, dicatat atomik di audit checklist, dan tidak menerbitkan notifikasi status baru. Item terhapus tetap tersimpan sebagai riwayat. Pengelola masih dapat membaca riwayat pada tugas anggota yang aksesnya dicabut, tetapi tidak dapat mengubahnya.
- Aturan Git mengabaikan file environment, kredensial OAuth, VAPID private key, token, kunci privat, dan database lokal.

## File yang berubah pada checkpoint ini

- `database/migrations/0015_team_task_checklists.sql`, modul `apps/api/src/team/checklist-repository.ts`, `scope.ts`, repository dan routes Team Office.
- Kontrak `packages/contracts/src/team.ts`, komponen `apps/office/src/team-checklist.tsx` dan integrasi panel tugas.
- Skenario integrasi serta browser Team Office, kontrak API, izin, registry, basis data, testing, changelog dan handoff.

## Migrasi terakhir

`0015_team_task_checklists.sql` diterapkan melalui `cf` lokal setelah 14 migrasi sebelumnya. Database lokal memiliki 15 migrasi terpasang, `integrity_check=ok` dan 0 pelanggaran foreign key. Tidak ada migrasi staging/production atau backfill.

## Hasil pengujian

| Pemeriksaan | Hasil |
| --- | --- |
| `pnpm install --frozen-lockfile` (resolusi lockfile asli) | Lulus; dependency telah tersedia, tidak ada perubahan lockfile. |
| `pnpm typecheck`, `pnpm lint`, `pnpm build` | Lulus. |
| `pnpm test` | 45 lulus pada 8 file. |
| `pnpm exec vitest run tests/unit/access.integration.test.ts` | 11 lulus; checklist mencakup role, CSRF, scope lintas workspace dan dua mandat satu pengguna, batas item, perubahan paralel, versi basi, pengajuan, persetujuan, pencabutan, persistensi lintas sesi, serta kaitan audit dan notifikasi. |
| `pnpm db:migrate:local` | Migrasi ke-15 lulus; integritas dan foreign key diperiksa. |
| `PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/chromium pnpm test:e2e` | Dev server gagal enumerasi antarmuka jaringan. Percobaan ulang dengan inspector dinonaktifkan sementara berhasil menjalankan 2 tes HTTP; 20 tes browser gagal meluncurkan Chromium karena binary tidak tersedia. Konfigurasi dipulihkan. `pnpm exec playwright install chromium` gagal unduh HTTP 403. Skenario checklist pada desktop dan mobile perlu diverifikasi ulang. |

Staging Cloudflare dan Cloudflare Access nyata belum diverifikasi. Komentar, lampiran, pengalihan tugas ke mandat lain dan engine persetujuan lintas modul masih tertunda. Web Push, VAPID, preferensi kategori dan jam tenang mengikuti V0.7. Tidak ada layanan berbayar, provisioning, deployment atau pengiriman eksternal.

## Commit dan backup

Checkpoint dasar sesi ini adalah `6f4c5ef` (notifikasi dan tenggat). Clone HTTPS terkendala sertifikat di lingkungan chat; salinan lokal diverifikasi terhadap 127 hash blob pada tree GitHub, tanpa perbedaan. Checkpoint checklist memakai commit induk asli melalui konektor GitHub. Periksa HEAD `main` sebagai sumber kebenaran. Checkpoint V0.2 adalah `84b7a3e`.

Pada sesi sebelumnya, backup lokal checkpoint `48d2f21` dicatat tersedia di direktori sibling `../ayn-office-backup/`. `ayn-office-source.zip` memuat snapshot source. `ayn-office-full.bundle` memuat branch `main` beserta riwayatnya dan dapat dipulihkan dengan `git clone ../ayn-office-backup/ayn-office-full.bundle`. `SHA256SUMS` memuat checksum kedua arsip.

## GitHub

Pemilik membuat repository privat [tilusolusindo-code/ayn-office](https://github.com/tilusolusindo-code/ayn-office) setelah kredensial integrasi menerima HTTP 403 saat membuat repository. Konektor kemudian mengonfirmasi visibilitas privat dan izin push. Checkpoint `48d2f21` berhasil dipush tanpa force. SHA lokal dan `refs/heads/main` di GitHub cocok saat diverifikasi dengan `git ls-remote`.

## Pekerjaan berikutnya

1. Jalankan regresi Playwright pada lingkungan Chromium yang berfungsi. Periksa checklist tugas dan kotak masuk terpadu pada desktop dan mobile.
2. Lanjutkan satu submilestone V0.3 berikutnya: engine persetujuan administratif sesuai blueprint atau komentar tugas; pertahankan versi checklist, audit, dan batas mandat. Jangan mengulang checkpoint ini.
3. Setelah V0.3 ditutup, lanjutkan V0.4 program, event dan struktur kepanitiaan administratif. Pertahankan batas otorisasi dan data sintetis.
