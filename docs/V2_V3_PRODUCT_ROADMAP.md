# AYN Office · Product blueprint dan roadmap V2/V3

> Ringkasan status yang paling baru ada di [matriks 85 kriteria](V1_V3_ACCEPTANCE_MATRIX.md) dan [peta backlog](V1_V3_ACCEPTANCE_BACKLOG_2026-12-20.md). Tabel status di dokumen roadmap ini adalah baseline historis saat scope disepakati, bukan status rilis terkini.

**Basis keputusan.** Pemilik mengunci desain V1 pada `3ceab00`, menerima increment `04604c9`, meminta V2/V3 dilanjutkan, dan menerima checkpoint `25151bb`. UAT utama Android `04604c9` telah dicatat; desain V1 tetap dikunci. Rencana percakapan sebelumnya menetapkan sasaran hari ini dan usulan **V2 Intelligent Office** / **V3 Executive OS**. Nama dan rumpun fitur usulan itu dipakai sebagai arah kerja, bukan klaim bahwa spesifikasi rinci pernah disahkan atau pekerjaan selesai. Roadmap operasional di bawah membedakan pekerjaan yang bisa diteruskan dari keputusan yang masih diperlukan. Syarat V1 tidak turun dan [checklist manual V1](V1_DESIGN_LOCK_RELEASE_CHECKLIST.md) tetap berlaku.

Prioritas: **P0** dikerjakan tanpa provider/hosting/data nyata; **P1** sesudah kontrak dan pengujian sintetis siap; **P2** tertahan persetujuan, kapasitas atau integrasi live. Status: **Ada** = tersedia dengan bukti disebutkan, bukan otomatis production; **Parsial** = fondasi/increment tersedia tetapi kriteria belum tertutup; **Belum** = fitur belum ada, atau gerbang live belum dijalankan.

## V2 · Intelligent Office

| Milestone / fitur | Status awal & prioritas | Ketergantungan | Acceptance criteria |
| --- | --- | --- | --- |
| **V2.1 · Operasional harian:** cari program/event PORA; perihal/nomor/pihak surat; dokumen/template | **Ada**, P0. `04604c9`, hanya halaman yang dimuat. | API dan role V1. | Hasil hanya dari halaman/mandat aktif; keadaan kosong menyebut batas halaman; detail, paging dan aksi lama tidak rusak. |
| **V2.2 · Alur kerja dan pelaporan:** antrean tindak lanjut kas; paket agenda kerja; ringkasan kantor yang dapat ditelusuri | **Parsial**, P0. Persetujuan, buku kas/RAB/ekspor, agenda WIB dan LPJ sudah ada. Antrean dan ekspor agenda merupakan increment terpisah. | Data yang sudah disahkan oleh API; tanpa Google, Push, scanner atau histori. | Antrean hanya menampilkan aksi yang dikembalikan server; filter tidak mengubah saldo. Ekspor atas tindakan pengguna hanya mencakup agenda aktif berlingkup kantor dari hari WIB yang dipilih; tidak mengekspor catatan, lokasi, atau agenda pribadi; tidak mengklaim lengkap bila ada halaman belum dimuat. Angka laporan lain harus memiliki sumber, tanggal dan definisi yang dapat diperiksa. |
| **V2.3 · Intelligent Document dan kolaborasi lintas divisi:** temukan, gunakan, dan tinjau dokumen; tugas/agenda/PORA berdasar mandat | **Parsial**, P1. Register, template, riwayat, disposisi, checklist, pengalihan dan pencarian dasar tersedia. Metadata dan klasifikasi dasar tersedia; ekstraksi seperti OCR Rp0, ringkasan yang diotorisasi, pencarian semantik, retensi otomatis, dan perutean cerdas belum ada. | Kontrak dokumen, izin terpisah untuk data teks/file; pembatasan scanner untuk byte nyata tetap wajib. | Dokumen tidak keluar dari workspace; keputusan disposisi/approval dapat diaudit; tidak ada lintas divisi tanpa mandat. Tafsir atau ringkasan otomatis tidak menjadi fakta maupun keputusan final tanpa tinjauan manusia. |
| **V2.4 · AI Assistant dan Executive Intelligence Dashboard:** briefing, analitik dan rekomendasi | **Belum** untuk AI; **Parsial** untuk briefing dan metrik deterministik. P1 untuk agregat tanpa AI; P2 untuk model/provider. | Definisi KPI pemilik, data berizin, provenance angka, kebijakan privasi dan jaminan Rp0. | Tampilkan sumber/ruang lingkup data, bedakan angka riil dari saran, jangan memakai data lintas mandat. AI hanya baca pada fase awal dan tidak mengirim data privat ke provider tanpa persetujuan. Tidak ada transaksi, disposisi atau keputusan otomatis. |

