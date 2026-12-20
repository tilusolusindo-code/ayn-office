# AYN Office · peta sisa penerimaan: 27,5 → 25,5 poin

Acuan: [matriks V1–V3.3](V1_V3_ACCEPTANCE_MATRIX.md) pada `4f4115a`, 57,5/85 (68%). Baseline memuat **40 kriteria: 25 parsial × 0,5 + 15 terblokir × 1 = 27,5**. Sejak baseline, gelombang sebelumnya menutup A03 (+0,5, cakupan fixture), dan V2-09 kemudian maju dari terblokir ke parsial melalui OCR sintetis offline, dan A04 ditutup dalam lingkup implementasi lokal setelah indikator divisi tersedia di panel Tugas. Alur Persetujuan → Tugas menggeser V3-08 dari terblokir ke parsial (+0,5) pada rehearsal native. Sisa **38 kriteria: 25 parsial × 0,5 + 13 terblokir × 1 = 25,5**. A03, V2-09 dan A04 tercatat di [matriks](V1_V3_ACCEPTANCE_MATRIX.md) beserta bukti; sisa di bawah tidak menghitung ulang poin yang diperoleh. Dampak, dependensi dan jalur penutupan ditulis per ID; bobot bukan estimasi waktu atau janji selesai. P0 memblokir rilis/risiko data; P1 fungsi atau UX utama; P2 perlu ruang lingkup produk baru. P0 yang tertahan tidak menghentikan P1 lokal.

## Tiga indikator yang berbeda

1. **Implementasi fitur:** inventaris bukti terbaru 47 selesai, 25 parsial, 13 terblokir berdasarkan kriteria, termasuk kriteria nonfitur. Untuk batch ini nilai fitur berdasarkan perilaku yang ditambah dan kriteria tertulis, bukan jumlah commit. Mandiri sasaran berarti dapat ditutup jika seluruh bukti dalam lingkup tertulis lulus, bukan sudah lulus.
2. **Pengujian otomatis:** Bukti batch: tes HTTP/PostgreSQL/D1 sintetis untuk pagination, taksonomi, orkestrasi, GIS, sumber snapshot, dan bukti tahunan; tes Chromium desktop/seluler untuk mandat, GIS, diagnosis snapshot, serta bukti tahunan (mobile lulus pada percobaan dengan diagnostik). Chromium Calendar **belum diverifikasi**; emulator macet sebelum menguji fitur. Lint dan typecheck delta lulus; build profil staging lokal lulus dengan 114.977 B JS / 5.827 B CSS gzip. Anggaran JS 115.000 B tidak dinaikkan; skema opsional dipisah dari paket startup. Ini bukan satu regresi penuh final, UAT fisik, atau bukti perubahan staging. Pemeriksa matriks/backlog lulus 8/8.
3. **Rilis / UAT aktual:** staging aktif tetap `3e206fe`, promosi **HOLD**, production **NO-GO**. Restore PG17 actual + DDL/izin, ACL Storage HTTP terisolasi, receipt login asli v7, regresi kandidat gabungan dan UAT role/perangkat/provider yang relevan belum ditutup. Tidak boleh mengganti bukti ini dengan data fixture.

| Jalur | ID tersisa | Poin | Arti |
| --- | ---: | ---: | --- |
| Campuran | 22 | 11 | Bagian lokal bisa maju; penutupan penuh masih memiliki dependensi. |
| UAT eksternal | 4 | 3 | Menunggu perangkat, role, provider atau kandidat terotorisasi. |
| Gerbang operator | 8 | 7,5 | Butuh rute/sumber/target bukti sah; tidak ada approval tersirat. |
| Keputusan produk | 4 | 4 | Butuh definisi/kebijakan terlebih dahulu; fixture aman tetap boleh maju. |
| Mandiri sasaran | 0 | 0 | A03 ditutup hanya pada lingkup fixture. Jalur campuran tetap bisa maju lokal tanpa menutup dependensi eksternal. |

