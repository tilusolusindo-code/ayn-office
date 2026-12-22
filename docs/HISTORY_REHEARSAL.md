# Inventaris & latihan histori V1 (sintetis saja)

`node database/postgres/rehearse-v09.mjs` menerapkan migrasi repo ke dua
database lokal kosong (SQLite in-memory serta PGlite lokal) dan menciptakan
semua baris serta byte fixture sendiri. Perintah tidak menerima snapshot,
URL, atau konfigurasi akun. Jangan arahkan ke D1, R2, Supabase atau data pengguna.

Gerbang menginventaris tabel dari metadata skema aktual, bukan pola nama
migrasi, dan berhenti bila terdapat tabel tak dikenal atau penempatan tabel
berubah. Hasil menyebut tabel teruji, penundaan, state yang tidak disalin, dan
dua tabel simulator D1, per domain. Baris kosong tidak dihitung sebagai bukti.
Tabel state restart-only harus tetap kosong pada target; keputusan, impor,
dan audit Google tidak dianggap tercakup oleh kebijakan mulai ulang koneksi.

Untuk dua LPJ, latihan menjadwalkan transisi keuangan, waktu unggah bukti,
dan finalisasi laporan berdasarkan urutan audit. Bukti yang diunggah setelah
persetujuan tetapi sebelum rekonsiliasi tetap masuk. Transaksi event yang
direkonsiliasi sesudah finalisasi tidak menulis ulang snapshot LPJ sebelumnya.
Jika detik sama pada ruang/event atau transaksi yang sama dapat memengaruhi
hasil, replay berhenti dan memerlukan urutan sumber yang otoritatif. Tidak
menonaktifkan trigger, tidak menyentuh kebijakan runtime, dan memeriksa bahwa
upload ulang setelah rekonsiliasi ditolak. Audit pengunduhan dan ekspor
terpilih dibandingkan sebagai baris historis; file diperiksa ukuran/digest.
Latihan juga memaksa rollback lalu memverifikasi tidak ada baris/file tertinggal.

Ini bukan migrator umum atau pembuktian paritas cutover. Tabel bisnis yang
masih tertunda dicantumkan dalam hasil; lintasan yang belum dibuktikan termasuk
interleaving anggaran dan LPJ, semua kombinasi status/transfer audit, serta
replay dari data lama dengan timestamp hilang/bertentangan. Jangan menebak
snapshot historis atau menganggap tabel live kosong. Pengambilan snapshot
dan pemulihan data sungguhan memerlukan otorisasi khusus, inventaris staging
tertutup, rekonsiliasi semua tabel/objek privat, dan runbook cutover/rollback.

## Hasil checkpoint lanjutan

Inventaris lokal menemukan 68 tabel D1 dan 66 tabel PostgreSQL. Latihan
membuktikan 48 tabel berisi fixture dan 5 objek privat yang sama byte serta
digest. Sebanyak 10 tabel histori PostgreSQL masih pending, delapan tabel
sesi/opt-in/integrasi dimulai ulang tanpa impor, dan dua tabel hanya milik
simulator D1. Trigger Team Office harus membuat notifikasi dengan penerima,
cakupan, generasi dan waktu yang cocok sebelum ID/status baca lama
dipertahankan. Dua transfer tugas berstatus assigned (tiga generasi, termasuk kembali ke
PA semula) menguji kesetaraan audit, komentar, ID/status baca notifikasi dan
pembatasan kotak masuk ke generasi aktif. Perubahan status dan checklist tugas
serta variasi transfer lain masih pending. Tidak ada snapshot atau cutover data sungguhan.

Latihan juga mempertahankan tiga tabel persetujuan administratif. Transisi
disetujui, ditolak dan ditarik membandingkan audit (aktor, status asal/akhir,
waktu dan versi), serta enam notifikasi yang dibuat ulang oleh trigger,
termasuk dua penanda baca. Skenario ini tidak mengimpor keputusan nyata.

Tiga tabel anggaran ikut direkonsiliasi, termasuk audit keputusan dan ekspor.
Anggaran event Rp10.000 disetujui sebelum LPJ final dan Rp7.000 setelahnya:
jumlah live Rp17.000, sedangkan snapshot LPJ tetap Rp10.000. Anggaran program
dan anggaran event ditolak tidak mengubah snapshot. Latihan gabungan juga
lulus dengan skema Agenda 0037/0045; tidak ada perubahan database live.

