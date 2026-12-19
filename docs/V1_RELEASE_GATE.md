# AYN Office V1.0 · Kandidat rilis privat

Status: **kandidat tersedia di staging privat untuk UAT, belum siap production**. Halaman ini memisahkan bukti
lokal dari bukti cloud dan perangkat fisik. Jangan menganggap staging sebagai
production atau mengubah guard untuk membuat demo terlihat lengkap.

## Baseline dan batasan

- Branch integrasi: `feat/v1-release-candidate` dari `6191430`. Riwayat ini sudah
  mencakup HEAD Codex `a6804df`; 0001–0030 cocok byte demi byte. 0031–0036 adalah
  tambahan Dot yang sudah diterapkan hanya pada staging. Tidak ada cherry-pick
  ulang, migrasi ulang, cutover data, atau perubahan ke main/Codex.
- Gunakan Worker staging privat yang ada, Supabase PostgreSQL/Storage privat
  yang terisolasi dan runner Push Hyperdrive terpisah. Jangan membuat ulang
  Zero Trust, memakai vendor berbayar, atau menghapus D1/R2 sebelum cutover.
- Lingkungan, identitas uji, kalender, dokumen dan transaksi hanya sintetis,
  kecuali identitas Access pemilik yang sudah digunakan untuk autentikasi.
  Jangan menyalin rahasia maupun hasil identifikasi pengguna ke repo.

## Perubahan dan cara mencoba

- **Beranda:** ringkasan agenda, persetujuan, tugas, kas organisasi, dan
  notifikasi memakai API yang sama dengan modul terkait; kosong, gagal, dan
  sedang dimuat berbeda. Kas bukan angka estimasi atau pagu. Angka bertanda
  `+` hanya batas bawah dari halaman pertama. Agenda memakai zona perangkat
  seperti kalender yang ada. Kotak aktivitas memakai pemberitahuan akun.
- **Navigasi:** gunakan Beranda, Agenda, Tugas, Persetujuan, dan Menu di HP.
  Di desktop gunakan sidebar. Tombol kembali tidak mengakhiri sesi. Pilih
  Akun & pemasangan untuk memasang PWA atau mengakhiri sesi aplikasi.
- **Identitas visual:** logo menggunakan file WebP asli tanpa digambar ulang.
  Judul Ringkasan kantor dan pasangan warna teks/latar ditetapkan untuk mode
  terang dan gelap. Modul internal memakai tema, kontrol, dan struktur yang
  konsisten tanpa mengubah aturan persetujuan/transaksi.
- **GIS:** Agenda memakai lokasi katalog yang dipilih, bukan lat/lon yang
  diterka dari alamat. PORA memakai peta lokal, wilayah, status, dan fallback
  daftar. Geometri dan titik adalah sintetis, bukan batas administrasi resmi,
  lokasi kantor aktual, atau layanan petunjuk arah. Tidak ada pengiriman
  lokasi privat ke penyedia tile/geocoding. Data aktual dan kedalaman
  kecamatan/kelurahan memerlukan sumber berlisensi yang disetujui.
- **Provider & perangkat:** lihat [langkah aktivasi dan pengujian terpisah](STAGING_PROVIDER_UAT.md).
  Data staging hanya melalui [fixture dan matriks UAT terarah](V1_STAGING_UAT.md);
  identitas kedua tidak dibuat otomatis dan tidak boleh menyetujui pengajuan
  atas nama pemilik yang sama.
- **Histori:** latihan terakhir mencakup 48 tabel dan lima objek sintetis,
  antara lain bukti keuangan rekonsiliasi, lampiran LPJ, snapshot keuangan,
  audit, komentar, dan notifikasi Team Office terkait. Transfer tiga generasi, persetujuan administratif, dan riwayat anggaran menjaga audit, kotak masuk, dan snapshot LPJ.
  Masih ada 10 tabel histori
  PostgreSQL yang belum diverifikasi. Ini bukan importir umum/live. Sebelum cutover: setujui
  cakupan domain, inventaris, urutan lintas event, rekonsiliasi dan pemulihan.

## Peta cakupan roadmap

