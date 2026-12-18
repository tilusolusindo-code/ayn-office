# Database

D1 merupakan target pertama. Migrasi `0001_identity_and_access.sql` memasang workspace, daftar cakupan event dan divisi, identitas, mandat, undangan, sesi, serta audit akses. Migrasi `0002_atomic_invitation_identity.sql` membuat identitas, mandat dan audit di statement penukaran yang sama. Cakupan awal hanya memuat identitas dan nama event/divisi yang diperlukan untuk otorisasi. Model agenda, kepanitiaan dan event bisnis mengikuti milestone berikutnya.

- Identitas memakai subject dari issuer Access yang dikonfigurasi. Email akun dicocokkan saat undangan ditukar dan sesi dipakai.
- Cakupan bertingkat menggunakan foreign key gabungan untuk mencegah divisi lintas event atau event lintas workspace. Mandat dan undangan menyimpan parent serta masa berlaku masing-masing.
- `active_mandates` menelusuri rantai aktif dari mandat pimpinan. `redeemable_invitations` menerapkan batas peran, cakupan dan waktu sebelum penukaran gabungan. Trigger membuat mandat dan audit saat undangan berhasil ditukar.
- `0010_mandate_lifecycle_audit.sql` menambah audit perpanjangan dan pencabutan dengan trigger pada `mandates`. Audit menyimpan pelaku, target dan perubahan waktu dalam detik Unix. Perubahan audit dan mandat terjadi pada statement yang sama. Cakupan efektif keturunan dihitung melalui `active_mandates`.
- `0011_mandate_handover.sql` menghubungkan undangan serah terima ke mandat lama dan memvalidasi jabatan, cakupan, penerus, serta batas waktu saat penukaran. Trigger penerimaan membuat mandat penerus, mengalihkan mandat turunan aktif, mencabut mandat lama, dan menautkan kedua mandat dalam audit pada statement yang sama.
- `0012_access_notifications.sql` menulis notifikasi penerima dari audit akses pada transaksi yang sama. `audit_id` unik mencegah lebih dari satu entri per kejadian. Label cakupan dibaca ketika diperlukan melalui mandat aktif. Status baca disimpan sebagai detik Unix dan berlaku untuk semua sesi penerima.
- `0013_team_tasks.sql` mengikat tugas ke ID mandat penerima dan pemberi tugas. Tenggat dan waktu pembuatan disimpan sebagai detik Unix. `team_task_transitions` menetapkan perubahan status per peran dalam alur. `team_task_audit` menyimpan kejadian pembuatan dan perubahan status secara atomik per versi tugas.
- `0014_team_task_notifications.sql` menambah kejadian dari audit tugas, tabel notifikasi dengan indeks penerima, kunci unik untuk kejadian per versi serta pengingat per tugas/mandat, dan view cakupan aktif. Cron memproses maksimal 50 tugas menjelang tenggat dan 50 tugas terlambat per eksekusi; tidak menyimpan rincian tugas pada baris notifikasi. Migrasi tidak mengulang audit historis.
- `0015_team_task_checklists.sql` menambah checklist berindeks per tugas (maksimal 20 item aktif melalui kueri mutasi) dan audit per versi. Trigger checklist menaikkan versi tugas dan mencatat aktor serta perubahan status item dalam satu statement; audit transisi dan notifikasi tugas tetap terpisah, tanpa kejadian tambahan untuk centang/hapus item. Item yang dihapus ditandai `removed` dan riwayatnya dipertahankan. Tidak ada backfill atau perubahan tugas historis.
- `0016_administrative_approvals.sql` menambah `approval_requests`, `approval_audit` serta `approval_notifications`, dengan indeks cursor pengaju/pemeriksa/penerima. `active_approval_routes` mengikat relasi induk langsung aktif dan menolak pemeriksa dengan subject sama. Trigger insert/transisi merekam audit dan event notifikasi dalam statement D1 yang sama. View `visible_approval_notifications` memeriksa kembali kedua mandat dan hubungan aslinya. Tidak ada backfill atau perubahan data modul lain.
- `0017_team_task_comments.sql` menambah `team_task_comments` (indeks per tugas dan cursor detik/UUID), `team_task_comment_audit` dan `team_task_comment_notifications`. Dalam statement append yang sama, trigger mencatat metadata audit serta notifikasi untuk peserta lain yang memenuhi hubungan aktif. Kunci komentar unik mencegah audit/notifikasi ganda. View notifikasi memeriksa penugasan, pengarang, penerima dan hubungan saat ini; tidak memuat isi komentar. Tidak mengubah version/status tugas, tidak ada backfill.
- `0018_team_task_transfers.sql` menambah `assignment_generation` pada tugas dan komentar (nilai awal 1), merekonstruksi tabel notifikasi tugas agar kunci unik memuat generasi, dan mempertahankan ID/waktu/status baca lama. `team_task_transfers` menyimpan audit per versi dan generasi, alasan, aktor, mandat lama/baru, status sebelum dan tenggat sebelum/sesudah. Trigger transfer memperbarui tugas dan membuat notifikasi penerima baru atomik; trigger ledger status melewati mutasi transfer agar satu versi hanya mencatat satu kejadian. View inbox menyaring generasi aktif; komentar lama tetap berada di thread. Migrasi upgrade diuji dengan data sintetis lama; perlu latihan durasi/kuota sebelum production.
- Simpan token undangan dan sesi dalam hash SHA-256. Gunakan detik Unix UTC pada kolom waktu IAM agar perbandingan dilakukan langsung di SQLite. Kontrak API mengeluarkan waktu sebagai ISO 8601. Nilai uang kelak memakai integer.
- Gunakan parameter terikat untuk kueri dan tempelkan pemeriksaan cakupan pada setiap operasi privat. Sebelum memindahkan D1 ke penyimpanan lain, pelihara perilaku transaksi, foreign key dan resolusi rantai mandat.