**Keluar V2:** fungsi P0/P1 yang disepakati lulus uji desktop/mobile sintetis, UAT operator menegaskan alur dan RBAC, checkpoint tercatat. Fitur P2 yang belum tersedia tetap tercantum sebagai tertahan; tidak boleh dinyatakan selesai hanya dari hasil pencarian.

## V3 · Executive OS (baseline)

| Milestone / fitur | Status awal & prioritas | Ketergantungan | Acceptance criteria |
| --- | --- | --- | --- |
| **B-V3.1 · Stabilisasi dan Enterprise Security:** kesiapan kandidat, isolasi runtime, pemulihan | **Parsial**, P0. Pemeriksa artefak tertutup dan runbook tersedia, kontrol akses V1 dipertahankan. | Build fixture yang dipin, target Access/Hyperdrive yang terpisah, audit dan bukti restore. | Kandidat gagal tertutup jika ada preview/binding tak diizinkan, tidak menampilkan secret, dan keterlacakan SHA/log tersedia. Sesudah build staging lokal terbaru, jalankan `pnpm qa:frontend-candidate` agar kesalahan tipe/UI tidak lolos seperti pada increment sebelumnya. Uji anggota tak berhak serta rollback terpisah dari rollback data. Pemeriksa artefak saja bukan hasil uji live. |
| **B-V3.2 · Command Center dan Organizational Management:** ringkasan eksekutif, jejak mandat, koordinasi lintas modul | **Parsial**, P1. Beranda, IAM, register dan audit domain sudah ada; orkestrasi lintas modul dan command center lanjutan **belum** ada. | V2.2–V2.4, definisi KPI dan kontrak action lintas modul, hierarki mandat. | Hubungkan aksi ke detail sumber yang sah; ringkasan tidak bocor ke role yang tak berhak. Aksi konsekuensial butuh keputusan eksplisit, idempotency, audit serta batas scope. Jangan merombak Beranda V1. |
| **B-V3.3 · Smart GIS dan Digital Secretariat:** wilayah operasional dan jejak dokumen menyeluruh | **Parsial**, P1 untuk fixture, P2 untuk operasi nyata. Peta sintetis dan register dokumen sudah ada; layer operasional dan bukti pemindaian nyata **belum** tersedia. | Dataset wilayah berlisensi/terverifikasi, privasi koordinat, scanner privat dan retensi, tanpa layanan berbayar. | Marker dan batas terlihat tanpa WebGL; filter waktu/wilayah, lapisan dan agregasi cakupan Agenda/PORA mengikuti data berizin. Data operasional punya tahun/CRS/lisensi/atribusi; tidak melacak individu atau mengirim koordinat ke pihak luar tanpa izin. Dokumen tetap privat dan upload nyata gagal tertutup tanpa bukti scan/provenance. |
| **B-V3.4 · Executive AI dan Intelligent Workflow:** saran keputusan dan koordinasi terukur | **Belum**, P2. Tidak ada klaim model aktif atau langkah otomatis. | V2.4 lulus, kontrak aksi B-V3.2, kebijakan data, model/provider disetujui. | Saran bisa dilacak atau ditolak; embedded instruksi dari dokumen/pihak luar tidak menjalankan aksi. Persetujuan, mandat dan audit tetap memegang kendali; tidak ada data produksi pada fixture. |

**Keluar V3:** bukti runtime dan UAT seluruh scope yang disepakati, anggaran frontend, recovery/replay terverifikasi, dan daftar batasan nyata. V3 bukan izin untuk production atau untuk melewati gerbang V1.

## Kemajuan acceptance criteria · 20 Desember 2026 WIB

