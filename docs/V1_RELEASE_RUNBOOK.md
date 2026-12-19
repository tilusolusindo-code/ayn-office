# Runbook rilis dan pemulihan AYN Office V1

Status: **belum boleh deploy production**. [Gerbang rilis](V1_RELEASE_GATE.md)
dan [UAT pemilik](V1_OWNER_UAT.md) adalah sumber keputusan. Tidak ada rute
production atau persetujuan desain yang boleh disimpulkan dari profil build.

## 1. Bukti sebelum menyiapkan cutover

- Bekukan SHA kandidat yang telah mengintegrasikan hasil Codex yang disetujui
  pemilik. Tinjau diff frontend dari basisnya, termasuk logo asli, API,
  dependensi, pipeline, dan file binding; jangan menimpa atau memindahkan
  branch sumber Codex. Jalankan satu regresi final setelah integrasi.
- Simpan SHA, versi Worker staging aktif, hasil Access/MFA/UAT, manifest,
  perangkat fisik, bukti Storage, provider dan lease, serta matriks mandat.
  Gunakan fixture sintetis pada staging, tidak pernah pada production.
- Verifikasi target production nyata: hostname privat/AUD, binding
  Hyperdrive API dan runner yang terpisah, pengguna database least privilege,
  bucket privat, secret terpisah dan jadwal provider yang dihitung terhadap
  batas Free. Bila konfigurasi resource lama dapat digunakan, jangan buat
  ulang. Jangan menganggap nama pada build adalah resource yang aktif.
- Pastikan jalur file production fail-closed, scanner privat dan definisi
  terkini, provenance/retensi, izin unduh, log audit, dan penanganan hasil
  penulisan yang belum pasti diuji. Jangan mengaktifkan upload hanya untuk
  mengejar tanggal rilis, mengirim berkas ke layanan publik, atau menonaktifkan
  pengaman untuk demo.

## 2. Backup dan urutan produksi

1. Sepakati kewenangan, snapshot dan jendela berhenti menulis. Catat versi,
   deployment, binding **tanpa nilai secret**, status Access, Cron, dan
   versi skema DB/Storage. Pertahankan resource sumber serta rollback.
2. Dengan cakupan data yang telah diotorisasi, cocokkan inventaris dan
   relasi domain, checksum/ukuran objek, watermark perubahan, serta
   perlakuan data yang harus dimulai ulang. Buktikan pemulihan ke target
   terisolasi, termasuk audit, tanpa memulihkan token aktif atau mengirim
   notifikasi. Jangan mengimpor data nyata untuk tes biasa.
3. Setelah seluruh gerbang termasuk desain/UAT lulus, jalankan perubahan
   skema maju yang disetujui pada target yang tepat. Pastikan tidak ada
   fixture sintetis dan tidak ada perubahan pada Rekhastha/aplikasi lain.
   Merge kandidat yang terverifikasi, rilis kode yang sama, dan lakukan
   smoke privat: kedatangan anonim tertutup, Access/MFA oleh pemilik,
   agenda/tugas, otorisasi, dan kesehatan runner. Jangan memakai tes finansial
   atau dokumen sungguhan untuk smoke.
4. Gunakan log dan audit yang tidak memuat isi dokumen, token, atau data
   pribadi. Jika sehat, buat tag V1.0 dan catat SHA, versi Cloudflare,
   migrasi, jam cutover, hasil smoke serta batasan.

## 3. Bila perlu rollback

- Kegagalan akses, kebocoran data, inkonsistensi finansial, atau regresi
  fungsi kritis: hentikan perluasan rilis dan pemrosesan provider yang
  terdampak. Pertahankan Access/MFA. Bila integritas data belum jelas,
  hentikan penulisan sebelum mengalihkan lalu lintas.
- Kembalikan versi Worker yang terbukti kompatibel ke alokasi 100%,
  verifikasi Health/Access privat dan fungsi kritis; simpan ID sebelum/sesudah.
  Pembuktian staging mencakup pergantian Worker dan latihan skema lokal.
  Jangan menurunkan skema atau beralih otomatis ke D1/R2 untuk rollback kode.
- Bila Worker yang tidak mengenal ID peta Agenda menangani edit teks lokasi
  setelah skema 0037, rekonsiliasi ulang titik agenda yang terdampak sebelum
  membuka fungsi GIS. Jangan menebak koordinat dari deskripsi bebas.
- Rollback kode tidak memulihkan PostgreSQL, Storage atau Google. Untuk
  pemulihan data, berhenti menulis, inventaris perubahan sejak checkpoint,
  pulihkan ke target terisolasi, dan cocokkan jumlah, integritas relasi,
  bukti audit dan digest sebelum mengalihkan lalu lintas. Jangan melakukan
  delete langsung pada `storage.objects`, reset destruktif, atau replay
  pengiriman provider ketika status penerimaan belum diketahui.
