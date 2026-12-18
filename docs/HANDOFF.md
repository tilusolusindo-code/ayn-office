# Development Handoff

## Milestone aktif

V0.3 · pengalihan penugasan Team Office (implementasi dan regresi lokal selesai; regresi browser tertunda). V0.1 dan checkpoint V0.2 tersedia dalam riwayat branch `main`.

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
- Pengalihan tugas: pengelola langsung aktif dapat memindahkan tugas belum selesai ke anggota langsung yang berbeda identitas, jabatan dan workspace/event/divisi persis sama dengan mandat aktif. Tugas yang tertahan karena anggota kedaluwarsa/dicabut dapat dipulihkan oleh pengelola yang masih berwenang. Pilihan calon dipaginasi, tenggat baru wajib berada dalam masa mandat, alasan wajib, dan pengalihan meminta konfirmasi eksplisit. ID, checklist/progres dan riwayat komentar tetap melekat pada tugas; status kembali ditugaskan, akses lama ditutup. Version/generasi naik satu; audit dan notifikasi penerima baru atomik, reminder deduplikasi per generasi dan komentar basi ditolak. Alasan tersimpan dalam audit internal, tidak masuk inbox. Tidak ada notifikasi detail bagi penerima lama.
- Aturan Git mengabaikan file environment, kredensial OAuth, VAPID private key, token, kunci privat, dan database lokal.

## File yang berubah pada checkpoint ini

- `database/migrations/0018_team_task_transfers.sql`, repository pengalihan, routes dan komposisi Team Office.
- Kontrak Team Office dan notifikasi, UI pengalihan dan konfirmasi, penguncian generasi komentar, reminder Cron.
- Skenario integrasi pengalihan dan upgrade D1, browser dan smoke HTTP, dokumentasi API, basis data, izin, registry, notifikasi, testing, changelog dan handoff.

## Migrasi terakhir

`0018_team_task_transfers.sql` diterapkan via `cf` lokal. Database memiliki 18 migrasi, `integrity_check=ok` dan 0 pelanggaran foreign key. Tes upgrade memakai skema 17 migrasi dengan data sintetis lama dan memeriksa preservasi ID, read state notifikasi/komentar dan integritas. Migrasi merekonstruksi tabel notifikasi tugas; uji waktu/kuota data staging sebelum production. Tidak ada migrasi staging/production, provisioning atau layanan eksternal. Tab klien lama perlu reload karena POST komentar kini memerlukan generasi penugasan.

## Hasil pengujian

| Pemeriksaan | Hasil |
| --- | --- |
| `pnpm install --frozen-lockfile` | Lulus; lockfile tetap. |
| `pnpm typecheck`, `pnpm lint`, `pnpm build` | Lulus. |
| `pnpm test` | 55 lulus pada 9 file. |
| `pnpm exec vitest run tests/unit/team-transfer.integration.test.ts` | 4 lulus; cakupan, deadline, sumber kedaluwarsa, konkurensi, generasi notifikasi, riwayat komentar/checklist, serta upgrade dari 17 migrasi. |
| `pnpm db:migrate:local` | Migrasi ke-18 lulus; integritas dan foreign key diperiksa. |
| `PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/chromium pnpm test:e2e --workers=1` | Inspector dinonaktifkan sementara karena enumerasi network interface yang diketahui. Empat tes HTTP lulus; 22 tes browser gagal meluncurkan binary Chromium yang tidak tersedia. Konfigurasi dikembalikan. Regresi UI desktop/mobile termasuk alur pengalihan masih tertunda. |

Staging Cloudflare dan Cloudflare Access nyata belum diverifikasi. Engine persetujuan administratif lokal; adapter program, keuangan, sekretariat dan CMS menunggu modul sumber dan kebijakan domain. Lampiran tugas masih tertunda. Web Push, VAPID, preferensi kategori dan jam tenang mengikuti V0.7. Tidak ada layanan berbayar, provisioning, deployment atau pengiriman eksternal.

## Commit dan backup

Checkpoint komentar tugas `12605c7` terverifikasi di `main` (51 tes lokal, 17 migrasi), dengan tree lokal sama seperti tree GitHub sebelum pengembangan pengalihan. Clone HTTPS di sesi sebelumnya terkendala sertifikat; checkpoint pengalihan memakai commit induk asli melalui konektor GitHub. Periksa HEAD `main` sebagai sumber kebenaran. Checkpoint V0.2 adalah `84b7a3e`.

Pada sesi sebelumnya, backup lokal checkpoint `48d2f21` dicatat tersedia di direktori sibling `../ayn-office-backup/`. `ayn-office-source.zip` memuat snapshot source. `ayn-office-full.bundle` memuat branch `main` beserta riwayatnya dan dapat dipulihkan dengan `git clone ../ayn-office-backup/ayn-office-full.bundle`. `SHA256SUMS` memuat checksum kedua arsip.

## GitHub

Pemilik membuat repository privat [tilusolusindo-code/ayn-office](https://github.com/tilusolusindo-code/ayn-office) setelah kredensial integrasi menerima HTTP 403 saat membuat repository. Konektor kemudian mengonfirmasi visibilitas privat dan izin push. Checkpoint `48d2f21` berhasil dipush tanpa force. SHA lokal dan `refs/heads/main` di GitHub cocok saat diverifikasi dengan `git ls-remote`.

## Pekerjaan berikutnya

1. Jalankan regresi Playwright pada lingkungan Chromium yang berfungsi. Periksa checklist, komentar, pengalihan, persetujuan dan kotak masuk terpadu pada desktop dan mobile.
2. Lanjutkan satu submilestone V0.3 berikutnya: lampiran tugas privat berbasis mandat. Gunakan penyimpanan lokal/simulator Cloudflare dengan batas ukuran/jenis file, metadata, audit upload dan download terotorisasi. Jangan membuat bucket nyata atau mengaktifkan layanan berbayar tanpa persetujuan. Pertahankan pemisahan persetujuan administratif dan generasi penugasan. Jangan mengulang checkpoint ini.
3. Setelah V0.3 ditutup, lanjutkan V0.4 program, event dan struktur kepanitiaan administratif. Pertahankan batas otorisasi dan data sintetis.