## Peta per kriteria

| ID | Prioritas | Poin tersisa | Dampak | Jalur penutupan | Dependensi dan bukti berikut |
| --- | --- | ---: | --- | --- | --- |
| V1-06 | P0 | 1 | Aktivasi kalender nyata dan pencabutan akses | UAT eksternal | Akun dan kalender sintetis, OAuth/secret terisolasi, consent, rute staging sah; jangan pakai kalender pribadi. |
| V1-26 | P0 | 0,5 | Isolasi workspace, sesi, audit dan regresi release | Campuran | Regresi lokal/keamanan mandiri; kandidat exact, receipt runtime dan dua identitas fixture pada staging belum teruji final. |
| V1-28 | P0 | 1 | Histori operasional dan cutover tanpa kehilangan data | Gerbang operator | Lingkup sumber/freeze, arsip aktual, restore PG17 dan objek privat terpisah, verifikasi relasi dan persetujuan cutover. |
| V1-29 | P0 | 1 | Lampiran production fail-closed | Gerbang operator | Host scanner privat selalu aktif Rp0, signature dan retensi/ACL/audit; sumber instalasi tepercaya dan test target sah. |
| V1-30 | P0 | 1 | Rilis privat V1, pemulihan dan sign-off | Gerbang operator | Restore/data bukan rollback Worker; kandidat auth runtime, UAT, biaya dan keputusan release terpisah. |
| V2-14 | P0 | 0,5 | UAT operator dan lintas hak akses | UAT eksternal | Butuh staging kandidat lulus dan identitas fixture sah; uji simpan/tinjau serta role minimum/pencabutan. |
| V3-04 | P0 | 0,5 | Buktipakai runtime enterprise dan isolasi | Campuran | Audit lokal bisa dilanjutkan; bukti role nyata, restore, pemantauan dan UAT akhir tetap wajib. |
| V3-05 | P0 | 1 | Restore independen PostgreSQL dan Storage | Gerbang operator | Arsip sudah tersedia; rute offline tervalidasi, DDL/ACL, PG17 dan API Storage terisolasi. Jangan ulang backup. |
| V3-14 | P0 | 1 | Kontrol bukti scan production | Gerbang operator | Host privat Rp0, audit/ACL, signature, retensi dan karantina nyata. Selaras dengan V1-29. |
| V3-17 | P0 | 0,5 | UAT V3 dan recovery end-to-end | UAT eksternal | Promosi privat berizin, restore dan smoke/UAT sesuai role aktual; bukti sintetis tidak menutupnya. |
| G09 | P0 | 1 | Pintu resmi import gagal tertutup | Gerbang operator | Gate preflight lokal memeriksa jenis sumber, hak yang diklaim, cakupan, digest dan bentuk geometri. Data resmi, validasi topologi/rekonsiliasi dan UAT belum ada. |
| A07 | P0 | 0,5 | Rekonsiliasi LPJ, kas dan bukti tanpa menghitung ganda | Campuran | Pemeriksa pasangan transfer kini menahan total eksternal untuk bukti tidak sebanding; bruto dan histori tetap. Bukti dua sisi aktual dan audit lampiran tetap diperlukan. |
| V1-05 | P1 | 0,5 | Sinkronisasi kalender tanpa kehilangan agenda atau duplikasi | Campuran | Lengkapi perilaku kalender yang memang didukung dan mock; consent/live V1-06 dan pengecualian tanda waktu tetap dipisah. |
| V1-22 | P1 | 1 | Push nyata: perangkat terkunci, deduplikasi, jam tenang, revoke | UAT eksternal | Provider/runner staging disetujui, uji dua perangkat dan jendela ≤60 menit. Jangan hidupkan Cron. |
| V1-24 | P1 | 0,5 | Aksesibilitas, tampilan seluler dan state interaksi | Campuran | Lanjutkan regresi kandidat dan perbaikan terbukti; fokus/tanggal/iPhone serta bar Android perlu uji pada perangkat aktual. |
| V2-09 | P1 | 0,5 | Ekstraksi dokumen dengan privasi | Campuran | Poppler/Tesseract membaca fixture PDF/raster milik test tanpa eksternal. Mount operasional tetap menunggu scanner, izin byte dan UAT. |
| V2-10 | P1 | 0,5 | Retrieval makna tanpa membuka dokumen di luar mandat | Campuran | Taksonomi empat dimensi disetujui dan diuji pada exact-version/grant fixture. Katalog dan API operasional serta UI tetap perlu dibuktikan secara aman. |
| V3-07 | P1 | 0,5 | Mandat dan serah terima yang dapat ditelusuri | Campuran | Bangun kesinambungan predecessor/successor exact-scope tanpa identitas privat; UI yang diperlukan dan bukti lintas mandate final tetap diperiksa. |
| V3-12 | P1 | 1 | Poligon/geografi operasional sah | Gerbang operator | Referensi resmi KPU dan BIG terpisah, preflight paket lokal tersedia. Butuh artefak asli, bukti izin/CRS dan pembuktian cakupan; fixture bukan batas resmi. |
| V3-13 | P1 | 0,5 | Sekretariat, versi dan retensi dokumen | Campuran | Perkuat native provenance dan batas izin lokal. Retensi/arsip, scanner dan E2E menunggu kebijakan/provider. |
| G01 | P1 | 0,5 | Lifecyle konfigurasi Dapil dan mandat tepat | Campuran | Perkuat scope/read/registry lokal. Mutasi Worker butuh kebijakan khusus, UI dan mandat per Dapil; jangan perluas grant untuk menutup skor. |
| G02 | P1 | 0,5 | Pemisahan status simulasi dan batas resmi | Gerbang operator | Lifecycle simulasi sudah ada; promosi resmi tetap menunggu artefak berwenang, pemeriksaan tahun/cakupan, persetujuan dan audit. |
| G05 | P1 | 0,5 | Replay statistik historis yang immutable dan idempotent | Campuran | Lanjutkan verifikasi dan paparan bukti receipt fixture. Jalur POST Worker dilarang kontrak saat ini dan tidak boleh dibuka lewat grant longgar. |
| G07 | P1 | 0,5 | Peta lintas layer dengan scope dan sumber jelas | Campuran | Kontrol/tes layer sintetis mandiri; data resmi, hasil pemilu, boundary dan persetujuan rilis diperlukan. |
| G08 | P1 | 0,5 | Pemisahan fakta, proyeksi kegiatan, dan agregat elektoral | Campuran | Konsistensi rilis tersaring dan denial lokal; kebijakan antar-rilis resmi dan data sah perlu operator/pemilik. |
| C03 | P1 | 0,5 | Jumlah kegiatan, penyebut pemerataan dan wilayah belum dikunjungi | Campuran | Rencana, selesai, dibatalkan dan realisasi audit kini dibedakan dalam fixture. Kunjungan terverifikasi masih tidak tersedia tanpa sumber independen; batas resmi dan UAT masih terbuka. |
| A02 | P1 | 0,5 | Evaluasi berbukti tanpa klaim kausal palsu | Campuran | Indikator terukur boleh dibuat lokal; evaluasi dampak tetap butuh baseline, sumber temporal, bukti dan pengesah. Volume aktivitas tidak membuktikan dampak sebab-akibat. |
| A05 | P1 | 0,5 | Perbandingan periode/wilayah hanya saat dasar cocok | Campuran | Perbandingan Agenda final membawa periode WIB, definisi/metode dan kebijakan beku. Perbandingan geografis, sumber versi dan bukti operasional lintas modul masih terbuka. |
| A06 | P1 | 0,5 | Laporan tahunan final immutable lintas sumber | Campuran | Workflow Agenda lokal sudah ada. Integrasikan sumber yang sah, pertahankan peran peninjau dan finalisasi; butuh pengesahan operasional dan UAT. |
| A08 | P1 | 0,5 | PDF/XLSX dari satu snapshot dengan redaksi konsisten | Campuran | Lokal: cakupan/penolakan input dan format. Sumber lintas modul dan buka file pada HP/artefak staging belum lulus. |
| A09 | P1 | 0,5 | Manifest sumber, lampiran, perubahan dan audit ekspor | Campuran | Konsistensi manifest fixture mandiri; izin lampiran/boundary/KPI lintas domain serta UAT menunggu input berwenang. |
| A10 | P1 | 0,5 | Snapshot otomatis 03.00 WIB yang aman terhadap data telat | Campuran | Selesaikan rehearsal, watermark, telemetry dan fail-closed. Jadwal nyata memerlukan sumber final serta persetujuan terpisah; jangan aktifkan sekarang. |
| A11 | P1 | 0,5 | Laporan 06.00 WIB hanya dari snapshot valid | Campuran | Uji status tertunda/terakhir, lineage dan anti-duplikat lokal; publikasi dan jadwal cloud tidak memenuhi mandat saat ini. |
| V2-11 | P2 | 1 | Ringkasan, retensi dan routing yang dapat diaudit | Keputusan produk | Definisi retensi/legal hold dan scope, model lokal jika diperlukan, tinjauan manusia. Tidak ada purging/aksi otomatis. |
| V2-13 | P2 | 1 | Asisten baca-saja dengan sumber dan kontrol data | Keputusan produk | Otorisasi lokal/Rp0, evaluasi output, jenis input sintetis dan pemisahan instruksi tak tepercaya. |
| V3-08 | P1 | 0,5 | Orkestrasi lintas modul tanpa aksi tidak sah | Campuran | Persetujuan final → Tugas untuk pengaju telah berjalan lokal dengan konfirmasi, RBAC, idempotensi dan audit. UI, mount terotorisasi dan UAT kandidat serta aksi lain belum tersedia. |
| V3-15 | P2 | 1 | Executive AI dengan bukti dan opsi tolak | Keputusan produk | Menunggu pilihan lokal/Rp0 V2-13, referensi sumber terverifikasi dan privasi; bukan mandat menjalankan model. |
| V3-16 | P2 | 1 | Workflow cerdas dengan review eksplisit | Keputusan produk | Kontrak aksi V3-08, consent/role, idempotensi/audit dan pemisahan input tidak tepercaya. |