| Milestone | Bukti/keterbatasan terbaru |
| --- | --- |
| V1 | [UAT visual Android](V1_ANDROID_UAT_2026-12-20.md) sebagian besar lulus dan agenda sintetis tersimpan. Koreksi browser untuk kalender, penghitung Tugas, waktu Notifikasi, peta, tema aplikasi dan ikon PORA tidak menggantikan retest OS/keyboard/kalender pada HP atau UAT visual iPhone. PWA fisik dan Storage sebelumnya lulus. Google/Push nyata, scanner privat, histori/restore production terbuka. |
| V2.1 | Pencarian PORA/Sekretariat tersedia di staging, hanya pada halaman yang dimuat. |
| V2.2 | Ekspor agenda kantor, antrean kas berizin dan antrean Tugas mengikuti cakupan API; laporan menampilkan sumber/definisi serta batas halaman. Browser sintetis lulus. Belum ada alur otomatis lintas divisi. |
| V2.3 | Facet arsip dan penelusuran versi template tersedia; pencarian semantik, OCR, ringkasan berizin dan retensi otomatis belum tersedia. |
| V2.4 | Laporan baca-saja untuk pimpinan/PA pada mandat kantor menunjukkan agenda WIB, status Tugas dan persetujuan; kas organisasi hanya bagi pimpinan. Tidak ada AI atau rekomendasi otomatis. |
| B-V3.1 | Kandidat staging privat lewat typecheck/budget, binding yang diizinkan, dan verifikasi Access/TOTP. Pemulihan konfigurasi/data production tetap belum terbukti. |
| B-V3.2 | Ada fondasi command center baca-saja dan tautan ke modul; jejak aksi lintas modul, idempotensi untuk aksi tersebut, dan organisasi lanjutan belum lengkap. |
| B-V3.3 | Peta tanpa WebGL memakai lapisan Agenda kantor/PORA, pilihan wilayah/tanggal WIB dan detail lokasi; geometri tetap sintetis, bukan data wilayah operasional. Penelusuran sumber dokumen adalah increment sekretariat, bukan bukti scan/retensi. |
| B-V3.4 | Belum tersedia; tidak ada model atau otomasi aksi yang aktif. |

### Increment tindak lanjut dan koordinasi

- **V2.2:** Draf tugas tindak lanjut menggunakan judul saja. Pengguna memilih penerima/tenggat dan meninjau sebelum simpan; jika respons hilang, aplikasi menyediakan retry dengan ID dan payload identik. Tidak membuat relasi backend yang belum ada, tidak menyalin isi tugas, dan tidak menjalankan otomasi.
- **V2.3:** Pencarian literal pada teks versi tersimpan yang sedang terbuka berjalan di perangkat. Hanya versi yang diotorisasi; tidak ada pengindeksan lintas arsip, pembacaan lampiran, OCR, atau layanan AI. Penelusuran versi template tetap tersedia.
- **B-V3.2:** Laporan menampilkan tindakan yang benar-benar tersedia dari halaman data, dan membuka detail setelah modul sumber memeriksa ulang hasil API untuk mandat yang sama. ID detail tidak disimpan ke URL/penyimpanan, tidak ada keputusan otomatis. Daftar mandat langsung berizin menampilkan tenggat 7/30 hari; bukan daftar seluruh organisasi.
- **B-V3.3:** Komparasi PORA/Agenda kantor berjalan pada tanggal WIB yang sama, mencatat angka masing-masing halaman menurut wilayah dan menghitung titik bersama sekali. Keduanya harus selesai sebelum angka gabungan tampil. Tidak memakai agenda pribadi, geocoding, pengiriman data atau batas wilayah resmi.
- **V2.4/B-V3.4 dan B-V3.1:** model/otomasi belum dinyalakan, metrik/saran baru masih perlu keputusan, dan pemulihan production tidak bisa disimpulkan dari rollback staging. [Daftar blocker manual V1–V3](V1_V3_MANUAL_GATES.md).

### Increment UAT fisik berikutnya

