# Runbook rilis dan pemulihan AYN Office V1

Status: **runbook siap; production belum boleh deploy**. Semua kebutuhan
pemilik digabung di [satu checklist](V1_OWNER_UAT.md). [Gerbang rilis](V1_RELEASE_GATE.md)
adalah sumber keputusan. Lulus PWA bukan persetujuan desain atau aktivasi.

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

## 4. Keputusan go/no-go per gerbang

| Gerbang | Bukti minimum untuk lanjut | Status saat runbook disusun |
| --- | --- | --- |
| Visual dan integrasi | SHA tampilan yang disetujui, scope modul lengkap, diff final memahami kontrak Agenda GIS dan manifest privat | Satu konflik HTML ditemukan lewat dry run. Branch Codex terbaru tidak sama dengan preview staging dan desain belum disetujui. [Rencana integrasi](V1_VISUAL_INTEGRATION.md) |
| PWA dan Storage | UAT perangkat dan byte fixture mencakup perubahan yang benar-benar dipromosikan | Android/iPhone dan unggah-unduh staging lulus. Jangan ulangi tanpa perubahan relevan. |
| Google dan Push | Persetujuan akun sintetis, OAuth/putus sambungan, notifikasi dua perangkat, pencabutan serta penutupan Cron | Operator belum menjalankan provider nyata. [Runbook provider](V1_PROVIDER_OPERATOR_RUNBOOK.md) |
| Scanner dan retensi | Host yang biayanya terverifikasi, Service Auth/TOTP tetap, signature segar, audit/ACL, kegagalan tertutup | Engine lokal lulus; host Rp0 aktif dan transport live belum terbukti. [Pilihan scanner](SCANNER_HOSTING_RP0.md) |
| Migration / recovery | Otorisasi sumber, freeze/watermark, snapshot dan restore independen, rekonsiliasi count/digest & bukti arah rollback | Lokal sintetis saja. [Preflight histori](V1_HISTORY_CUTOVER_PREFLIGHT.md) harus membaca receipt resmi, bukan fixture pengganti. |
| Target production | Kandidat final identik dengan yang diregresikan; hostname/AUD privat terverifikasi, pemisahan DB/Storage/runner/secret, bukti tidak ada biaya baru | Belum diprovision atau dipromosikan. No-go selama ada kolom bukti yang kosong. |

### Bukti pada hari cutover

Catat satu record operator yang memuat SHA kandidat dan SHA visual yang
disetujui, versi Worker sebelumnya dan rencana pemulihan, target/skema
PostgreSQL, ID snapshot/waktu freeze, hasil restore ke lingkungan lain,
watermark terakhir, bukti rekonsiliasi object+DB, hasil isolasi/performa,
dan pihak yang memeriksa. Jangan memasukkan nilai secret atau snapshot
mentah ke tiket/log. Hasil `ready:true` dari checker hanya evaluasi
metadata, bukan persetujuan pemilik ataupun pemulihan yang sudah dilakukan.

### Titik balik

- **Sebelum target menerima penulisan:** gunakan hanya versi production
  kompatibel yang sudah diverifikasi. Pada peluncuran pertama, jika tidak
  ada versi aman, tutup trafik dengan mode/rute privat aman yang sudah
  disiapkan. Jangan memakai versi staging atau D1/R2 sebagai pengganti.
- **Sesudah penulisan:** pertahankan satu penulis. Hentikan mutasi dan
  provider, simpan perubahan sejak watermark (termasuk audit, objek, dan
  status penerimaan provider), pulihkan pada target terisolasi, dan
  rekonsiliasi sebelum pengalihan. Kembalikan kode berbeda dari rollback
  data; jangan menurunkan skema. Bila bukti belum lengkap, tahan trafik
  daripada kehilangan data.
- Lepas freeze/desain perubahan berikutnya hanya setelah smoke privat dan
  konfirmasi integritas. Tag V1.0 dibuat setelah fitur kritis dipastikan,
  bukan saat upload Worker pertama.
