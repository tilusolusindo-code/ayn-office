# Development Handoff

## Milestone aktif

V0.3 · lampiran privat Team Office (cakupan fitur lokal milestone selesai; regresi browser dan staging tertunda). V0.1 dan checkpoint V0.2 tersedia dalam riwayat branch `main`.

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
- Komentar tugas tersedia sebagai thread append-only per tugas, dimuat saat dibuka dan dipaginasi 20 komentar. Penerima dan pengelola langsung membaca sesuai hak tugas; append baru hanya saat penugasan efektif dan tugas belum selesai. Server menetapkan pengarang dari mandat. UUID dan payload identik aman diulang, audit serta notifikasi untuk peserta lain atomik, tanpa menaikkan version tugas atau mengirim teks komentar di notifikasi. Riwayat dapat dibaca pengelola penerus yang berwenang atas tugas, tetapi notifikasi lama tidak dialihkan; pihak yang dicabut tidak memiliki akses. Belum ada edit/hapus komentar; lampiran tersedia terpisah pada tugas.
- Pengalihan tugas: pengelola langsung aktif dapat memindahkan tugas belum selesai ke anggota langsung yang berbeda identitas, jabatan dan workspace/event/divisi persis sama dengan mandat aktif. Tugas yang tertahan karena anggota kedaluwarsa/dicabut dapat dipulihkan oleh pengelola yang masih berwenang. Pilihan calon dipaginasi, tenggat baru wajib berada dalam masa mandat, alasan wajib, dan pengalihan meminta konfirmasi eksplisit. ID, checklist/progres, riwayat komentar dan lampiran tetap melekat pada tugas; status kembali ditugaskan, akses lama ditutup. Version/generasi naik satu; audit dan notifikasi penerima baru atomik, reminder deduplikasi per generasi dan komentar basi ditolak. Alasan tersimpan dalam audit internal, tidak masuk inbox. Tidak ada notifikasi detail bagi penerima lama.
- Lampiran privat per tugas memakai R2 simulator Cloudflare dan metadata D1. Penerima serta pengelola langsung aktif dapat unggah maksimal 10 file (5 MiB/file; PDF, PNG, JPEG, TXT dengan ekstensi dan signature/UTF-8 yang sesuai) pada tugas belum selesai. Unduhan paksa sebagai attachment memeriksa mandat, generasi terkini, ukuran dan SHA-256 sebelum audit dan pengembalian byte; tidak ada URL publik atau key storage pada API. UUID/payload identik idempoten, audit upload atomik dengan metadata, audit unduh mencatat generasi saat diakses. Riwayat ikut pengalihan (konfirmasi UI); penerima lama kehilangan hak akses server. Tugas selesai atau penerima dicabut hanya dapat dibaca sesuai hak historis. Lampiran append-only dan tidak memicu notifikasi; tidak ada scanner malware, penghapusan atau rekonsiliasi orphan otomatis. Binding dinonaktifkan untuk byte upload/download pada APP_MODE production.
- Aturan Git mengabaikan file environment, kredensial OAuth, VAPID private key, token, kunci privat, dan database lokal.

## File yang berubah pada checkpoint ini

- `0019_team_task_attachments.sql`, repository lampiran, routes, kontrak dan komposisi Team Office.
- UI panel lampiran, konfirmasi pengalihan, binding R2 lokal, simulator D1/R2 untuk tes, skenario integrasi dan smoke/browser.
- Dokumentasi API, basis data, izin, keamanan, deployment, registry, testing, changelog dan handoff.

## Migrasi terakhir

`0019_team_task_attachments.sql` diterapkan via `cf` lokal sebagai migrasi tambahan, tanpa merekonstruksi tabel lama. 19 migrasi, `integrity_check=ok`, 0 pelanggaran foreign key. Tidak ada migrasi staging/production, bucket nyata, provisioning atau layanan eksternal.

