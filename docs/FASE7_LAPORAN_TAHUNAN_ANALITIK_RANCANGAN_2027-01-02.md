# Fase 7 — Laporan tahunan dan analitik otomatis: rancangan

Tanggal: 2 Januari 2027. Status: **migrasi 0064 diterapkan ke staging (2 Jan 2027, setelah persetujuan pemilik); belum ada rute HTTP, UI, atau Cron**. Semua data sintetis.

**Keputusan pemilik, 2 Jan 2027 11.00 WIB: "tombol manual dulu".** Snapshot dan laporan dipicu tombol oleh pemilik; Cron menyusul belakangan dengan desain yang sama. Selama Cron belum terbukti jalan, A10 dan A11 tetap 0,5.

## 1. Kondisi sekarang (dari matriks penerimaan)

| Kriteria | Yang sudah ada | Yang belum ada |
|---|---|---|
| A02 dampak | Fixture menautkan baseline, target, metode, reviewer, sumber | Definisi indikator, bukti, dan pengesahan operasional |
| A06 laporan eksekutif tahunan | Siklus draf → tinjauan (owner berbeda) → final yang tidak bisa ditimpa, untuk Agenda (migrasi 0041) | Gabungan lintas sumber, pengesahan operasional, UAT |
| A07 keuangan tahunan | Cohort LPJ sintetis, pemeriksaan buku/RAB per event | Angka nyata dan UAT |
| A08 ekspor PDF/XLSX | PDF dan XLSX dari arsip final Agenda, diaudit sebelum byte dikirim (0043), sudah dibuka dengan Poppler dan OpenPyXL | Uji di HP, dan sumber selain Agenda |
| A09 manifest | Manifest baca-saja arsip final Agenda | Batas wilayah, KPI, lampiran, bukti lintas domain |
| A10 analitik 03.00 WIB | Latihan lokal: jadwal WIB, batas cakupan, retry, tolak timpa | **Tabel nyata, pelari, dan Cron di cloud** |
| A11 laporan 06.00 WIB | Latihan lokal: menunggu snapshot, tidak dobel terbit, label hari sebelumnya | **Penerbit nyata dan Cron di cloud** |

Latihan A10/A11 memakai skema `ayn_analytics_rehearsal` (tabel `source_manifests`, `source_agenda_rows`, `snapshots`, `reports`). Itu hanya ada di database uji lokal dan tidak ada di staging.

## 2. Batas Rp0 yang mengikat desain (dokumentasi Cloudflare, diperiksa 2 Jan 2027)

Workers Free: 5 Cron Trigger per akun, **10 ms CPU per eksekusi Cron**, 50 subrequest per eksekusi, 100.000 permintaan per hari.

Akibatnya Cron **tidak boleh mengerjakan hitungan**. Cron hanya memanggil **satu fungsi SQL** lewat Hyperdrive; seluruh kerja terjadi di Postgres. Waktu menunggu database bukan waktu CPU, tetapi kode Worker harus sangat tipis: buka koneksi, satu `SELECT fungsi(...)`, tutup.

Dua Cron yang dibutuhkan memakai 2 dari 5 jatah. Staging Worker mungkin sudah memakai jatah untuk pengingat tim dan simulasi push; jumlah yang terpakai harus dicek sebelum menambah.

## 3. Jadwal (WIB ke UTC)

| Tahap | WIB | UTC (ekspresi Cron) |
|---|---|---|
| Snapshot analitik | 03.00 | `0 20 * * *` (hari UTC sebelumnya) |
| Laporan eksekutif | 06.00 | `0 23 * * *` (hari UTC sebelumnya) |

Tanggal bisnis selalu dihitung dalam WIB di dalam fungsi SQL, bukan dari tanggal UTC Worker. Latihan lokal sudah menguji pergantian tahun.

## 4. Irisan kerja

| Irisan | Isi | Butuh persetujuan pemilik? |
|---|---|---|
| 7.1 | Proposal migrasi: tabel nyata `analytics_source_manifests`, `analytics_snapshots`, `analytics_reports`, fungsi `analytics_run_snapshot(...)` dan `analytics_publish_report(...)` (SECURITY DEFINER, hanya untuk peran staging tertentu). Diuji di PG17 lokal sekali pakai. | Tidak untuk menulis dan menguji. **Ya untuk menerapkan ke staging.** |
| 7.2 | Kode pelari tipis + gerbang `AYN_STAGING_ANALYTICS_CRON` (mati secara bawaan, tidak menambah binding selama mati) | Tidak untuk kode. **Ya untuk menyalakan gerbang dan menambah 2 Cron.** |
| 7.3 | Status di UI: tanggal snapshot terakhir, "tertunda" bila gagal atau telat, tanpa angka palsu | Tidak |
| 7.4 | Uji ekspor PDF/XLSX di HP (daftar periksa untuk pemilik) | Pemilik menjalankan di perangkatnya |
| 7.5 | A02: definisi indikator dampak, bukti, dan alur pengesahan (sintetis) | Definisi bisnis perlu dikonfirmasi pemilik |