- **V1:** Android meluluskan scroll dengan keyboard, penghitung Tugas dan waktu Notifikasi. iPhone 11 meluluskan safe area/dark mode dan empat alur yang dicoba. Kalender diperiksa terhadap dua tanggal beragenda kantor di workspace sintetis; CSS yang mewarnai tanggal kosong dikoreksi. Retest koreksi UAT perangkat dan bar sistem tetap terbuka. 
- **V2.3:** Compare dua versi tersimpan memeriksa ulang izin untuk keduanya, lalu menampilkan perubahan teks terbatas secara lokal. Tidak membuka lampiran, OCR, maupun mengirim data.
- **B-V3.2:** Riwayat serah terima membedakan menunggu, diterima, atau ditutup dari halaman undangan tersedia; tidak menyatakan mandat penerus masih aktif. Tidak ada aksi otomatis.
- [Bukti UAT fisik dan pemeriksaan baca-saja](V1_V3_PHYSICAL_UAT_2026-12-20.md) · [daftar blocker manual terpadu](V1_V3_MANUAL_GATES.md).

## Urutan kerja hari ini

1. Pertahankan bukti [UAT Android pada `04604c9`](V1_ANDROID_UAT_2026-12-20.md). Kembangkan P0 pada branch V2/V3, simpan checkpoint terpisah, dan jalankan pengujian terfokus tanpa mengulang suite backend lama.
2. Kandidat berikutnya boleh dipromosikan ke staging privat jika fixture, tes dan isolasi lulus. Temuan kolektif Android menjadi input regresi, bukan instruksi untuk redesign.
3. Lanjut P1 secara modular; jangan menyalakan P2 karena tenggat. [Go/no-go V1](V1_DESIGN_LOCK_RELEASE_CHECKLIST.md) menyimpan tindakan manual untuk Google Calendar, Push nyata, host scanner, histori dan production. Tidak ada credential di chat, layanan berbayar, migrasi nyata atau deployment production dalam mandat ini.

