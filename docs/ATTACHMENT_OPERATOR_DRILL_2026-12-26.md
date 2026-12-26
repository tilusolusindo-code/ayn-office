# Latihan operator lampiran dan ekspor luar-situs (Tahap 2)

Alat (semua baca-saja terhadap Storage, hanya menulis file baru lokal):
- `tools/release/reconcile-passive-storage.mjs manifest.json`: mencocokkan manifest tabel `passive_archive_files` dengan bucket (hilang, ukuran, digest, objek yatim). Laporan hanya angka.
- `tools/release/export-passive-storage.mjs export manifest.json dir`: menyalin salinan karantina dan tersegel yang lolos verifikasi ukuran dan SHA-256 ke folder lokal (tidak menimpa; entri `blocked`/`failed` tidak diekspor), dengan `export-manifest.json` berisi jalur, ukuran, dan digest.
- `... verify dir`: membaca ulang folder ekspor dan mencocokkan dengan digest.

Prosedur untuk pemilik ada di paket `AYN-drill-lampiran.zip` (`BACA-DULU.md`). Kunci Storage hanya diketik di terminal.

## Status
- Alat dan tes: `export-passive-storage.test.mjs` dan `reconcile-passive-storage.test.mjs` lulus (6 tes, termasuk deteksi manipulasi dan penolakan menimpa).
- Rekonsiliasi baca-saja lewat SQL pada staging (26 Des 2026, 2 baris vs 3 objek): PASS pada ukuran dan keberadaan; verifikasi digest byte memerlukan kunci Storage, jadi menunggu pemilik menjalankan latihan.
- NOT TESTED: latihan nyata oleh operator, pemulihan (impor kembali) dari ekspor. Ekspor ini bukan cadangan otomatis; dijalankan manual oleh pemilik secara berkala sampai ada jadwal.
- Pemulihan dari ekspor memakai prosedur manual di `ATTACHMENT_RETENTION_RECOVERY_2026-12-22.md` (unggah ulang lewat API Storage dengan kunci baru). IAM operator tetap belum ada.
- V1-29 tidak dinaikkan. Skor 61,5/85, production NO-GO.
