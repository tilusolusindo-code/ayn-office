# Development Handoff

## Milestone aktif

V0.4 · pembacaan struktur kepanitiaan event melalui PORA Office. V0.1 dan checkpoint V0.2 tersedia dalam riwayat branch `main`.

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
- V0.4 menambah daftar program dan event administratif per workspace dengan pagination 20, UI PORA Office, nama/rincian program, nama/rincian event, lokasi teks, mulai/selesai UTC dari waktu perangkat, serta status direncanakan/berjalan/selesai/dibatalkan. Mandat owner/assistant workspace mengelola; event_lead/division_lead/member hanya melihat event mandat mereka dan label/status program terkait, tanpa rincian/daftar program. Bendahara/administrator ditolak. Program tidak bisa ditutup selama ada event terbuka; status akhir read-only, konfirmasi eksplisit di UI. Audit versi/status atomik; retry create identik hanya untuk versi awal dan aktor asal, perubahan memakai versi. Event baru mencatat scope IAM dengan ID dan nama sama melalui trigger D1; rename menyelaraskan nama scope. Scope lama tidak diadopsi, program event tidak bisa dipindahkan, dan status administratif tidak otomatis mencabut mandat/undangan atau menjalankan approval, agenda/sinkronisasi, notifikasi, publikasi/keuangan.
- Panel Kepanitiaan menampilkan divisi dan penugasan efektif dengan jabatan, email akun dan akhir mandat. Owner/assistant serta ketua pelaksana melihat seluruh roster dalam event yang diizinkan. Ketua divisi melihat divisinya. Anggota hanya melihat penugasan dari mandat pilihannya. Cursor divisi dan roster terpisah, dan filter divisi mempersempit hasil. Struktur mencerminkan IAM yang sama mulai dari grant, perpanjangan, sampai berakhirnya akses.
- Aturan Git mengabaikan file environment, kredensial OAuth, VAPID private key, token, kunci privat, dan database lokal.

## File yang berubah pada checkpoint ini

- `apps/api/src/pora/committee-repository.ts`, `scope.ts`, `routes.ts` dan kueri event PORA.
- `packages/contracts/src/pora-committee.ts`, `apps/office/src/pora-committee.tsx`, `pora-page.ts`, panel PORA dan label versi aplikasi.
- Integrasi PORA, smoke HTTP, alur browser dan dokumentasi domain termasuk handoff.

## Migrasi terakhir

Migrasi terakhir tetap `0020_pora_programs_events.sql`. Struktur membaca `pora_events`, `access_divisions`, dan mandat efektif. Simulator lokal berhasil menerapkan tujuh migrasi yang tertinggal dari checkout sebelumnya dan kini memiliki 20 migrasi. SQLite melaporkan `integrity_check=ok` dan nol pelanggaran foreign key. Tes upgrade dari 19 migrasi mempertahankan scope event/divisi lama dan rantai mandat aktif.

## Hasil pengujian

| Pemeriksaan | Hasil |
| --- | --- |
| `pnpm typecheck`, `pnpm lint`, `pnpm build` | Lulus. |
| `pnpm test` | 62 lulus pada 11 file. |
| `pnpm exec vitest run tests/unit/pora.integration.test.ts` (cakupan dalam regresi) | 4 lulus; mencakup isolasi roster antar-workspace/event/divisi, akses anggota sendiri, pencabutan, kedaluwarsa, status event final dan pagination. |
| `PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/chromium pnpm test:e2e --workers=1 tests/e2e/pora.spec.ts tests/e2e/foundation.spec.ts` | 10 lulus, termasuk panel dan filter divisi di Chromium desktop serta emulasi mobile. |
| Regresi Playwright desktop dan mobile | 26/28 lulus pada run lengkap. Dua skenario undangan/Team Office/persetujuan yang gagal karena locator lama lulus 2/2 pada rerun terarah setelah perbaikan locator. |
| `pnpm db:migrate:local` | Simulator lokal mencapai 20 migrasi. |

Staging Cloudflare/Access nyata masih tertunda. Struktur kepanitiaan saat ini hanya membaca divisi dan mandat yang sudah ada. Roster event final tetap dapat dibaca dengan mandat aktif, sedangkan akses historis bagi mandat yang berakhir masih tertunda. Lokasi event masih berupa teks sampai checkpoint GIS. Lampiran V0.3 memakai simulator; Web Push mengikuti V0.7.

## Commit dan backup

Checkpoint program dan event V0.4 sebelumnya adalah `e8ca2fb`. Branch lokal diperbarui dari `origin/main` secara fast-forward sebelum pengembangan struktur. Jalankan `git log -1 --oneline` untuk SHA checkpoint struktur. Checkpoint V0.2 adalah `84b7a3e`.

Pada sesi sebelumnya, backup lokal checkpoint `48d2f21` dicatat tersedia di direktori sibling `../ayn-office-backup/`. `ayn-office-source.zip` memuat snapshot source. `ayn-office-full.bundle` memuat branch `main` beserta riwayatnya dan dapat dipulihkan dengan `git clone ../ayn-office-backup/ayn-office-full.bundle`. `SHA256SUMS` memuat checksum kedua arsip.

## GitHub

Pemilik membuat repository privat [tilusolusindo-code/ayn-office](https://github.com/tilusolusindo-code/ayn-office) setelah kredensial integrasi menerima HTTP 403 saat membuat repository. Konektor kemudian mengonfirmasi visibilitas privat dan izin push. Checkpoint `48d2f21` berhasil dipush tanpa force. SHA lokal dan `refs/heads/main` di GitHub cocok saat diverifikasi dengan `git ls-remote`.

## Pekerjaan berikutnya

1. Lanjutkan V0.4 dengan pengelolaan divisi kepanitiaan. Tulis ke scope IAM yang sama, tetapkan kewenangan ketua pelaksana dan ketua divisi, dan audit perubahan.
2. Hubungkan penugasan jabatan dan undangan kepanitiaan ke mandat yang sudah ada. Tetapkan akses sementara dan historis, lalu lanjutkan GIS administratif dengan data sintetis.
3. Sebelum penggunaan data nyata atau staging/production, periksa izin serta kebijakan dan biaya penyimpanan, akses dan retensi.