| Cakupan blueprint | Ada pada kandidat | Batas bukti atau pekerjaan tersisa |
| --- | --- | --- |
| V0.1 · Access, undangan, PWA | Gating Access yang ada, sesi dan mandat PostgreSQL, manifest dan service worker privat | UAT pada versi staging yang sama dan pemasangan perangkat fisik. |
| V0.2 · Executive, PA, kalender | Ringkasan dan agenda hidup, OAuth/Meet, antrean sync PostgreSQL dan peninjauan konflik | Tes provider tiruan, bukan consent Google sungguhan atau Cron aktif. |
| V0.3 · Tim, mandat, notifikasi | Tugas, delegasi, checklist, komentar, persetujuan, sejarah mandat dan notifikasi berlingkup | UAT lintas identitas memerlukan PA/pemeriksa sintetis kedua; satu pemilik tidak boleh memainkan kedua sisi persetujuan. |
| V0.4 · PORA dan GIS | Program, event, kepanitiaan, pencabutan saat event ditutup, peta lokal dan filter | Katalog serta batas wilayah sintetis; alamat bebas tidak dipetakan tanpa koordinat yang sah. |
| V0.5 · Keuangan, sekretariat, LPJ | Jalur buku kas/RAB/penggantian, register surat, dokumen berversi, PDF/CSV, lampiran privat pada staging | UAT byte/izin Storage dan kontrol upload production masih terbuka. |
| V0.6 · CMS dan demo | Draf, tinjauan lintas identitas, ekspor snapshot privat, saldo/order sintetis | Tidak ada publikasi live, voucher/uang nyata, atau situs resmi yang disentuh. |
| V0.7 · Operasi data dan Push | Latihan sintetis lokal D1/R2 dipertahankan; latihan rekonsiliasi PostgreSQL dan seed UAT; runner Push terpisah | Belum membuktikan pemulihan histori penuh, provider nyata, atau aktivasi produksi. |
| V0.8 · Mobile/a11y/performa | Tema terang/gelap, kontrol keyboard/sentuh, penanganan gagal, modul privat dan GIS dimuat terpisah | Perangkat nyata tetap dibutuhkan untuk bukti PWA. |
| V0.9/V1.0 · Integrasi, release | Branch V1 mengandung kedua riwayat; ada uji PostgreSQL dan profil build produksi tertutup | Kandidat UAT bukan persetujuan atau kesiapan production. |

Audit append-only dan riwayat domain yang sudah ada dipertahankan.
Tidak ada endpoint audit lintas-workspace baru dan tidak ada perubahan
retensi data operasional tanpa persetujuan.

## Bukti kandidat staging

Kode `6284e88` aktif pada Worker `cfb3a44a-fce8-415a-bb69-dd21e039bc46`.
120 skenario Vitest, 12 native PostgreSQL, 15 seed/paritas lampiran, dan
50 skenario browser terverifikasi; skenario timeout/fixture lama dijalankan
ulang secara terarah. Uji kontras checklist gelap lulus. Lima rute staging
anonim mengarah ke Access; bukan bukti UAT setelah login. Tidak ada
aktivasi Google, provider Push atau Cron, atau cutover production.
Versi rollback serta detail hasil ada pada [HANDOFF](HANDOFF.md).

## Gerbang menuju persetujuan final

- [ ] UAT terautentikasi pada versi staging yang diperiksa: MFA, isolasi
      workspace/mandat, seluruh alur inti dan upload/download byte sintetis.
- [ ] Consent Google Calendar identitas dan kalender uji, sync/Meet, perubahan
      konflik, pencabutan dan Cron PostgreSQL. Tidak memakai kalender kerja.
- [x] PWA terpasang dan terbuka standalone di Android/iPhone nyata pada staging hotfix.
- [ ] Uji Push dua perangkat, layar terkunci, jam tenang, tidak ganda
      dan pencabutan akses.
- [ ] Keputusan cakupan data historis dan rekonsiliasi penuh sebelum peralihan.
- [ ] Build runtime PostgreSQL production tanpa demo/fallback dan tanpa rute
      aktif; konfirmasi isolasi secret dan runner. Upload production harus
      mempunyai deteksi berkas berbahaya, retensi dan pembatasan yang disetujui
      sebelum diaktifkan. Pembukaan Push production harus terpisah dari mode
      demo dan diuji.
- [x] Uji rollback versi Worker staging dan verifikasi Access setelah pemulihan.
- [ ] Konfirmasi arsitektur, biaya tambahan Rp0, strategi pemulihan data,
      serta izin untuk langkah production yang terikat hasil seluruh gerbang.

## Deployment dan rollback

