# Cutover histori V1: bukti offline dan arah pemulihan

**Layout kandidat terbaru: `postgres-v33-0038-0047`.** Gunakan `AYN_HISTORY_EXPECTED_TARGET_LAYOUT=postgres-v33-0038-0047`; jangan ditukar dengan 0044, 0045 atau 0046. `campaign_entry_catalog_bindings` adalah histori native target-only ke-13, termasuk observasi GIS sebagai tabel ke-12. Jika sudah ada catatan native, siapkan backup/restore terpisah; jangan dihapus untuk meloloskan gate. Skema/receipt sintetis bukan izin cutover data nyata.

Dokumen ini bukan izin mengubah data atau merilis production. Jangan gunakan
data nyata tanpa persetujuan terpisah atas sistem sumber, cakupan, waktu,
pembaca yang berwenang, dan perlakuan terhadap setiap kategori. Simulasi
lokal tidak membuktikan cadangan atau snapshot sistem nyata.

## 1. Tetapkan sumber dan satu penulis

- Pemilik data mencatat izin dan daftar workspace/tenant, sistem sumber yang
  berwenang per domain, rentang histori, versi skema, jenis lampiran, serta
  data yang tidak boleh diekspor. Konfirmasi rute/penulis aktif; jangan
  mengasumsikan D1/R2 atau PostgreSQL selalu menjadi sumber utama.
- Buat aturan ekstraksi versi tetap. Catat batas UTC dan watermark konsisten
  untuk transaksi serta objek privat. Jika tidak ada satu watermark atomik
  lintas database/object store, hentikan mutasi seluruh jalur, tunggu
  unggahan/delivery yang sedang berjalan, ambil snapshot tertulis, lalu
  verifikasi tidak ada perubahan sampai inventaris selesai. Bila window
  tidak bisa dipastikan, **stop**; jangan mencampur snapshot.
- Simpan approval, scope, watermark, serta bukti extract di penyimpanan
  operator yang berwenang. Jangan taruh identitas, slug workspace, nama/kunci
  objek, isi, token, URL login, atau byte snapshot di JSON alat, Git atau log.
  Ikuti kebijakan backup, retensi, legal hold, dan akses minimal; hash manifest
  bukan pengganti izin.

## 2. Restore independen, lalu import hanya ke shadow

1. Buat cadangan database konsisten dan inventaris objek privat yang cocok
   dengan watermark. Restore **cadangan sumber**, bukan dump shadow, ke
   lingkungan independen tanpa egress, provider, Cron, dan jalur publik;
   buktikan restore dengan pemeriksaan tabel dan file. Jangan mengisi
   receipt dengan label dari sistem yang sama; tunjukkan bukti restore,
   operator, waktu, dan pemeriksaan yang dapat diverifikasi.
2. Jalankan migrasi dan rekonsiliasi terarah pada shadow terpisah, juga tanpa
   penjadwal/provider/kredensial runtime efektif. Pakai keputusan cakupan
   yang disetujui. Jangan menghapus resources lama.
3. Rekonsiliasi semua tabel terdaftar. Empat tabel Team checklist/checklist
   audit dan Sekretariat surat/audit memiliki uji operasional berbatas pada
   sintetis, bukan importir umum. Semua timestamp, aktor, urutan, scope dan
   versi memerlukan bukti otoritatif. Jika rusak atau tak tersedia, jangan
   menebak atau mengendurkan trigger. Arsipkan sesuai kebijakan bila
   disetujui dan **blokir** parity operasional, bukan mencentang lulus.
4. Enam tabel histori Google pada saat ini **arsip privat saja**. Secara
   terpisah dari bukti restore seluruh tabel sumber, pembanding arsip memakai
   jumlah dan digest proyeksi yang sudah disaring di sumber. Proyeksi ini
   mempertahankan jumlah baris, termasuk baris dengan keluaran identik,
   dan mengikuti [aturan arsip Google](GOOGLE_LEGACY_ARCHIVE.md). Jangan memulihkan grant OAuth,
   token, job atau antrean aktivitas ke tabel runtime. Untuk kebutuhan lain,
   perlukan keputusan eksplisit dan pengujian identitas serta consent; koneksi
   layanan nyata bukan fungsi alat ini. Delapan tabel sesi/koneksi/Push tetap
   kosong pada shadow; restore sumber asli tetap dibatasi sebagai bukti
   pemulihan dan tidak diaktifkan. Dua tabel simulator D1 tidak masuk shadow.
5. Untuk Team, Finance dan arsip, buktikan dua arah: metadata menunjuk objek
   privat yang tepat, tidak ada objek asing/yatim yang disembunyikan, dan byte
   serta digest cocok. Hitung jumlah objek unik dan total byte dari listing
   terikat watermark; jangan menjadikan ETag atau metadata ukuran saja
   sebagai bukti. Jangan menghapus objek demi menghasilkan hitungan bersih.
   Rekam hasil S3/R2/Storage tanpa kredensial atau object key di bukti ini.

Bandingkan digest representasi semantik yang disepakati dan terversi di
ketiga bundel. Normalisasikan tipe, null, ordering, nomor/UTC, relasi
foreign key yang harus dipetakan ulang, dan nama kolom ekuivalen; jangan
membuang field demi membuat digest cocok. Sertakan bukti perbedaan yang
disetujui pada receipt terpisah. SHA-256 suatu manifest tidak mengautentikasi
siapa yang menulisnya; pemilik wajib memeriksa bukti sumber/restore/watermark.