**Scanner bukan integrasi Rekhastha.** Secure File Gateway Rekhastha adalah gateway akses/karantina dengan adapter klien opsional, bukan engine antivirus yang terbukti siap. Tidak dipakai sebagai scanner produksi AYN, tidak berbagi file/proyek/credential, dan Rekhastha tidak diubah. Rujuk [evaluasi terverifikasi](V2_V3_DELIVERY_TRACK.md#scanner-pembanding-rekhastha-baca-saja) dan [persiapan production](V2_PRODUCTION_PREPARATION.md).


## Ekstensi V3 · arah produk 20 Desember 2026

V3.1–V3.3 di bawah adalah penamaan **aktif**. Empat kode lama tetap dapat ditelusuri sebagai **B-V3.1 s.d. B-V3.4** pada bagian baseline: keamanan/pemulihan, Command Center/organisasi, Smart GIS/Sekretariat dan Executive AI/workflow. Awalan B hanya alias dokumentasi; tidak memindahkan, menambah, atau menghapus kriteria lama dan tidak menutup pekerjaan yang masih terbuka. V4–V6 ditunda, tanpa implementasi atau jadwal baru.

### Skor dan bukti baseline

Snapshot evaluasi pada `f3449e51` (runtime staging `05d5fbb`):

| Baseline | Kriteria tetap | Poin | Progres |
| --- | ---: | ---: | ---: |
| V1 | 30 | 22,5 | 75% |
| V2 | 14 | 8,5 | 61% |
| V3 | 17 | 8,5 | 50% |
| Jumlah kriteria baseline, tidak berubah | **61** | 39,5 | — |

Skor berbobot sama: lulus dengan bukti = 1; implementasi sebagian yang memenuhi bagian eksplisit kriteria = 0,5; belum atau terblokir = 0. Persentase dibulatkan ke bilangan bulat. Skor bukan persentase tes lulus atau kesiapan production. Catat bukti yang menutup kriteria (SHA, jenis tes, skenario dan hasil; tandai UAT bila wajib). Bukti fondasi yang sekadar dapat dipakai kembali tidak otomatis menambah skor ekstensi.

### Audit pemakaian ulang · `f3449e51`

| Fondasi yang sudah ada | Dipakai ulang; tidak dihitung sebagai fitur baru yang selesai |
| --- | --- |
| Katalog lokasi dan peta Agenda kantor/PORA: [kontrak lokasi](../packages/contracts/src/pora-gis.ts), [model lapisan](../apps/office/src/gis-layer-data.ts), [bukti komparasi](V3_SMART_GIS_INCREMENT.md) | Marker, lokasi tersimpan sebagai ID katalog sintetis, batas Utara/Selatan, filter hari WIB, agregat per halaman dan lokasi unik. Bukan register wilayah permanen, filter rentang historis atau statistik Dapil resmi. |
| [PORA](../apps/api/src/pora/routes.ts), [kalender dan workflow](MODULE_REGISTRY.md) | Pakai komponen kegiatan, penugasan, mandat dan status. Jangan duplikasi PORA/Agenda/Tugas. Belum ditemukan register kampanye, heatmap kampanye atau analisis pemerataan kunjungan. |
| [Laporan Eksekutif](../apps/office/src/executive-report.tsx) dan [model](../apps/office/src/executive-report-model.ts) | Tampilan on-demand dengan agenda harian WIB, ringkasan tugas/persetujuan terbatas halaman dan hak akses kas. Gunakan drill-down dan aturan mandat. Belum ada agregat lintas tahun, Annual Executive Report atau penerbitan terjadwal. |
| [Riwayat LPJ, snapshot keuangan dan PDF](../apps/api/src/pora/report-routes.ts), [latihan histori](HISTORY_REHEARSAL.md), dan [aturan akses](PERMISSIONS.md) | LPJ/bukti dan ekspor per event, bukan konsolidasi tahunan; audit dan penamaan versi bisa digunakan ulang. Tidak ada ekspor Excel tahunan atau bukti migrasi histori nyata. |

### V3.1 · GIS & Electoral Intelligence

Tujuan: statistik geografis yang dapat dihitung ulang. Data dasar fakta kegiatan menyimpan koordinat dan kode wilayah administratif sesuai sumber, tanggal observasi dan tingkat presisi. Batas Dapil adalah referensi geografis berversi, **bukan** kunci yang mengubah fakta. Simpan terpisah: **data sumber**, **statistik kegiatan** (Agenda, PORA, kampanye), dan **statistik elektoral** (DPT, TPS, demografi agregat, hasil pemilu historis). Pisahkan izin, provenance, definisi metrik dan ekspor; jangan menurunkan atau menampilkan dukungan politik/probabilitas kemenangan dari jumlah kegiatan, kunjungan atau demografi.

| ID | Penerimaan | Status/bukti awal |
| --- | --- | --- |
| G01 | Pengelola berizin dapat membuat, memeriksa dan mengarsipkan konfigurasi Dapil tanpa menyentuh fakta. Multi-Dapil bisa dipilih dan dibatasi per mandat. Uji lintas workspace dan mandat ditolak. | Belum, 0 |
| G02 | Status sementara dan resmi dibedakan jelas. Promosi resmi memerlukan referensi resmi, tanggal berlaku, persetujuan dan audit; versi lama tetap bisa dibuka. Tidak ada aktivasi resmi otomatis. | Belum, 0 |
| G03 | Setiap batas menyimpan versi, periode berlaku, CRS, atribusi, checksum, dan dataset. Validasi geometri; titik tepi/tumpang tindih/tanpa padanan ditangani dengan aturan eksplisit dan tidak terhitung diam-diam. | Parsial, 0,5: dua amplop fixture diverifikasi checksum, versi, periode, CRS, rilis dan atribusi sebelum replay. Belum ada geometri resmi, verifikasi penerbit atau penyimpanan versi. |
| G04 | Pilih dua versi dari Dapil yang sama atau terkait; tampilkan wilayah yang ditambah/dihapus serta hasil yang tidak dapat dipetakan. Uji fixture split/merge dan perubahan batas tanpa mengedit fakta. | Parsial, 0,5: perbandingan split dan arah balik pada adapter fixture. Belum ada pemilih versi dalam aplikasi atau geometri resmi. |
| G05 | Jalankan ulang statistik historis untuk periode dan versi batas tertentu; hasil paralel memuat versi sumber/area, definisi, waktu proses dan jumlah tak terpetakan. Hasil lama dan hash fakta tetap, dan re-run tidak menambah duplikat. | Parsial, 0,5: periode WIB dan proyeksi deterministik dengan provenance sumber/versi; belum ada snapshot simpan, hash fakta, atau job. |
| G06 | Koordinat (atau alasan tidak tersedia) dan wilayah administratif dasar tersimpan independen dari versi Dapil dengan sumber, tanggal, presisi dan riwayat koreksi; transformasi batas tidak melakukan update/delete fakta. | Parsial, 0,5: ledger PostgreSQL lokal menyimpan koordinat/kode administrasi atau alasan kosong, presisi, sumber, tanggal dan rantai koreksi terpisah dari proyek batas. Belum ada penyimpanan runtime atau sumber resmi. |
| G07 | Gunakan peta yang ada untuk lapisan PORA, kampanye, Agenda kantor, DPT, TPS, demografi agregat dan hasil pemilu historis. Tampilkan periode, satuan, sumber dan cakupan; filter versi/area/periode dan akses per lapisan; tidak membuka agenda privat. | Parsial, 0,5: PORA/Agenda pada katalog sintetis tersedia. Layer lain dan integrasi berversi belum ada. |
| G08 | Storage/API agregat membedakan fakta sumber, hitungan kegiatan dan data elektoral. Uji bahwa penggantian batas hanya menambah proyeksi hasil; fixture memiliki versi resmi/simulasi yang jelas dan tidak memuat DPT individu. | Belum, 0 |
| G09 | Import nyata gagal tertutup jika rilis data resmi, lisensi, atribusi, tahun dan cakupan belum terdokumentasi. Koordinat privat tetap privat; untuk agregat kecil gunakan kebijakan pembatasan yang disetujui sebelum rilis. UAT memvalidasi versi dan total. | Terblokir, 0: sumber resmi, izin penggunaan dan kebijakan akses belum tervalidasi. |

### V3.2 · Campaign Operations

Pertahankan jalur operasional kampanye terpisah dari PORA dan agenda privat. Spesifikasi di bawah memakai kembali workflow yang ada untuk jadwal, pelaksanaan dan pelaporan lapangan; pembanding geografis mengukur **aktivitas dan cakupan**, bukan preferensi politik. Data kampanye hanya sintetis sampai ada otorisasi tersendiri. DPT/TPS/demografi tidak dipakai untuk membuat profil individu atau mengubah rekomendasi penugasan otomatis.

| ID | Penerimaan | Status/bukti awal |
| --- | --- | --- |
| C01 | Ruang kampanye sintetis punya register kegiatan/kunjungan, periode dan status terpisah. Menautkan ke Agenda/Tugas/lokasi yang diizinkan tanpa copy data privat; kampanye tidak otomatis membuat kegiatan PORA. | Parsial, 0,5: register/mandat GET lokal teruji dengan fixture PostgreSQL, scope dan pagination. Tautan ke sumber belum tersedia; tidak ada mutation, deployment atau data nyata. |
| C02 | Petugas berizin mencatat rencana, realisasi dan bukti kunjungan nonpersonal. Perubahan status/mandat, hasil edit dan retry tercatat; pengulangan submit tidak menggandakan kunjungan. | Parsial, 0,5: transaksi fixture lokal mencatat realisasi/audit append-only dengan mandat efektif. Retry identik tidak menulis ulang; konflik payload/aktor ditolak. Belum ada write API atau proyeksi register terhubung. |
| C03 | Peta menampilkan jumlah kegiatan per area/periode dan, jika heatmap diaktifkan, intensitas **kegiatan**, bukan elektabilitas. Cakupan/pemerataan kunjungan menampilkan penyebut yang eksplisit (wilayah dalam rencana yang sebanding), yang dikunjungi, nol kunjungan serta data tanpa lokasi. Filter periode/regresi total diuji dengan fixture V3.1. | Parsial, 0,5: helper offline mengukur area rencana yang punya aktivitas sintetis tercatat, dengan periode dan paket batas ber-checksum, nol dan alasan tidak terpetakan. Bukan kunjungan terverifikasi; API, tampilan dan data operasional belum tersedia. |
| C04 | Pengelola dapat merekonsiliasi rencana vs realisasi dari ringkasan ke sumber berizin; jumlah berbeda atau data belum lengkap ditandai; tidak ada aksi otomatis atau pembukaan data lintas kampanye/mandat. | Belum, 0 |

### V3.3 · Organizational Performance & Annual Report

| ID | Penerimaan | Status/bukti awal |
| --- | --- | --- |
| A01 | Fakta kegiatan ber-ID dan versi dapat dipanggil lintas tahun. Fixture dua tahun membuktikan batas tahun WIB, tidak ada duplikat, dan perubahan Dapil tidak menghapus sejarah. | Parsial, 0,5: ledger lokasi sintetis PostgreSQL dua tahun WIB dengan ID/revisi append-only; replay dua paket batas tidak menulis ulang fakta. Belum terhubung ke histori semua modul di staging/cloud. |
| A02 | Evaluasi dampak mengaitkan indikator dengan baseline, target, metode, sumber/bukti dan reviewer. Keluaran kegiatan tidak disebut dampak tanpa metodologi; nilai tidak tersedia dibedakan dari nol. | Belum, 0: LPJ naratif per event adalah fondasi, belum menyediakan model evaluasi dampak. |
| A03 | Statistik bulanan, kuartalan dan tahunan cocok dengan rincian fixture; periode WIB, definisi, coverage, data terlambat, dan aturan pembetulan terlihat. | Parsial, 0,5: agregat lokal bulan/kuartal/tahun dan cakupan eksplisit; Laporan Eksekutif memakai API Agenda berizin untuk satu bulan WIB. Backend Agenda kantor kini menghasilkan 12/4/1 bucket WIB dari satu tahun PostgreSQL (fixture teruji, belum staging). Tampilan kuartal/tahun sudah dipromosikan pada staging `3e206fe`. UAT PWA Android Pimpinan lulus untuk konsistensi periode dan dark mode. Agregasi lintas modul, snapshot cloud, role/perangkat lain dan kebijakan koreksi belum ditutup. |
| A04 | Evaluasi organisasi dan divisi menggunakan indikator terdefinisi dalam mandat yang berlaku. Hasil agregat dapat ditelusuri tanpa membuka detail divisi bagi pihak tanpa hak. | Belum, 0 |
| A05 | Bandingkan periode dan wilayah berdasar definisi, cakupan dan versi geografis yang tercatat. Jika dasar berbeda, tandai tidak sebanding atau hitung ulang transparan; jangan campur statistik elektoral dengan kinerja organisasi. | Parsial, 0,5: pembanding fixture hanya menghitung delta jika definisi metrik, satuan, cadence WIB, cakupan/watermark dan versi/checksum batas cocok. Tidak membuat proyeksi resmi, endpoint, atau tampilan. |
| A06 | Annual Executive Report menampilkan ringkasan, definisi, sumber dan keterbatasan. Hasil tahunan mempunyai draf, tinjauan eksplisit dan snapshot final yang tidak ditimpa oleh data terlambat; ikuti mandat pimpinan/PA. | Parsial, 0,5: laporan eksekutif berizin tersedia, bukan laporan tahunan berversi. |
| A07 | Laporan tahunan PORA dan pertanggungjawaban keuangan menjumlahkan kegiatan/LPJ yang relevan, merekonsiliasi buku kas/RAB dan bukti; batasi rincian keuangan per mandat dan hindari hitung ganda transfer. | Parsial, 0,5: LPJ/snapshot keuangan per event tersedia; konsolidasi/rekonsiliasi tahunan belum ada. |
| A08 | Ekspor **PDF dan Excel (.xlsx)** dari snapshot dan izin yang sama; totals, tahun, sumber dan redaksi konsisten; aman membuka sel yang berasal dari input pengguna. Uji file secara offline dan di HP. | Parsial, 0,5: PDF LPJ berizin tersedia; belum ada kedua format laporan tahunan. |
| A09 | Manifest laporan mendokumentasikan sumber dan versi data, boundary, KPI, cakupan, lampiran berizin, perubahan, pengesah dan audit trail unduh. Uji replay snapshot dan penolakan lampiran lintas workspace. | Parsial, 0,5: manifest Agenda yang sudah terbit mengikat artefak, periode WIB, metrik, sumber/versi dan watermark asli; bukan manifest tahunan. Lampiran, pengesahan, dan audit unduh belum tersedia. |
| A10 | Analitik otomatis **03.00 WIB** menghasilkan snapshot berdasarkan tanggal bisnis WIB; retry idempotent per workspace/tanggal/versi metrik; watermark, data terlambat, dan status gagal terlihat. | Parsial, 0,5: rehearsal PostgreSQL lokal memverifikasi jadwal WIB, batas cakupan, retry, dan penolakan revisi yang akan menimpa snapshot. Manifest sintetis sekarang mencocokkan ID, waktu masuk, revisi dan rentang sumber sampai tertutup; runner cloud, telemetry dan migrasi belum aktif. |
| A11 | Laporan eksekutif otomatis **06.00 WIB** hanya memakai snapshot 03.00 yang tervalidasi. Jika gagal/telat, tampilkan status tertunda atau label snapshot terakhir beserta tanggal, bukan laporan terkini palsu. Retry tidak menerbitkan duplikat. | Parsial, 0,5: rehearsal PostgreSQL lokal menunggu snapshot dengan kunci yang sama, tidak menduplikasi penerbitan dan melabeli hari laporan sebelumnya. Payload Executive Report lokal membaca snapshot yang direferensikan; preview terpisah bisa membandingkan angka dan provenance dengan sumber terbaru tanpa menerbitkan koreksi. Router snapshot/status baca-saja teruji lokal (waktu tunggu, publikasi dan RBAC); belum ada endpoint, penerbitan atau job cloud. |

### Skor awal ekstensi (historis) · terpisah dari 61 kriteria

| Ekstensi | Kriteria | Selesai | Parsial | Belum | Terblokir | Skor |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| V3.1 GIS & Electoral Intelligence | 9 | 0 | 5 | 3 | 1 | 2,5/9 (**28%**) |
| V3.2 Campaign Operations | 4 | 0 | 3 | 1 | 0 | 1,5/4 (**38%**) |
| V3.3 Organizational Performance & Annual Report | 11 | 0 | 9 | 2 | 0 | 4,5/11 (**41%**) |
| Total ekstensi | **24** | **0** | **17** | **6** | **1** | 8,5/24 (**35%**) |

### Urutan berdasarkan dependensi

1. **P0 · Kontrak dan fixture.** Tetapkan fakta lokasi/administrasi tanpa mutasi histori, referensi versi batas, sumber dan hak akses (G01–G06/G08). Gunakan dua versi batas yang sengaja memindah satu titik, satu titik tepi, satu tanpa padanan, lebih dari satu Dapil, dan data lintas tahun. Secara paralel, teruskan increment baseline yang tidak bergantung pada dataset tersebut; definisikan indikator, bukti, dan format snapshot dari PORA yang sudah ada (A01–A04/A09).
2. **P1 · Integrasi sintetis.** Pasang lapisan GIS (G07) dan uji agregat/diff. Lanjut register dan workflow (C01–C02) secara independen dari data elektoral resmi; pasang perbandingan/coverage setelah data dan versi batas tersedia (C03–C04). Bangun laporan tahunan, ekspor dan perbandingan (A05–A09) dari kontrak sumber yang sama. Jalankan lint, tes izin, total/duplikasi, diff batas, dan uji alur yang berubah sebelum promosi staging privat. Satu checkpoint stabil per milestone; jangan mengulang tes lama tanpa dampak.
3. **P1 · Jadwal sintetis.** Uji A10–A11 tanpa aktivasi job di cloud. Jika scheduler UTC, 03.00/06.00 WIB adalah 20.00/23.00 UTC pada hari sebelumnya; kunci job menurut tanggal bisnis **Asia/Jakarta**, bukan hari UTC. Uji retry, kegagalan, data terlambat dan duplikasi. Aktivasi hanya setelah isolasi staging, batas biaya Rp0, konfigurasi dan output tervalidasi; jangan mencampur dengan Cron Push.
4. **P2 · Data nyata dan rilis.** Hanya setelah persetujuan untuk sumber/versi resmi, provenance, akses, evaluasi dan publikasi; gunakan DPT/demografi agregat, bukan daftar pemilih individu atau profil politik. [Gerbang manual V1](V1_V3_MANUAL_GATES.md) tetap terbuka. Tidak ada perubahan Rekhastha, migrasi data nyata, layanan berbayar, atau production; **production NO-GO** sampai ada persetujuan.

| Horizon | Sasaran pemanfaatan, bukan klaim hasil |
| --- | --- |
| 2026 | Penyelesaian fondasi aplikasi dan validasi staging sintetis. |
| 2027 | Pengumpulan histori kegiatan berizin dan evaluasi program berdasarkan bukti. |
| 2028 | Laporan tahunan untuk pembahasan pimpinan dan penyesuaian konfigurasi Dapil berdasarkan informasi resmi; simpan versi sementara dan histori. |
| 2029 | Operasional terintegrasi setelah dependensi, data, RBAC, UAT dan persetujuan rilis terpenuhi. |
