# Gerbang lampiran production

**Keputusan terbaru 20 Desember 2026:** untuk `.txt` UTF-8 yang tervalidasi, gunakan [Secure File Gateway dan pratinjau pasif](PASSIVE_ATTACHMENT_GATEWAY_2026-12-20.md), bukan syarat host ClamAV tambahan. Bagian lama di bawah adalah rekam rancangan host/scanning, bukan izin aktivasi. Format di luar profil, bukti ACL/retensi/rollback, UAT dan production tetap tertahan.

**Tetap nonaktif.** Tidak ada scanner yang dikonfigurasi untuk Worker,
rute, binding, atau perubahan cloud dalam checkpoint ini. Pemeriksaan ekstensi,
MIME, dan magic bytes yang sudah ada hanya validasi format, bukan antivirus.

Adapter lokal `productionAttachmentAdmission` memerlukan reservasi kuota
durable sebelum scan. Ia hanya mengirim byte terbatas ke service binding
scanner privat (tanpa nama file, identitas, nominal atau metadata dokumen).
Hanya verdict *clean* yang cocok dengan nonce, SHA-256 dan ukuran payload
yang diterima. Bukti clean dan kebijakan retensi harus tercatat secara durable
sebelum byte ditulis ke penyimpanan. Verdict ambigu, timeout, redirect, balasan
rusak, atau kegagalan reservasi/provenance menolak penulisan. Tidak ada byte yang
dapat diunduh lewat adapter ini. Cleanup dari repository tidak menghapus byte, bahkan
setelah put berhasil; hanya rekonsiliasi durable boleh menentukan objek yatim.
Mode production masih menolak konfigurasi
Storage, dan perilaku staging sintetis tidak berubah.

## Sebelum mengaktifkan

1. Sediakan scanner sesungguhnya pada layanan internal yang terisolasi dan
   terverifikasi, dengan versi engine/database, pembaruan signature dan batas
   CPU/memori/waktu (termasuk arsip, enkripsi dan format yang tak didukung).
   Jangan meneruskan bytes, nama, log request, atau file ke pihak ketiga.
   Validasi dengan fixture sintetis bersih dan sampel uji aman yang disetujui,
   timeout, result mismatch dan health engine. Scanner palsu di unit test
   bukan bukti bahwa mesin pembersihan bekerja. Jangan aktifkan kapasitas
   berbayar atau memberi akses jaringan publik tanpa persetujuan.
2. Implementasikan reservasi atomik kuota pemindaian per actor/workspace dan
   seluruh layanan, sebelum scanner menerima byte, memakai identitas dari sesi
   dan mandat server. Kuota harus menahan overlap lintas worker dan mencakup
   byte, jumlah upaya, konkurensi, dan batas waktu. Kuota file per entitas yang
   sudah ada tetap berlaku. Rekam upaya ditolak untuk audit tanpa bytes/PII.
3. Terapkan registry provenance + retensi pada SQL dengan transaksi/rate
   lease bounded. Status calon/siap/cleanup harus membedakan komit SQL yang
   belum pasti; jangan hapus ketika commit tak dapat diverifikasi. Daftar
   orphan sintetis dan verifikasi pemulihan/rollback dengan kebijakan legal
   hold/retensi yang disetujui. Pembersihan otomatis wajib memakai IAM
   tersendiri dan tidak boleh menghapus lampiran yang masih direferensikan.
4. Baru hubungkan guard ke alur lampiran tugas, bukti keuangan, lampiran
   dokumen/LPJ. Download harus tetap memeriksa scope/versi/audit/digest dan
   hanya menyajikan objek dengan provenance clean terkini; objek historis
   harus diperiksa lewat jalur migrasi sintetis sebelum persetujuan cutover.
   Verifikasi rollback tanpa mempublikasikan file unscanned. Jangan jadikan
   build profil production yang tertutup sebagai bukti bahwa gerbang ini lulus.

## Bukti batas kuota

[Proposal SQL lokal](../database/postgres/proposals/PRODUCTION_ATTACHMENT_QUOTA.md)
lulus 2 pengujian PGlite. QA pada PostgreSQL native dengan 20 koneksi per
skenario menegakkan batas aktor (3), ruang kerja (6) dan global (3 kapasitas
tersisa), total 12 dalam window bersama. Adapter lulus 5 tes terfokus.
Proposal bukan migrasi bernomor dan tidak boleh dijalankan pada target live.

## Bukti unduh dan referensi domain (lokal)