Hanya setelah bukti terarah lulus, publikasikan versi staging pada Worker
yang sudah ada dan pastikan kebijakan satu pemilik dengan MFA, URL preview
tertutup dan provider/Cron mati sampai jendela uji disetujui. Jangan
mengekspor nilai secret. Periksa audience dan Hyperdrive per target,
role API dan pemroses terpisah, dan Storage privat. Verifikasi root,
aset logo, manifest, service worker, dan API ditolak sebelum autentikasi.

Simpan deployment dan versi Worker aktif sebelum setiap perpindahan.
Jika ada regresi, hentikan Cron uji atau tutup rute yang terdampak sebelum
mengembalikan versi lama. Verifikasi kembali Access dan rute privat.
Rollback Worker tidak membatalkan penulisan PostgreSQL, objek Storage,
atau Google Calendar. Hentikan penulisan dan rekonsiliasi perubahan sejak
snapshot sebelum mengarahkan ulang lalu lintas ke penyimpanan lama.
Jangan hapus resource rollback atau jalankan migrasi balik destruktif.

## Bukti lanjutan setelah deployment UAT

- Rollback versi Worker staging dan pemulihan 100% ke kandidat telah diuji.
  Health tanpa autentikasi tetap diarahkan ke Access setelah pemulihan.
  Ini tidak membuktikan rollback data atau profil produksi.
- Bucket privat dan RLS objek diperiksa tanpa membaca isi. Uji browser
  aktual harus memakai [checklist pemilik](V1_OWNER_UAT.md).
- [Gerbang produksi lampiran](V1_PRODUCTION_ATTACHMENT_GATE.md) sekarang
  memiliki adapter gagal-tertutup dan proposal kuota atomic yang diuji.
  Bukti unduh lokal juga menolak provenance yang hilang/kedaluwarsa, scope
  yang berbeda dan byte yang berubah. Scanner, ACL, retensi, audit atomik
  serta pembukaan unduh pada runtime masih belum aktif.

## Integrasi frontend yang dikerjakan Codex

- `feat/v1-premium-ui` dibuat dari checkpoint Dot `1d6386c` untuk Codex.
  Dot tidak menulis kode UI di cabang tersebut; pekerjaan release gate tetap
  pada `feat/v1-release-candidate`.
- Setelah desain disetujui, tinjau diff dari basis bersama. Pertahankan logo
  asli, cek perubahan kontrak/dependensi dan pisahkan perubahan backend yang
  tidak diotorisasi. Integrasikan pada kandidat sebelum regresi final.
- Readiness production tetap menunggu persetujuan desain, gerbang backend,
  satu regresi terintegrasi, dan hasil UAT. Tidak ada merge/deployment sekarang.

## Bukti rollback database dan PWA sebelum integrasi desain

- Rehearsal PGlite `node --test tests/postgres/v1-additive-rollback.test.mjs`
  membandingkan akses agenda, mandat dan keuangan pada schema 0030 sebelum
  dan sesudah penambahan 0031–0036, mempertahankan data/audit yang dikomit,
  membatalkan penulisan gagal dan memeriksa isolasi runner. Bukan
  rollback database/Worker cloud dan tidak mengarahkan runtime ke D1.
- `node --test tests/pwa/service-worker-browser.test.mjs` pada Chromium
  nyata membuktikan service worker baru menunggu tab lama selesai, tidak
  mengisi CacheStorage, dan tidak menyajikan isi privat saat offline.
  Instalasi perangkat fisik dan pengamatan staging setelah login tetap terbuka.

Uji scanner native lokal membuktikan transport proses terhadap fixture
sintetis; tidak ada layanan scanner production atau definisi terkini yang
divalidasi di cloud. Storage production tetap tertutup.

## Guard pengiriman provider sebelum UAT

- Push tidak mengirim dari lease yang habis atau dengan sisa ≤10 detik,
  dan klaim dapat dikembalikan tanpa menghabiskan retry bila belum mengirim.
- Google tidak memulai mutasi provider bila lease tidak cukup untuk jatah
  transport; simulasi event diterima tetapi HTTP 503 direkonsiliasi dengan ID
  tetap, tanpa POST kedua.
- Masing-masing lulus satu tes PGlite dengan fixture/transport sintetis.
  Tidak membuktikan exactly-once saat provider mengambil efek tanpa konfirmasi,
  koneksi Google sungguhan atau notifikasi terlihat di perangkat.

## Readiness lingkungan dan prosedur