## Hasil pengujian

| Pemeriksaan | Hasil |
| --- | --- |
| `pnpm typecheck`, `pnpm lint`, `pnpm build` | Lulus. |
| `pnpm test` | 58 lulus pada 10 file. |
| `pnpm exec vitest run tests/unit/team-attachments.integration.test.ts` | 3 lulus; batas/tipe/integritas, mandat dan generasi, audit, retry serentak, transfer/pencabutan saat I/O, storage gagal, isolasi dan produksi dinonaktifkan. |
| `pnpm db:migrate:local` | Migrasi 19 lulus; integritas dan foreign key diperiksa. |
| `PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/chromium pnpm test:e2e --workers=1 --grep 'rute privat\|rute lampiran\|pengelola mengalihkan'` | 4 HTTP lulus; dua skenario browser (desktop/mobile) gagal meluncurkan Chromium yang tidak tersedia. Inspector dinonaktifkan sementara dan konfigurasi dipulihkan. Regresi browser lengkap tertunda. |

Staging Cloudflare dan Cloudflare Access nyata belum diverifikasi. Lampiran adalah simulasi dengan data sintetis; sebelum memungkinkan data nyata, tetapkan kebijakan retensi/penghapusan, validasi malware, batas laju, kuota, dan rekonsiliasi R2-D1. Engine persetujuan administratif lokal; adapter program, keuangan, sekretariat dan CMS menunggu modul sumber dan kebijakan domain. Web Push, VAPID, preferensi kategori dan jam tenang mengikuti V0.7. Tidak ada layanan berbayar, provisioning, deployment atau pengiriman eksternal.

## Commit dan backup

Checkpoint pengalihan tugas `8601a6c` terverifikasi di `main` (55 tes lokal, 18 migrasi), dengan tree lokal sama seperti tree GitHub sebelum pengembangan lampiran. Clone HTTPS di sesi sebelumnya terkendala sertifikat; checkpoint lampiran memakai commit induk asli melalui konektor GitHub. Periksa HEAD `main` sebagai sumber kebenaran. Checkpoint V0.2 adalah `84b7a3e`.

Pada sesi sebelumnya, backup lokal checkpoint `48d2f21` dicatat tersedia di direktori sibling `../ayn-office-backup/`. `ayn-office-source.zip` memuat snapshot source. `ayn-office-full.bundle` memuat branch `main` beserta riwayatnya dan dapat dipulihkan dengan `git clone ../ayn-office-backup/ayn-office-full.bundle`. `SHA256SUMS` memuat checksum kedua arsip.

## GitHub

Pemilik membuat repository privat [tilusolusindo-code/ayn-office](https://github.com/tilusolusindo-code/ayn-office) setelah kredensial integrasi menerima HTTP 403 saat membuat repository. Konektor kemudian mengonfirmasi visibilitas privat dan izin push. Checkpoint `48d2f21` berhasil dipush tanpa force. SHA lokal dan `refs/heads/main` di GitHub cocok saat diverifikasi dengan `git ls-remote`.

## Pekerjaan berikutnya

1. Jalankan regresi Playwright pada lingkungan Chromium yang berfungsi. Periksa checklist, komentar, pengalihan, lampiran, persetujuan dan kotak masuk terpadu pada desktop dan mobile. Ketidaktersediaan browser tidak dianggap lulus.
2. Mulai satu submilestone V0.4: fondasi program PORA dan event administratif (model, hubungan workspace dan cakupan mandat, kontrak API, otorisasi server, UI minimal dan pengujian sintetis). Gunakan struktur akses event yang sudah ada; jangan membuat ulang IAM atau membuka akses lintas workspace. Kepanitiaan dan GIS mengikuti submilestone terpisah.
3. Sebelum penggunaan data nyata atau staging/production, minta izin serta periksa kebijakan/biaya penyimpanan, akses dan retensi. Tidak ada deployment otomatis.
