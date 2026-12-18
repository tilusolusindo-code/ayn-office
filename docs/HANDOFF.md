# Development Handoff

## Milestone aktif

V0.3 · komentar tugas Team Office (implementasi dan regresi lokal selesai; regresi browser tertunda). V0.1 dan checkpoint V0.2 tersedia dalam riwayat branch `main`.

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
- Persetujuan administratif mandiri: pengaju aktif mengirim judul/rincian ke atasan langsung asli yang ditentukan server; tidak dapat memilih reviewer, menyetujui sendiri, atau mengajukan dari mandat pimpinan tanpa atasan. Pemeriksa menyetujui/menolak (alasan wajib untuk tolak), pengaju dapat menarik pengajuan yang tertunda. Keputusan final, dilindungi versi dan audit atomik. Kotak masuk terpadu menghasilkan notifikasi pengajuan, penarikan, persetujuan dan penolakan. Hubungan mandat diperiksa ulang; pengajuan tidak dialihkan saat serah terima, pengaju aktif masih dapat menarik permintaan lama dan membuat yang baru. Tidak ada eksekusi pembayaran, publikasi atau operasi modul lain.
- Komentar tugas tersedia sebagai thread append-only per tugas, dimuat saat dibuka dan dipaginasi 20 komentar. Penerima dan pengelola langsung membaca sesuai hak tugas; append baru hanya saat penugasan efektif dan tugas belum selesai. Server menetapkan pengarang dari mandat. UUID dan payload identik aman diulang, audit serta notifikasi untuk peserta lain atomik, tanpa menaikkan version tugas atau mengirim teks komentar di notifikasi. Riwayat dapat dibaca pengelola penerus yang berwenang atas tugas, tetapi notifikasi lama tidak dialihkan; pihak yang dicabut tidak memiliki akses. Belum ada edit/hapus/lampiran.
- Aturan Git mengabaikan file environment, kredensial OAuth, VAPID private key, token, kunci privat, dan database lokal.

## File yang berubah pada checkpoint ini

- `database/migrations/0017_team_task_comments.sql`, repository komentar, routes dan komposisi Team Office.
- Kontrak Team Office dan notifikasi, UI thread komentar dan integrasi panel tugas, kotak masuk.
- Skenario integrasi/browser dan smoke HTTP, dokumentasi API, basis data, izin, registry, notifikasi, testing, changelog dan handoff.

## Migrasi terakhir

`0017_team_task_comments.sql` diterapkan via `cf` lokal. Database memiliki 17 migrasi, `integrity_check=ok` dan 0 pelanggaran foreign key. Tidak ada migrasi staging/production, backfill atau layanan eksternal.

## Hasil pengujian

| Pemeriksaan | Hasil |
| --- | --- |
| `pnpm install --frozen-lockfile` | Lulus; lockfile tetap. |
| `pnpm typecheck`, `pnpm lint`, `pnpm build` | Lulus. |
| `pnpm test` | 51 lulus pada 8 file. |
| `pnpm exec vitest run tests/unit/access.integration.test.ts` | 17 lulus; komentar meliputi isolasi, CSRF, replay, audit, notifikasi, paging, serah terima, pencabutan dan kedaluwarsa. Regresi akhir juga menguji perlombaan append dengan penyelesaian tugas. |
| `pnpm db:migrate:local` | Migrasi ke-17 lulus; integritas dan foreign key diperiksa. |
| `PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/chromium pnpm test:e2e --workers=1` | Inspector dinonaktifkan sementara karena enumerasi network interface yang diketahui. Empat tes HTTP lulus, termasuk penolakan tanpa sesi pada endpoint komentar/persetujuan. 20 tes browser gagal meluncurkan binary Chromium yang tidak tersedia; konfigurasi dikembalikan. Instalasi Chromium pada sesi sebelumnya ditolak HTTP 403. Regresi UI desktop/mobile masih tertunda. |

Staging Cloudflare dan Cloudflare Access nyata belum diverifikasi. Engine persetujuan tersedia untuk administrasi umum; adapter ke program, keuangan, sekretariat dan CMS menunggu modul sumber serta kebijakan domain. Lampiran dan pengalihan penugasan masih tertunda. Web Push, VAPID, preferensi kategori dan jam tenang mengikuti V0.7. Tidak ada layanan berbayar, provisioning, deployment atau pengiriman eksternal.

## Commit dan backup

Checkpoint engine persetujuan administratif `2e0d9ee` sudah diverifikasi di `main` (48 tes lokal, 16 migrasi). Tree lokal sama dengan tree GitHub sebelum pengembangan komentar. Clone HTTPS di sesi sebelumnya terkendala sertifikat; checkpoint komentar memakai commit induk asli melalui konektor GitHub. Periksa HEAD `main` sebagai sumber kebenaran. Checkpoint V0.2 adalah `84b7a3e`.

Pada sesi sebelumnya, backup lokal checkpoint `48d2f21` dicatat tersedia di direktori sibling `../ayn-office-backup/`. `ayn-office-source.zip` memuat snapshot source. `ayn-office-full.bundle` memuat branch `main` beserta riwayatnya dan dapat dipulihkan dengan `git clone ../ayn-office-backup/ayn-office-full.bundle`. `SHA256SUMS` memuat checksum kedua arsip.

## GitHub

Pemilik membuat repository privat [tilusolusindo-code/ayn-office](https://github.com/tilusolusindo-code/ayn-office) setelah kredensial integrasi menerima HTTP 403 saat membuat repository. Konektor kemudian mengonfirmasi visibilitas privat dan izin push. Checkpoint `48d2f21` berhasil dipush tanpa force. SHA lokal dan `refs/heads/main` di GitHub cocok saat diverifikasi dengan `git ls-remote`.

## Pekerjaan berikutnya

1. Jalankan regresi Playwright pada lingkungan Chromium yang berfungsi. Periksa checklist, komentar, persetujuan dan kotak masuk terpadu pada desktop dan mobile.
2. Lanjutkan satu submilestone V0.3 berikutnya: pengalihan tugas ke mandat anggota aktif yang sah, dengan keputusan eksplisit tentang riwayat komentar/checklist dan notifikasi. Lampiran menyusul; gunakan penyimpanan lokal/simulator dan jangan provisioning berbayar. Pertahankan pemisahan persetujuan administratif. Jangan mengulang checkpoint ini.
3. Setelah V0.3 ditutup, lanjutkan V0.4 program, event dan struktur kepanitiaan administratif. Pertahankan batas otorisasi dan data sintetis.