Pembacaan Cloudflare selama pekerjaan ini mengonfirmasi staging masih
100% pada versi `cfb3a44a-fce8-415a-bb69-dd21e039bc46`. Nama Worker
yang ditetapkan oleh profil build (`ayn-office-postgres-production`)
mengembalikan 404 pada akun AYN; itu tidak menyimpulkan kondisi resource
lain. Jangan membuat resource sebelum target nyata dan cakupan biaya
diverifikasi. Lihat [runbook produksi dan pemulihan](V1_RELEASE_RUNBOOK.md).

## UAT Android dan tindak lanjut PWA

Pemilik berhasil login serta mengunggah dan mengunduh file sintetis di
Android. Verifikasi baca-saja menemukan metadata checksum/ukuran yang cocok,
objek di bucket privat, dan audit unduh untuk variasi nama `(1)`. Ini bukan
uji lintas workspace atau pembandingan file unduhan independen. Sebelum patch, Chrome hanya
menawarkan pintasan. Fix manifest privat memakai
cookie dari sesi yang sudah sah; lulus di Chromium lokal dengan fixture
Access. Tidak membuka manifest, ikon, service worker, atau halaman untuk
pengunjung anonim. Pemasangan iPhone diverifikasi sesudah uji Android.

Hotfix staging aktif pada versi `0a148d94-0dd1-4cde-906b-c2cab733f70a` dari patch
`40d484b8cda027e241530ebf92c4161fb7cdb44a` yang mempertahankan pratinjau visual Codex. Enam rute anonim
(halaman, manifest, service worker, dua ikon, API) tetap mengarah ke Access
(302); satu pemilik, TOTP, preview tertutup dan Cron kosong tetap terverifikasi.
UAT fisik setelah hotfix: **Android lulus**. Pemilik mengonfirmasi instalasi
PWA asli dan peluncuran standalone dari ikon tanpa bilah alamat Chrome.
UAT iPhone juga **lulus**: login, pemasangan dan mode standalone dilaporkan
pemilik. Push perangkat dan regresi final tetap terbuka. Tidak ada deployment
production.

Arsip sintetis dan tinjauan objek yatim lulus tes lokal, tanpa menutup
paritas operasional atau izin cleanup. [Rencana integrasi Codex](V1_VISUAL_INTEGRATION.md)
hanya perbandingan baca-saja; menunggu persetujuan visual. Google/Push nyata, konfigurasi scanner privat, dan regresi kandidat final
tetap gerbang sebelum production.

Bukti lanjutan: empat tabel surat/checklist lulus replay sintetis terpisah;
enam tabel Google lulus dry-run metadata saja. [Scanner privat](PRIVATE_SCANNER_SIDECAR.md)
lulus lokal pada daemon native, tetapi host always-on tanpa biaya tambahan,
signature resmi live, dan binding/ACL production belum terverifikasi.
[Preflight provider](STAGING_PROVIDER_PREFLIGHT.md) lulus tanpa membaca
nilai secret; consent Google, iPhone, Push nyata dan persetujuan desain
masih terbuka. Tidak ada perubahan staging atau deployment production.

Guard jendela Push staging kini diuji lokal dengan awal/akhir UTC (maksimal
60 menit). Tidak memulai pengiriman jika jendela hilang, belum dibuka, atau
habis. Google dan Push staging masih nonaktif, role runner terpisah, Cron
kosong. Belum ada aktivasi, pengujian provider nyata, atau perubahan UI.

[Runbook go/no-go](V1_RELEASE_RUNBOOK.md) kini menghubungkan validasi
[scanner Rp0](SCANNER_HOSTING_RP0.md), [persiapan provider](V1_PROVIDER_OPERATOR_RUNBOOK.md),
[cutover histori](V1_HISTORY_CUTOVER_PREFLIGHT.md), dan [dry run desain](V1_VISUAL_INTEGRATION.md).
Satu [checklist pemilik](V1_OWNER_UAT.md) memisahkan tindakan saat ini dari
uji setelah staging siap. Status production tetap ditahan.

## Kandidat integrasi UI menunggu persetujuan

Preview dari `feat/v1-ui-finalization` mempertahankan Codex `da7b7d9`
dan backend Dot `5354563`. Tes frontend terfokus lulus pada build sintetis,
termasuk manifest privat, WIB, navigasi, lokasi eksplisit, fungsi yang
dibawa sumber desain, dan penyesuaian modul internal. 
[Preview UI](V1_UI_PREVIEW.md) belum merupakan rilis staging baru atau
persetujuan desain. Google/Push nyata, scanner privat dan cutover data
tetap belum lulus. Production menunggu persetujuan final yang eksplisit.