Penutupan event PORA juga direplay dari status terbuka: audit perubahan nama
divisi dan aktor penutup dicocokkan, dua mandat event dan satu undangan
tertunda dicabut, mandat event saudara tetap aktif. Audit yang dibentuk ulang
dibandingkan berdasarkan scope, aktor, waktu dan payload, bukan ID fisik
yang dihasilkan kedua database. Latihan ini tidak memulihkan token undangan.

Agenda dibuat, dijadwal ulang, lalu dibatalkan dengan payload revisi fixture
yang diketahui, dibandingkan dengan audit trigger hasil replay. Snapshot data
sungguhan tidak boleh dipulihkan dari status akhir atau histori yang tidak
merekam judul/waktu versi lama. CMS membuktikan enam revisi hingga disetujui,
termasuk permintaan perbaikan dan ekspor versi final tanpa publikasi.

Sepuluh tabel yang belum dibuktikan: enam Google (link/sync, keputusan,
review, audit, kandidat, dan impor), checklist dan audit checklist, serta
surat dan audit surat. Trigger surat dan
checklist memakai jam database untuk sebagian mutasi; jangan menggantikan
waktu asal dengan waktu replay atau menonaktifkan trigger untuk mengklaim
paritas. Pilih impor arsip terisolasi yang sah atau rekonsiliasi snapshot
otoritatif. Koneksi provider dan state yang hanya dimulai ulang tetap terpisah
dari histori bisnis. Tidak ada migrasi atau cutover data pengguna.

Audit lampiran Team mencocokkan unggahan/unduhan pada generasi penugasan
yang asli sebelum transfer. Dua notifikasi pencabutan IAM mempertahankan ID,
status baca dan tautan audit yang dipetakan ke ID fisik baru. Ini membuktikan
fixture tersebut, bukan importir lengkap histori produksi.

## Bukti arsip terpisah (bukan replay operasional)

- [Proposal arsip timestamp](../database/postgres/proposals/history_timestamp_archive.sql)
  menyimpan audit surat dan checklist terpilih, ID/versi sumber, timestamp yang
  sama termasuk versi dalam detik yang sama, serta relasi aktor yang dibatasi
  workspace dan batch. Uji PGlite sintetis 2/2 lulus. Proposal tidak memberi
  akses runtime dan tidak mengganti state/timestamp dari trigger operasional.
  Sebelum penggunaan nyata perlu otorisasi isi instruksi disposisi, retensi,
  akses, verifikasi digest ekstrak, dan pemulihan.
- [Proyeksi histori Google](GOOGLE_LEGACY_ARCHIVE.md) mengklasifikasikan metadata
  enam tabel dari SQLite sintetis; tes 2/2 lulus. Tidak menyalin kredensial,
  ID provider, atau data eksekusi. Tidak menulis PostgreSQL atau memainkan
  ulang antrean. Hubungan lama tidak diaktifkan hanya karena arsip tersedia.
- Angka replay operasional tetap **48 terverifikasi dan 10 tertunda**.
  Bukti arsip bukan izin cutover atau bukti dataset pengguna sudah aman
  dipindahkan.

## Pemeriksaan lanjutan terhadap 10 tabel yang belum masuk inventaris utama

- `node tests/postgres/history-timestamp-operational.mjs`: empat tabel
  surat dan checklist lulus uji operasional sintetis terpisah. Validasi
  transisi melalui trigger yang ada, pertahankan waktu sumber dalam
  transaksi owner pada fixture yang dibatasi, dan cocokkan seluruh baris
  serta SHA-256. PGlite dan PostgreSQL native 17.12 lulus. Bukti yang diubah,
  aktor di luar scope, dan rollback diuji. Tidak ada grant runtime atau
  perubahan trigger. Sumber umum dan cutover live tidak didukung oleh
  fixture. Inventaris utama yang dijalankan terpisah tetap 48 tabel.
- [Enam tabel Google](GOOGLE_LEGACY_ARCHIVE.md) lulus dry-run untuk scope,
  kronologi dan klasifikasi. Bukti keputusan/audit tetap berbeda dari
  runtime, dan asosiasi lama tidak diaktifkan. Deduplikasi event lama
  serta pemilihan sumber data harus diputuskan sebelum menghubungkan
  ulang Google. Ini tidak membuktikan impor production enam tabel.