Jalankan `pnpm db:migrate:local` untuk menerapkan migrasi ke simulator D1. [Panduan deployment](DEPLOYMENT.md)

## Agenda

`0003_agenda.sql` menambah `agenda_entries` dan `agenda_audit`. Kunci gabungan workspace dan UUID agenda menjaga pemisahan tenant. Jadwal disimpan sebagai milidetik UTC. Versi berubah satu tingkat tiap mutasi dan pembatalan menyimpan record untuk rekonsiliasi. Trigger menulis audit pada statement yang sama dan menyimpan jenis perubahan, pelaku, waktu serta versi tanpa menyalin judul atau catatan. Indeks workspace dan waktu mulai mendukung pencarian rentang serta cursor.

UI menafsirkan tanggal dan jam dalam zona perangkat dan menampilkan nama zona bersama periode agenda. Integrasi Calendar mendatang akan membutuhkan zona eksplisit untuk agenda berulang dan agenda seharian.

## Koneksi Google Calendar

`0004_google_calendar_connection.sql` menambah state sementara yang terikat sesi, koneksi per identitas dan akun Google, pilihan kalender, serta audit. D1 menyimpan ciphertext verifier dan refresh token dengan AES-GCM. AAD mengikat verifier ke identitas, hash sesi dan hash state serta mengikat refresh token ke identitas dan workspace. Status pencabutan memblokir pemakaian grant selama penghapusan eksternal menunggu. Audit mencatat jenis perubahan, workspace, aktor dan waktu tanpa credential.

## Antrean sinkronisasi

`0005_agenda_google_sync.sql` menambah generasi grant dan pemetaan agenda bersama ke event Google. Pemetaan menyimpan ID event, versi yang sudah diterapkan, pilihan Meet, waktu pemrosesan berikutnya dan lease. Versi terbaru pada `agenda_entries` tetap merupakan sumber dari antrean. Pemetaan disimpan setelah pembatalan agar percobaan ulang tidak membuat duplikat. Putus koneksi atau ganti kalender menjeda pemetaan. Pengguna yang menghubungkan kembali akun dan kalender semula harus mengizinkan kelanjutan pada agenda tersebut.