## 5. Aturan yang tidak boleh dilanggar

- Snapshot dan laporan terbit **tidak pernah ditimpa**; revisi terlambat menjadi preview terpisah.
- Jika 03.00 gagal, 06.00 menampilkan **status tertunda** atau label snapshot terakhir dengan tanggalnya, bukan angka "terkini" palsu.
- Retry idempotent per workspace, tanggal bisnis, dan versi metrik; tidak ada terbit ganda.
- Nilai tidak tersedia dibedakan dari nol.
- Tanpa data personal di snapshot; hanya hitungan dan provenance.
- Gerbang mati berarti tidak ada Cron dan tidak ada perubahan perilaku staging.

## 6. Migrasi yang nanti perlu persetujuan (belum ditulis final)

1. `0064_analytics_snapshots.sql`: tabel dan fungsi irisan 7.1. Rollback: `DROP` tabel dan fungsi baru (tidak menyentuh tabel lama).
2. Penambahan 2 Cron Trigger pada konfigurasi Worker staging (dilakukan pemilik di paket unggah, bukan lewat saya).

Nomor bisa bergeser bila Fase 2–5 menambah migrasi lebih dulu.

## 7. Bukti keluar Fase 7

Cron 03.00 dan 06.00 WIB berjalan di staging dan tercatat; satu simulasi kegagalan menampilkan status tertunda; PDF/XLSX dibuka di HP; manifest memuat sumber, versi, cakupan, dan audit unduh. Sampai itu tercatat, A10 dan A11 tetap 0,5.

## 8. Irisan 7.1 — bukti (2 Jan 2027)

Berkas: `database/postgres/0064_analytics_snapshots.sql` dan `database/postgres/rollback/0064_analytics_snapshots_rollback.sql`; bukti: `tests/postgres/analytics-snapshots-run.sh` dan `analytics-snapshots-check.sql`. Dijalankan di PostgreSQL 16 sementara: baseline 0001–0063 oleh peran non-superuser, lalu proposal, lalu 28 pemeriksaan (semua lulus), lalu rollback, lalu database dihapus.

Yang dibuktikan:
- Hanya pemilik tanpa batas event atau divisi yang bisa membuat snapshot dan laporan. Asisten dan pemilik workspace lain ditolak (42501). Asisten boleh membaca; pemilik workspace lain tidak melihat apa pun.
- Hitungan dan waktu diisi pemicu di database. Aplikasi tidak bisa mengisi `agenda_count` atau `captured_at` (izin kolom menolak).
- Jendela data adalah hari WIB yang sudah tutup sebelum tanggal bisnis; awal jendela termasuk, akhir tidak. Hanya Agenda kantor berstatus terjadwal; Agenda pimpinan, batal, dan workspace lain tidak dihitung.
- Tanggal bisnis di masa depan ditolak (belum waktunya, 55000). Versi metrik selain `v1` ditolak (22023).
- Ulang (replay) tidak membuat baris kedua. Snapshot dan laporan tidak bisa diubah atau dihapus.
- Perubahan Agenda setelah snapshot tidak menimpa snapshot; fungsi status menunjukkan angka snapshot dan angka terkini berdampingan.
- Laporan tidak bisa terbit tanpa snapshot (55000). Status membedakan `not_due`, `waiting_for_snapshot`, `ready_to_publish`, `published`.

Belum dibuktikan: jam 03.00 dan 06.00 di hari berjalan (tes memakai tanggal kemarin dan masa depan karena jam sistem tidak bisa dipalsukan), rute HTTP, UI, dan penerapan di staging.

## 9. Penerapan ke staging (2 Jan 2027)

Pemilik menyetujui ("lanjutkan" atas pertanyaan penerapan). Diterapkan ke proyek staging `ayn-office` sebagai migrasi `ayn_0064_analytics_snapshots` (isi sama dengan berkas 0064 di repo). Pemeriksaan read-only sesudahnya: 2 tabel dengan RLS aktif, 4 pemicu, 4 kebijakan, kedua tabel kosong, tanpa hak untuk PUBLIC, peran aplikasi hanya SELECT dan INSERT pada 5 kolom (bukan hitungan dan waktu), 6 baris Agenda lama tidak berubah. Tidak ada data nyata, tidak ada Cron, tidak ada perubahan versi Worker.

Rollback: `database/postgres/rollback/0064_analytics_snapshots_rollback.sql` (hanya menghapus objek yang dibuat 0064).

Berikutnya: irisan 7.2 (rute HTTP, gerbang mati secara bawaan) dan 7.3 (tombol dan status di UI).
