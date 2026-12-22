# Release staging privat · koreksi audit PR #1 dan migrasi 0048

**Belum di-upload/deploy. Production NO-GO.** Kandidat aplikasi memuat [commit Codex `0bf72d7`](https://github.com/tilusolusindo-code/ayn-office/commit/0bf72d7e614b4228f2d73c22623240b5a83db38b) dari [draft PR #1](https://github.com/tilusolusindo-code/ayn-office/pull/1). Branch Codex dan main tidak diubah. Versi aktif terakhir `3e206fe`; bukti artefak `b435310` hanya historis.

## Review dan pengujian

- Arsip Agenda: format lama tetap untuk `mandateId` saja. Mode opt-in memakai filter dan cursor berlingkup workspace, dengan urutan timestamp + ID. Daftar tidak menggantikan pemeriksaan izin pada detail/unduhan. Pengulangan capture memakai ID, tahun, subjek dan mandat yang sama; niat berbeda tetap ditolak.
- PORA: persetujuan sebelum akhir kegiatan ditolak. Segel baru menggunakan waktu pernyataan PostgreSQL dalam milidetik dan tetap mengikat audit/snapshot ke detik, versi dan kegiatan yang sama. LPJ historis tidak diubah. Tahun cakupan tampil dari respons, bukan hanya tahun yang sedang dipilih di formulir.
- Codex mencatat 25 tes lulus (8 PGlite, 3 integrasi Worker/PostgreSQL, 14 Chromium). Dot tidak mengulang kelompok itu. Delta Dot: 7 tes pemeriksa receipt v7, 1 tes katalog migrasi dan grant, 7 tes delivery MIME/konfigurasi baseline dan 1 tes tetangga unduhan arsip native; lint seluruh repo dan typecheck lulus. Empat belas laporan `no-undef` pada enam file diperbaiki dengan impor eksplisit atau `globalThis` tanpa menonaktifkan aturan lint.
- Build lokal profil staging menghasilkan 28 file dan memenuhi anggaran awal 113.483 B JavaScript / 5.655 B CSS gzip. Tanpa receipt langsung, verifier mengembalikan `invalid-migration-receipt`. Ini bukan bukti runtime cloud, backup aktual atau UAT.

## Migrasi dan rollback

1. Jangan menerapkan DDL aktual sebelum backup PostgreSQL dan objek Storage aktual dipulihkan di target terisolasi dan dicocokkan. Pertahankan satu jendela tanpa penulisan, ikuti [handoff promosi](STAGING_PROMOTION_HANDOFF.md), dan pin versi Worker yang benar-benar menerima trafik sebagai rollback.
2. Untuk **kandidat ini** urutan migrasi adalah **0038 → 0047 → 0048** (seluruh 11 migrasi). Hash SHA-256 pin `0048_pora_report_finalized_at_ms.sql`: `ddf1e42aea0cb89e400ea76d4aa1c738b1ba71b8632864a4c97332ac49c912f8`. 0048 menambah kolom nullable, check dan trigger; tidak melakukan backfill LPJ atau menulis ulang snapshot. Backup sumber wajib sebelum penambahan kolom/trigger.
3. Hanya setelah langkah 1, latihan DDL exact di lingkungan terisolasi, lalu preflight ruangan/tabel sebelum perubahan staging. Jalankan probe katalog read-only melalui **login runtime asli**. Receipt **v7** wajib berisi `poraReportFinalizationSeal`, kedua identitas runtime yang diamati, grant role, dan byte hash seluruh 11 migrasi. Probe memeriksa kolom, RLS, check aktif, trigger BEFORE UPDATE, fungsi bukan SECURITY DEFINER, dan runtime tidak dapat mengedit kolom segel. Bukti ini tetap bukan bukti autentikasi jika dihasilkan lewat `SET ROLE`.
4. Kandidat baru membaca kolom 0048, jadi jangan alihkan trafik ke kandidat sebelum DDL dan receipt valid. Untuk rollback setelah promosi, kembalikan **trafik Worker** ke versi sebelumnya, pertahankan skema aditif dan segel yang sudah direkam. Uji smoke rollback dengan kondisi event sintetis biasa serta kasus akhir kegiatan agar perilaku lama di bawah trigger baru disadari. Jangan menjalankan `DROP COLUMN`, downgrade database, atau restore ke sumber sebagai rollback biasa. Jika integritas data terganggu, hentikan penulisan dan gunakan jalur pemulihan terisolasi yang sudah dibuktikan sebelum menentukan tindakan terpisah.
5. Access/TOTP, preview dan provider off tetap; tidak ada Cron/Google live, biaya baru atau Rekhastha. Matrik penerimaan tidak bertambah hanya dari perbaikan lokal. UAT cakupan arsip historis, retry, LPJ dan unduhan dilakukan pada versi aktif terverifikasi.

## Jalur backup HP

Pemilik melaporkan TCP dari Termux Android ke Session Pooler 5432 sudah lulus. APT/TLS PostgreSQL belum lulus. Gunakan rute [backup dari HP](STAGING_BACKUP_PHONE_PATH.md) dan PostgreSQL 17 dengan `sslmode=verify-full`; jangan menurunkan verifikasi paket atau TLS. Arsip aktual belum ada dan belum ada migrasi cloud pada batch ini.