## Impor bertahap Google

`0006_google_calendar_incremental_import.sql` menambah cursor per koneksi, pratinjau privat pemilik koneksi, pemetaan impor yang tahan replay, dan cooldown Google per grant. Satu batch D1 menerapkan perubahan pratinjau beserta cursor halaman. Epoch baru menyembunyikan pratinjau lama saat token kedaluwarsa, dan pembersihan epoch lama dibatasi 40 row per halaman sukses. Pergantian kalender atau pencabutan koneksi menghapus cache pratinjau. Trigger impor membuat agenda serta audit dalam statement yang sama. Judul dan waktu yang sudah disalin tetap disimpan sebagai agenda lokal.

`0007_google_skip_local_only_updates.sql` melanjutkan versi pemetaan yang sudah sinkron saat judul, waktu, status, dan visibilitas tidak berubah. Agenda yang belum tersinkron tetap menunggu antrean normal.

## Tinjauan perubahan agenda terhubung

`0008_google_agenda_reconciliation.sql` menambah mapping baca untuk agenda tertaut dan salinan impor, pratinjau revisi per epoch, serta audit keputusan berdasarkan agenda dan revisi Google. Tinjauan muncul dari tahap D1 yang sama dengan commit cursor. Trigger keputusan memperbarui agenda AYN dan penanda versi pengiriman secara atomik saat pilihan Google diterima. Pemilihan versi AYN mencatat keputusan tanpa menulis ke salah satu kalender.

Pemetaan tertaut menyimpan fingerprint yang disetujui pengguna agar perubahan berikutnya dapat menggunakan ETag Google terkini. Penanda tersebut dibersihkan setelah Google kembali cocok dengan snapshot terkelola. Usulan bermasalah menjeda antrean hingga versi Google diterapkan, atau event Google kembali selaras.


- `0019_team_task_attachments.sql` menambah `team_task_attachments` (task, pengunggah, generasi asal, nama, MIME, ukuran, SHA-256, key R2 acak) dan ledger `team_task_attachment_audit` (aksi uploaded/downloaded, actor, generasi saat aksi, waktu). Index task/created_at; trigger INSERT metadata mencatat upload atomik. Batas jumlah dan otorisasi dievaluasi ulang di INSERT. Objek ditulis dengan key unik; kegagalan komit metadata memicu pembersihan best effort, tanpa menghapus key jika status commit belum pasti. Orphan yang mungkin tersisa tidak dapat diakses API; rekonsiliasi dan retensi wajib dirancang sebelum penggunaan nyata. Audit download dibuat setelah pemeriksaan ukuran/hash dan permission terkini, sebelum byte dikirim.


- `0020_pora_programs_events.sql`: `pora_programs` dan `pora_events` ber-PK komposit workspace/id; event ber-FK komposit ke program dan scope `access_events`. Trigger BEFORE INSERT membuat scope IAM unik secara atomik, trigger AFTER UPDATE menyelaraskan nama. Scope lama tidak dimigrasi/diadopsi. Indeks workspace/program/id mendukung filter dan cursor, waktu event UTC dalam milidetik. Ledger `pora_program_audit` dan `pora_event_audit` menyimpan aktor, versi, status sebelum/sesudah dan waktu (bukan snapshot seluruh isi), atomik bersama perubahan. Query mutasi mengevaluasi mandat, versi, transisi dan penutupan program tanpa event terbuka pada statement yang sama.
- Struktur kepanitiaan memakai `pora_events`, `access_divisions`, `identities`, dan `active_mandates` dengan join komposit workspace/event/divisi. Daftar divisi memakai cursor ID divisi dan daftar panitia memakai cursor ID mandat. Pembacaan ini menggunakan skema migrasi `0020` yang sudah ada.