## 3. Pemeriksaan keluaran yang tidak menjalankan migrasi

`node database/postgres/history-cutover-preflight.mjs /path/to/local/evidence.json`

Input adalah JSON lokal: `version:2`, `scope` (digest, approvalDigest,
manifestDigest, watermark, freezeAt UTC ISO dengan milidetik,
dispositionDigest, googleProjection: `google-legacy-redacted-v1`), bundel `source`, `restored`, dan `shadow` (scopeDigest,
watermark, captureAt, environmentDigest, operationReceiptDigest, tables,
attachments, archives); serta `plan`. Seluruh nilai digest/watermark adalah
hex SHA-256. `manifestDigest` adalah `digestCutoverManifest(source)` dengan
kunci diurutkan rekursif sebelum encoding JSON. Setiap tabel berisi
`{rows,digest}`, setiap kategori lampiran `archive|finance|team` berisi
`{objects,bytes,digest}`. `source.tables` dan `restored.tables` memakai
bukti tabel sumber lengkap yang setara secara semantik; `source.archives`
berisi bukti proyeksi tersaring enam tabel Google pada watermark yang sama.
Proyeksi tersebut terikat ke `manifestDigest` dan dibandingkan khusus dengan
`shadow.archives`, keduanya memakai `{rows,digest}`. `restored.archives`
tetap kosong dan tabel runtime Google di shadow tetap tanpa baris impor.
Digest tabel lengkap tidak harus sama dengan digest proyeksi. Jangan memasukkan
isi baris atau kredensial untuk menghasilkan bukti yang bisa dibagikan. Versi
1 ditolak; buat ulang manifest dari bukti yang sah, jangan sekadar mengganti
nomor versi. Nama environment tidak
disertakan; gunakan digest fingerprint berbeda untuk sumber, restore dan
shadow. `plan` mencatat baselineReleaseDigest, rollbackReviewDigest,
forwardRecoveryReviewDigest, exclusiveWriter (true),
beforeWrites (`restore-routing-to-old-writer`), dan afterWrites
(`stop-write-and-reconcile-before-routing`). Bentuk lengkap sintetis ada
di tes `history-cutover-preflight.test.mjs`.

### Shadow dengan migrasi PostgreSQL V3.3

Untuk kandidat penuh `0038–0045`, gunakan receipt `version:3` dengan
`targetLayout:"postgres-v33-0038-0045"` dan jalankan:

```sh
AYN_HISTORY_EXPECTED_TARGET_LAYOUT=postgres-v33-0038-0045 node database/postgres/history-cutover-preflight.mjs /path/to/local/evidence.json
```

Versi 2 tetap untuk layout legacy saja. Layout lama `postgres-v33-0038-0044`
dapat dibandingkan dengan receipt v3 tersendiri, tetapi tidak diterima saat
operator mematok 0045. Pada 0045, sebelas tabel PostgreSQL baru (Campaign register/rencana/audit/tautan/supersession, klasifikasi kas, dan Annual
draft/tinjauan/final/audit ekspor) wajib terdaftar **hanya** di `shadow.tables`,
masing-masing `rows:0` dan `digest:digestCutoverManifest([])`. Ambil bukti
jumlah melalui otoritas pemeriksaan yang dapat melihat inventaris penuh pada
shadow terisolasi; hitungan terfilter oleh role aplikasi bukan bukti tabel
kosong. Tabel tersebut bukan input restore D1 atau kriteria parity hasil impor.

Bila target sudah memiliki histori native, gate shadow baru harus **terblokir**.
Pertahankan data dan buktikan backup/restore PostgreSQL native serta rekonsiliasi
terpisah; jangan hapus, truncate, abaikan, atau mengganti label sumber untuk
membuat bukti lulus. Tabel baru yang belum diperiksa atau layout parsial
juga terblokir.

Exit 2 berarti terblokir. Exit 0 dan `evidence-aligned-not-authorized`
berarti metadata yang diberikan selaras, **bukan** backup benar-benar
dijalankan, approval valid, atau production siap. Alat hanya membaca satu
file; tidak menghubungi database, penyimpanan, atau provider, tidak
menghasilkan bukti sumber, dan tidak memindahkan lalu lintas.

## 4. Arah rollback tergantung kapan penulisan pertama terjadi

- **Belum ada write di target baru:** jika pemeriksaan gagal, bekukan target,
  buktikan watermark/write count tidak berubah, kembalikan routing ke
  penulis lama yang telah disahkan, dan periksa health/Access/storage.
- **Sudah ada atau belum bisa dibuktikan tidak ada write:** hentikan mutasi di
  kedua arah dan scheduler/provider terkait, pertahankan salinan dua sisi,
  tentukan delta DB/objek/outbox terakhir, cocokkan dengan bukti restore, dan
  pakai forward recovery atau rekonsiliasi balik yang disetujui per domain.
  Jangan hanya mengganti Worker/routing; Google/Push tidak dapat di-undo
  secara transaksional. Jangan restore-overwrite basis data aktif atau
  menyalakan dua penulis. Aktifkan satu penulis hanya setelah review.
- Simpan bukti waktu pemulihan, siapa yang menyetujui, satu jalur penulis,
  baseline aplikasi/schema yang kompatibel, dan pertahankan snapshot lama.
  Tidak ada drop, truncate, penghapusan bucket, rollback skema destruktif,
  atau pembaruan production yang didelegasikan oleh runbook ini.