`readProductionAttachment` hanya mengembalikan snapshot byte yang sama dengan
ukuran dan digest baris yang sudah diotorisasi oleh server. Ia menolak sebelum
menghubungi Storage bila bukti clean tidak tersedia, lalu mewajibkan pemeriksaan
mandat/provenance ulang dan audit durable sebelum mengembalikan byte. Lima skenario
unit lulus; adapter unggah terkait tetap lulus 5/5. Typecheck terarah lulus.

[Proposal SQL bukti unduh](../database/postgres/proposals/production_attachment_download_evidence.sql)
memeriksa referensi tugas, bukti keuangan atau arsip yang cocok, workspace, digest,
ukuran, ID kebijakan dan batas waktu pemindaian. Uji PGlite memakai migrasi aplikasi
aktual dan data sintetis; tanpa bucket dan tanpa grant runtime. Fungsi hanya
menjawab cocok/tidak, **bukan** otorisasi mandat, bukti audit atomik, atau izin
hapus. ID kebijakan aktif dan ambang waktu harus dipilih server. Lapisan audit
transactional dan ACL minimal masih perlu diintegrasikan; tidak ada route yang
membaca lampiran production. Untuk cleanup, objek hanya boleh dihapus melalui
[API Storage](https://supabase.com/docs/guides/storage/management/delete-objects),
bukan menghapus metadata lewat SQL.

## Uji engine lokal, bukan layanan produksi

`AYN_TEST_LOCAL_CLAMSCAN_BIN=/path/to/clamscan node --test tests/attachment-scanner/clamscan-local.test.mjs`
lulus 2/2, termasuk ClamAV native 1.4.6 dari paket Debian terverifikasi.
Fixture canary sintetis dan ZIP terenkripsi ditolak; teks biasa diloloskan.
Output ambigu, warning,
batas ukuran dan timeout gagal tertutup. File tidak dikirim ke jaringan.
Uji memakai satu signature sintetis lokal, bukan definisi antivirus mutakhir
atau bukti sebuah layanan production dapat digunakan. Transport daemon tidak
dilanjutkan karena soket lokal dibatasi di lingkungan uji; tidak ada
endpoint atau service binding dalam checkpoint ini. Worker perlu scanner
privat yang terus tersedia, pembaruan definisi tervalidasi, dan batas sumber
daya serta jalur kesehatan yang diverifikasi. Cloudflare Containers berada
pada [Workers Paid](https://developers.cloudflare.com/workers/platform/pricing/);
tidak dipilih karena target Rp0. Jangan mengaktifkan upload sebelum ada
layanan privat tanpa biaya tambahan dan seluruh kontrol lolos uji.

## Inventaris kandidat objek yatim (hanya baca)

[Proposal SQL](../database/postgres/proposals/production_attachment_orphan_review.sql)
hanya menandai objek pada bucket privat yang cocok dengan provenance dan
kebijakan yang dipilih, sudah melewati batas tinjau (minimal 24 jam dalam
fixture), dan tidak punya referensi di tugas, keuangan, maupun arsip.
Referensi di workspace mana pun mencegah penandaan, bahkan jika digest
metadata berbeda. Fungsi menolak peran yang tidak melihat seluruh referensi
karena RLS; tidak mengubah, menonaktifkan, atau menembus RLS. Tidak ada
grant runtime, pengunduhan bytes, perubahan database cloud, atau penghapusan.
Hasilnya bukan izin cleanup. Kunci dan metadata tidak boleh dicetak ke log
umum. Uji PGlite sintetis 1/1 lulus dengan migrasi aplikasi.

Sebelum cleanup nyata diperlukan kebijakan retensi/legal hold, IAM operator,
verifikasi hasil komit/penulisan yang belum pasti, pemeriksaan ulang referensi
dan versi objek sesaat sebelum tindakan, izin penghapusan, serta prosedur
pemulihan. Jangan menghapus baris di `storage.objects`; gunakan
[API Storage setelah otorisasi](https://supabase.com/docs/guides/storage/management/delete-objects).
Yang tidak punya provenance tidak otomatis dianggap yatim atau boleh dihapus.

[Gateway ClamAV privat dan transport Worker](PRIVATE_SCANNER_SIDECAR.md)
sekarang tersedia dan lulus tes lokal. Transport daemon yang diuji berjalan
pada TCP loopback (bukan soket Unix yang ditolak pada uji awal).
Gateway tidak menerbitkan verdict clean tanpa build yang dipin dan
definisi segar. Uji dengan signature resmi pada host yang terotorisasi,
pemasangan Access Service Auth/Tunnel dan ACL/audit/retensi masih wajib.
Tidak ada route atau konfigurasi production yang dinyalakan.
