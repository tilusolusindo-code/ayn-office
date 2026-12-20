# AYN Office · Runbook tindakan pemilik dan operator

**20 Desember 2026 WIB · [matriks 85](V1_V3_ACCEPTANCE_MATRIX.md).** Estimasi di bawah adalah waktu kerja setelah prasyarat siap, bukan SLA vendor atau janji penutupan hari ini. **Tidak ada langkah di sini yang mengizinkan Cron cloud, layanan berbayar, data nyata, perubahan Rekhastha, atau production.** Jangan kirim sandi, TOTP, OAuth/VAPID Secret, DSN, URL bertoken, data pemilih, dokumen mentah, atau dump lewat chat/Git.

**Untuk urutan dan pemicu terbaru, gunakan [checklist manual konsolidasi](OWNER_MANUAL_RELEASE_CHECKLIST_2026-12-20.md).** Bagian historis “Bisa dilakukan sekarang” di bawah merupakan referensi langkah, bukan instruksi memulai UAT/backup/provider sekarang.

## Sudah diperiksa Dot — tidak perlu Anda ulang

- [Staging privat `3e206fe`](https://ayn-office-postgres-staging.adityaluthfifatih.workers.dev/?build=3e206fe) terverifikasi 100%; Worker `37eb32ba-88ad-4673-8d69-a65da42c99e3`, deployment `8ed3945e-0fd8-4368-a44d-2b918b419063`. Access tetap satu akun pemilik + TOTP, preview mati, **0 Cron**, 11 binding, dan Hyperdrive HTTP/runner terpisah. Tidak ada binding/flag Google atau Web Push nyata di versi aktif; simulasi Push saja.
- [Supabase proyek AYN Office](https://supabase.com/dashboard/project/nscbitmsewmixfcojaka) sehat di Singapore, organisasi **Free**, bucket `ayn-office-private` terverifikasi nonpublik. Tidak ada alasan untuk membuat ulang proyek/bucket/Access atau mengubah paket. Ini tidak membuktikan keseluruhan biaya Cloudflare, pemakaian produksi, atau biaya host scanner.
- [Kandidat integrasi `4927624`](STAGING_NEXT_INTEGRATION.md) lulus lokal, **belum dipromosikan**. Versi rollback aktif saat ini yang akan dipin jika ada promosi berikutnya adalah UUID Worker di atas. Tidak ada perubahan cloud dari pemeriksaan ini. Analytics autentik PWA Android sebagai Pimpinan (11.05 WIB), instalasi/standalone Android+iPhone, dan Storage Android **tidak perlu diulang** tanpa regresi. [Bukti fisik sebelumnya](V1_V3_PHYSICAL_UAT_2026-12-20.md).

## A · Bisa dilakukan sekarang, dalam urutan prioritas

### A1. Retest fisik terfokus — V1-24, V1-26, V2-14, V3-04 (parsial)

**Tempat:** [staging privat](https://ayn-office-postgres-staging.adityaluthfifatih.workers.dev/?build=3e206fe). **Konfigurasi:** pakai akun yang sudah ada, perangkat/PWA yang sudah terpasang, mandat Pimpinan pada fixture. Jangan mengubah pengaturan aksesibilitas pribadi hanya untuk meluluskan tes.

1. Catat kode aktual **Profil dan pengaturan → Keamanan dan bantuan → Build staging**. Parameter tautan bukan bukti build di aplikasi terpasang.
2. iPhone: buka Laporan Eksekutif dan input tanggal laporan; buka draf tugas dan input tenggat. Cek tidak ada scroll horizontal, kontrol fokus terbaca, dan teks/ikon tidak terpotong. Tidak perlu menyimpan tugas atau membuat keputusan.
3. Android: bandingkan bar sistem di PWA dan Chrome biasa pada terang/gelap tanpa instal ulang. Kalender Desember, filter **Ruang kerja**: cocokkan satu hari beragenda aktif dan satu hari kosong dengan daftar Agenda; jika fixture perbatasan 00.00 WIB tersedia, catat apakah penanda hanya di hari yang beririsan. Jangan asumsikan angka fixture tidak berubah.
4. Jika tersedia keyboard fisik/desktop, fokuskan tautan lewati navigasi dan tekan Enter sekali; cek fokus pindah ke isi utama tanpa pindah rute/merusak tombol Kembali. Jika tidak tersedia, lewati.
5. Kirim **perangkat/OS, kode build, lulus/gagal per langkah**, dan tangkapan layar terpotong bila gagal. Jangan tampilkan isi pribadi.

**Lulus:** kontrol muat dan fokus dapat dilihat, penanda kalender hanya pada tanggal beragenda aktif, dan perilaku bar fisik terdokumentasi (bar sistem bisa dikendalikan OS). **15–25 menit** total; keyboard opsional +5 menit. Cek ini bukan sign-off role lintas akun.

### A2. Siapkan akun dan klien OAuth Google — V1-05 parsial, V1-06 terblokir

**Tempat:** [Google Auth Platform](https://console.cloud.google.com/auth/overview), [Clients](https://console.cloud.google.com/auth/clients), [Calendar API](https://console.cloud.google.com/apis/library/calendar-json.googleapis.com). **Ditunda sampai UAT final: tidak perlu membuat akun sintetis, memasang Secret, atau memberi consent sekarang.** Pemilik belum menyetujui penggunaan akun pribadi. Buka [prosedur izin dan pembersihan final](GOOGLE_UAT_CLEANUP.md). Pemilik melaporkan proyek `ayn-office-staging`, Calendar API Enabled, klien Web dan redirect staging sudah disiapkan. Akun awal juga berisi kalender pribadi dan kuliah: jangan consent dari akun tersebut. `calendar.events.owned` mencakup seluruh kalender milik akun; fitur daftar kalender juga memakai `calendar.calendarlist.readonly`. Pemilihan kalender hanya membatasi target sinkronisasi di aplikasi, bukan cakupan token Google. Gunakan akun khusus sintetis tanpa kalender pribadi atau kalender berbagi dan tambahkan sebagai Test user. Email Google harus cocok dengan email sesi aplikasi; akses staging akun sintetis perlu persetujuan eksplisit dan mandat minimum.

1. Konfirmasi apakah sudah ada akun Google **khusus uji** dan proyek/klien **khusus staging**. Email Google yang terverifikasi harus sama dengan identitas yang akan diizinkan oleh Cloudflare Access; versi staging saat ini mengizinkan satu akun pemilik saja. Jika akun sintetis berbeda, tandai **perlu persetujuan menambah satu akun fixture** (A7), jangan memakai kalender pribadi sebagai jalan pintas.
2. Dalam proyek staging yang sudah Anda kuasai dan memang disetujui untuk AYN Office, cek Calendar API dan Branding/Audience/Data Access. Jika Audience **External**, pertahankan **Testing** dan masukkan hanya akun sintetis yang disetujui sebagai test user. Jangan publikasi/increase tier; Google Calendar API Standard Tier tidak memerlukan peningkatan ke Scaled. [Kuota Google Calendar](https://developers.google.com/workspace/calendar/api/guides/quotas).
3. Untuk klien **Web application** staging yang sudah ada, cek **Authorized redirect URI** sama persis (trailing slash wajib, tanpa query):
   `https://ayn-office-postgres-staging.adityaluthfifatih.workers.dev/`
   Scopes yang diharapkan repo: `openid`, `https://www.googleapis.com/auth/userinfo.email`, `https://www.googleapis.com/auth/calendar.calendarlist.readonly`, `https://www.googleapis.com/auth/calendar.events.owned`. Jangan menambah scope penuh Calendar. Jika Google menolak domain/URI, catat error tersamarkan; jangan ganti ke domain Rekhastha, mempublikasikan app, atau melewati pemeriksaan domain. [OAuth web Google](https://developers.google.com/identity/protocols/oauth2/web-server) · [Scope Calendar](https://developers.google.com/workspace/calendar/api/auth) · [Testing dan masa berlaku](https://support.google.com/cloud/answer/15549945?hl=en).
4. Buat/pilih **kalender kosong milik akun sintetis** bila tersedia, bukan kalender pribadi atau shared calendar dengan izin edit saja. Balas cukup: **akun fixture siap / perlu akses**, **klien staging ada / belum ada**, **URI diterima / ditolak**, **kalender milik sendiri siap / belum**. Tidak perlu mencetak email lengkap atau client secret. Jika proyek/klien belum ada, minta persetujuan cakupan Google sebelum membuat dari sisi operator.

**Persiapan lulus:** keempat status siap dan Google Console menerima konfigurasi. **15–25 menit** jika proyek ada; persetujuan/akses vendor tidak termasuk. Dot tidak punya koneksi admin Google terverifikasi dan tidak dapat memberi consent bagi akun Anda.

### A3. Siapkan perangkat/jendela Push — V1-21 parsial, V1-22 terblokir

**Tempat:** [staging privat](https://ayn-office-postgres-staging.adityaluthfifatih.workers.dev/) dan notifikasi sistem Android/iPhone. **Sekarang:** catat versi OS dan apakah Android/iPhone sudah memakai aplikasi terpasang; iOS/iPadOS Web Push butuh Home Screen web app dan versi yang mendukung (mulai 16.4), izin melalui tindakan langsung pengguna. Tidak instal ulang. [WebKit Web Push](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/).

Usulkan satu jendela WIB **≤60 menit** di mana dua perangkat siap dan bisa dikunci. Belum perlu klik izin Push uji, membuat agenda pengingat, atau mengisi Secret. Jendela ini hanya kesiapan; **UAT live tetap menunggu** karena jalur nyata saat ini bergantung pada tick runner dan Cron dilarang. **5–10 menit** persiapan.

### A4. Tentukan cakupan resmi GIS — V3-12/G09 terblokir; dependensi G01–G08 dan C03/A05

**Tempat referensi:** [JDIH KPU](https://jdih.kpu.go.id/) (contoh [aturan penetapan 2024](https://jdih.kpu.go.id/peraturan-kpu/detail/CjuK7mYHHzDslSdkUbH1jWlXd2JiaGltL1hra0tSczZKK2Mwcmc9PQ), bukan bukti berlaku untuk tahun lain), [dataset Dapil KPU](https://opendata.kpu.go.id/ds/190), [DPT agregat](https://opendata.kpu.go.id/ds/192), [portal pemilu KPU](https://infopemilu.kpu.go.id/), [BIG Ina-Geoportal](https://tanahair.indonesia.go.id/portal-web/).

1. Tetapkan provinsi/kabupaten/kota yang dianggap prioritas, kode wilayah bila diketahui, tingkat **DPR, DPRD provinsi atau DPRD kabupaten/kota**, daftar Dapil bila sudah diketahui, tahun pemilu dan masa berlaku; bila belum ada versi resmi, sebut **simulasi saja**.
2. Tentukan siapa yang boleh mengesahkan versi resmi, role yang boleh melihat tiap lapisan, granularitas agregat dan aturan penyembunyian sel kecil (usulan; jangan aktifkan sebelum disepakati). Cukup kirim tautan sumber publik/metadata lisensi, **bukan daftar DPT individu**.
3. Dot memeriksa kesesuaian dasar hukum dengan geometri, tahun, CRS, revisi/supersesi, atribusi, hak transformasi/redistribusi per dataset, serta checksum dan cakupan. Dokumen legal bukan poligon; batas administratif BIG tidak otomatis merupakan batas Dapil. Jangan mengambil layer dari [Satu Peta Data KPU](https://satupetadata.kpu.go.id/data_pemilih) untuk penggunaan lain tanpa izin yang sah.
4. Ukur catatan kegiatan dan cakupan, bukan dukungan, preferensi individu, atau peluang menang. Histori sumber tetap append-only.

**Persiapan lulus:** scope/otoritas/versi/hak jelas. **15–30 menit pemilik**. Review teknis **1–3 jam** bila dataset dan izin tersedia; izin penerbit tidak punya estimasi tetap. UAT geometri baru dilakukan sesudah B3.

### A5. Konfirmasi host ClamAV dan kebijakan dokumen — V1-29/V3-14 terblokir

**Tempat:** inventaris host yang Anda kelola; [preflight repo](SCANNER_HOSTING_RP0.md), [ClamAV requirements](https://docs.clamav.net/#recommended-system-requirements). Tidak perlu membeli VPS, menghubungkan server lain, atau mengubah akun Cloudflare.

1. Balas **ada / tidak ada** host Linux x64/ARM64 **privat dan always-on** dengan RAM efektif ≥4 GiB (termasuk batas container), ruang kosong ≥5 GiB di luar OS, Node 24, akses outbound terbatas untuk update definisi, lokasi proses/operator cadangan, dan biaya listrik/traffic tambahan Rp0. Identifikasi kapasitas saja; jangan kirim alamat login, SSH atau token.
2. Tentukan siapa mengelola retensi/karantina, legal hold, akses dokumen, pemulihan dan bukti audit. Jangan kirim lampiran asli. Bila tidak ada host yang memenuhi, tetap terblokir; tidak aktifkan Cloudflare Containers, scanner publik, atau beralih ke Rekhastha.
3. Bila host sudah diotorisasi dan siap untuk pemeriksaan, jalankan `node tools/attachment-scanner/host-preflight.mjs` di host itu dengan pengaturan lokal `AYN_SCAN_SIGNATURE_DIR`, `AYN_SCAN_CLAMD_PORT` loopback, dan `AYN_SCAN_APPROVED_ENGINE`. Berikan hanya hasil PASS atau kode blocker. Jika belum ada instalasi, Dot/operator mengurus B4 nanti, bukan Anda sekarang.

**Persiapan lulus:** host/anggaran/operator jelas, retensi dan cakupan disepakati. **10–20 menit** pemilik. Belum ada host live terverifikasi.

### A6. Tetapkan cakupan histori/rollback — V1-27 parsial, V1-28/V3-05 terblokir

**Tempat:** [cutover preflight](V1_HISTORY_CUTOVER_PREFLIGHT.md), [Supabase AYN](https://supabase.com/dashboard/project/nscbitmsewmixfcojaka), [Cloudflare AYN staging](https://dash.cloudflare.com/). Sekarang ini keputusan inventaris, **bukan izin backup/restore atau ekspor data nyata**.

1. Untuk setiap workspace/domain, tandai **tidak ada histori / arsip saja / perlu operasional**. Tentukan sumber otoritatif (D1/R2 atau PostgreSQL/Storage lain), tanggal dan jenis lampiran serta siapa yang berwenang memeriksa. Bila benar-benar kosong, beri izin terpisah untuk verifikasi hitung baca-saja pada scope itu.
2. Sepakati batas retensi, cadangan yang boleh dipakai, pemilik keputusan freeze dan satu penulis, target restore terpisah serta kebijakan setelah ada tulisan baru. Jangan kirim dump/URL/byte; jangan hapus resource lama.
3. Catat pengecualian: enam histori Google hanya arsip tersaring; jangan pulihkan grant/token/sesi/antrean Push ke runtime. Bukti restore source berbeda dari rollback kode Worker.

**Persiapan lulus:** matriks sumber/cakupan disetujui, tujuan shadow/restore punya operator dan anggaran jelas. **15–25 menit** keputusan; latihan B5 setelahnya. Pada Free jangan asumsi PITR berbayar tersedia; ada panduan [backup Supabase](https://supabase.com/docs/guides/platform/backups), tetapi objek privat perlu dibuktikan terpisah.

### A7. Otorisasi satu akun fixture tambahan jika dibutuhkan — V1-02/V1-26/V2-14/V3-04

**Tempat:** [Cloudflare One](https://one.dash.cloudflare.com/) → Access → Applications → entri AYN Office staging saja; [staging privat](https://ayn-office-postgres-staging.adityaluthfifatih.workers.dev/). Status: mekanisme/fixture lokal tersedia, UAT lintas identitas cloud belum.

Pemilik cukup menyetujui satu akun fixture kedua yang Anda kontrol, mandat minimum PA/role uji sesuai skenario, dan waktu berlaku. Gunakan hanya workspace sintetis. **Jangan ubah policy sekarang**; Dot/operator memasang perubahan minimal setelah persetujuan dan menutup akses sesudah tes. Tidak dibutuhkan akun pribadi/data sendiri untuk menguji lintas tenant. **5–10 menit** keputusan; **15–25 menit** tes B2. Jika tidak ada akun sintetis, biarkan blocker.

### A8. Putuskan batas fitur sebelum penggunaan nyata — V2-09/11/13, V3-08/15/16, C01–C04, A02/A04–A09

**Tempat:** [matriks](V1_V3_ACCEPTANCE_MATRIX.md) dan [roadmap](V2_V3_PRODUCT_ROADMAP.md). Tidak ada pengaturan provider untuk diaktifkan sekarang.

- **Campaign (C01–C04):** tentukan peran/mandat pemilik rencana, petugas dan reviewer, jenis bukti nonpersonal, cakupan wilayah rencana/penyebut coverage, aturan pembatalan/koreksi dan siapa menutup kegiatan. Register/penyelesaian fixture sudah ada; jangan memasukkan data lapangan nyata. **15–25 menit.**
- **KPI/laporan tahunan (V2-12; A02/A04–A09):** untuk setiap indikator pilih nama, unit, sumber, pembilang/penyebut, periode WIB/baseline, target, bukti dan pembaca. Beri satu contoh sintetis. Tetapkan peninjau/pengesah dan cara koreksi append-only, serta siapa boleh ekspor lampiran per divisi/keuangan. Hasil kegiatan bukan dampak sebab-akibat tanpa metode; nol berbeda dari data belum lengkap. **25–40 menit.**
- **AI/OCR/orkestrasi (V2-09/11/13, V3-08/15/16):** putuskan apakah evaluasi lokal Rp0 diizinkan, tipe fixture yang boleh dipakai, reviewer, retensi/legal hold, aksi yang selalu butuh konfirmasi dan kriteria kualitas. Default baca-saja, tidak mengirim dokumen privat dan tidak menjalankan keputusan otomatis. **15–25 menit.**

**Bukti:** keputusan ringkas tanpa data asli/kredensial. Dot meneruskan fixture, idempotensi, audit, kontrak, dan tes tanpa menunggu keputusan untuk penggunaan nyata.

## B · Menunggu persetujuan atau build/skenario yang siap

### B1. OAuth/Push live — V1-06/V1-22

- **Google, setelah kesiapan A2 dan persetujuan aktivasi staging khusus:** Dot menyiapkan artifact staging provider-only dan rollback, bukan owner mengedit versi aktif. Secret staging saja: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_TOKEN_KEY` (32 byte acak dalam base64url tanpa padding; jangan rotasi jika ada koneksi aktif). Masukkan melalui alur administrasi versi yang disetujui; tombol **Deploy** di dashboard Secret mengganti versi yang aktif, jangan dipakai ad hoc. Pakai unggah versi tanpa deployment, lalu periksa nama binding, `GOOGLE_REDIRECT_URI`, akses akun sintetis dan opsi rollback sebelum promosi privat; jangan mencetak nilai Secret. Setelah owner masuk Access/TOTP, Agenda → Google Calendar → Hubungkan, beri consent dari akun sintetis, pilih kalender milik sendiri. Buat satu agenda bersama tanpa peserta/keterangan privat; cek **satu** event; retry/ubah waktu/preview impor jika tersedia; putuskan dan cek grant mati. Aksi manual bisa diuji dengan Cron **mati** setelah persetujuan tersendiri; klaim periodic sync/cancel tick tetap terbuka. **20–35 menit** sesudah akses dan build siap. Gunakan [runbook provider](V1_PROVIDER_OPERATOR_RUNBOOK.md).
- **Push, belum dapat dijalankan di bawah NO Cron:** Dot menyiapkan VAPID staging terpisah (`WEB_PUSH_VAPID_SUBJECT` berupa `mailto:`, `WEB_PUSH_VAPID_PUBLIC_KEY`, `WEB_PUSH_VAPID_PRIVATE_KEY` sebagai Worker Secret (public key 87 karakter, private key 43 karakter, base64url tanpa padding sesuai validator repo)), Hyperdrive runner terpisah, jendela ≤60 menit, mulai ≤24 jam, waktu UTC berakhiran Z. [Cloudflare Workers](https://dash.cloudflare.com/) → Worker staging → Settings. Tidak ada alternatif trigger browser yang mengirim notifikasi nyata pada versi ini. Bila kebijakan di masa depan berubah, langkah pemilik: Pengaturan notifikasi simulasi → aktifkan perangkat → Izin push browser → Agenda lokal → Simpan, kunci dua layar, rekam satu kiriman generik per perangkat, tap benar, tidak duplikat, jam tenang/revoke bila sempat. Hentikan dan rollback kalau tidak tervalidasi; jangan menjadwalkannya sekarang. **Maks. 60 menit** setelah seluruh prasyarat. [Dokumentasi Cron](https://developers.cloudflare.com/workers/configuration/cron-triggers/).

### B2. Kandidat privat berikut dan uji role — V1-24/26/30, V2-14, V3-04, A03

Setelah pin versi Codex yang dipilih dan QA build gabungan, Dot mengurus branch kandidat, artifact, rollback versi, Access satu akun sampai A7 disetujui, secret unchanged, preview dan Cron mati, label SHA, smoke rute lama/baru dan kuota. Jangan memasang SQL fixture menjadi migrasi cloud. Pemilik menguji **delta** GIS/KPI/keyboard yang benar-benar dipromosikan, bukan ulang build lama. Untuk RBAC, owner dan akun fixture kedua login terpisah; periksa role minimum, akses modul fixture, larangan membuka detail workspace lain yang disediakan operator, kemudian pencabutan mandat dan sesi; tidak perlu coba URL data asli. Bukti: build, persona/role, scope, hasil boleh/tolak, pencabutan. **15–25 menit pemilik** setelah setup operator. Kandidat tetap belum live saat penulisan.

### B3. Import resmi GIS dan pembuktian coverage — V3-12, G01–G09, C03/A05

Menunggu A4, izin penggunaan dan data resmi yang cocok. Dot siapkan staging/fixture terisolasi, versi sementara vs resmi, uji CRS/geometri dan atribusi, batas mandat, rekonsiliasi jumlah per lapisan, perlakuan titik tepi/di luar, perbandingan split/merge dan replay versi lama tanpa mutasi fakta. Pemilik/pengesah meninjau definisi dan coverage, konfirmasi tidak ada inferensi atas dukungan dan tidak ada data individual. **15–25 menit pemilik** setelah QA teknis. Aktivasi resmi bukan tindakan test HP.

### B4. Operasikan scanner staging privat — V1-29/V3-14

Setelah A5: Dot/operator menyiapkan ClamAV terverifikasi dan [FreshClam](https://docs.clamav.net/manual/Usage/SignatureManagement.html) untuk definisi resmi; gateway/clamd **loopback** melalui [Cloudflare Tunnel](https://developers.cloudflare.com/tunnel/) dan [Access Service Auth](https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/) khusus mesin pada staging, bukan bypass. Jika transport belum dihubungkan, jangan tambahkan binding scanner Worker secara manual. Pagar repo: batas objek/stream 5 MiB, `AlertEncrypted yes`, `AlertExceedsMax yes`, `MaxScanTime 2500`, `MaxThreads 2`, `MaxQueue 4`, gateway 4 detik, definisi ≤48 jam. Tidak ada Cron baru. Bukti: file sintetis bersih lulus, canary aman/timeout/signature usang/mismatch gagal tertutup, izin lintas scope ditolak, audit/objek yatim/rollback cocok. Setup **1–3 jam operator** setelah host sah + observasi fungsi/reload; review pemilik **10–15 menit**. [Gerbang lampiran](V1_PRODUCTION_ATTACHMENT_GATE.md).

### B5. Backup, restore, penerbitan laporan dan production

- **V1-28/V3-05:** setelah A6 dan persetujuan terpisah, operator ambil cadangan konsisten dengan watermark; restore sumber ke environment independen tanpa egress, provider atau jadwal; bandingkan jumlah/digest tabel, relasi/UTC dan byte objek privat; shadow berbeda dan penulis tunggal; lakukan latihan rollback kode serta pemulihan data terpisah. Checker atau rollback Worker tidak membuktikan restore. **1–3 jam operator** untuk latihan kecil yang terotorisasi; **10–20 menit** review pemilik, ukuran nyata bisa menambah waktu.
- **A06–A11/V3-08/15/16:** baru setelah definisi/pengesahan A8 dan backend siap. Operator siapkan role, sumber/watermark dan draf-snapshot-final, validasi PDF/Excel dari snapshot yang sama, koreksi versi baru, dan audit unduh. Analitik 03.00 → laporan 06.00 WIB tetap **rehearsal lokal saja**; tidak mengaktifkan Cron. Pemilik review satu laporan sintetis, rujukan, definisi, batas cakupan dan versi; **20–30 menit** saat tersedia.
- **V1-30:** keputusan release paling akhir setelah semua gerbang wajib, owner/UAT, biaya Rp0, keamanan, dan restore/rollback terbukti. **Production NO-GO**; tidak ada tombol, billing, DNS, deploy, atau langkah owner production sekarang.
