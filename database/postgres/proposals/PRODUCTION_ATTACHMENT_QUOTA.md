# Cadangan kuota dan bukti pemeriksaan lampiran

**Proposal lokal, jangan terapkan ke target live.** Tidak termasuk rantai
migrasi bernomor. Tidak ada hak akses runtime atau perubahan API/Worker.
Skema privat dan fungsi `SECURITY INVOKER` menolak akses role aplikasi saat ini.
Gunakan `node --test tests/postgres/production-attachment-quota.test.mjs`
untuk uji sintetis PostgreSQL/PGlite. Untuk uji native dengan cluster PostgreSQL
baru yang otomatis ditutup: `AYN_NATIVE_PG_HOME=/path/to/postgres bash tests/postgres/run-production-attachment-quota-native.sh`.

Transaksi reservasi memperbarui satu guard terlebih dulu (jangan menahan
transaksi sambil memanggil scanner). Window satu menit bersifat rolling,
mencakup batas upaya dan bytes per identitas (lintas ruang), per ruang
(lintas identitas), dan seluruh layanan. Upload yang gagal tetap menghabiskan
reservasi karena telah menggunakan kapasitas validasi; rollback transaksi
benar-benar membatalkannya. Pendaftaran bukti clean memakai ID reservasi
yang sama, hanya satu kali, untuk scope/ukuran yang sama dan belum kedaluwarsa.
Angka batas hanyalah konfigurasi contoh konservatif, bukan persetujuan operasi.
Simpan bukti scanner dan penggunaan kuota pada jalur audit operasi, bukan
di log permintaan publik.

Sebelum mengaktifkan perlu ACL khusus terpisah, scope identitas dan mandat
terverifikasi dari sesi server (jangan beri akses langsung ke tabel dan jangan
menerima actor/workspace dari payload pengguna), deadline/lock timeout dan
batas konkurensi scanner. Proposal ini juga belum punya pekerja rekonsiliasi,
retensi, legal hold, status pending/confirmed, atau otorisasi unduhan.
Selesaikan semua itu, verifikasi scanner independen, serta tinjau beban dan
kapasitas Free sebelum mempertimbangkan migrasi bernomor. Pembersihan kuota
hanya boleh menghapus reservasi lama tanpa provenance setelah periode
retensi audit yang disetujui; objek historis tetap dipertahankan.