## Kebijakan reversible disetujui; hanya gerbang eksternal yang tersisa

- **Dokumen/AI:** taksonomi modul, divisi, jenis dan klasifikasi akses disetujui. Exact scope versi/grant dipertahankan. Tidak ada dokumen privat ke layanan luar. Review kebijakan retensi/hold dan scanner diperlukan sebelum byte nyata.
- **GIS/Campaign:** prioritaskan referensi resmi terverifikasi; gunakan fixture berlabel bila geometri berwenang belum ada. Pisahkan rencana, realisasi register, visit independen, dan pembatalan; jangan menebak data atau menganggap hasil elektoral.
- **KPI/histori/kas:** indikator mengambil data yang benar-benar diukur dalam ruang lingkup mandat; tidak tersedia bukan nol. Pertahankan asal, versi, audit dan koreksi append-only. Real transfer dan histori masih butuh bukti sumber berwenang.
- **Eksternal:** hanya [checklist manual tunggal](OWNER_MANUAL_RELEASE_CHECKLIST_2026-12-20.md) saat pemicunya siap. GPG dan langkah HP tetap diparkir; tidak ada persetujuan tambahan untuk pilihan lokal reversible.

Tidak ada izin tersirat untuk resource berbayar, deployment, Cron, Google live, data nyata, perubahan Access atau Rekhastha. Pertahankan desain yang disetujui dan Rp0.
