# AYN Office · peta sisa penerimaan: 27,5 → 27 poin

Acuan: [matriks V1–V3.3](V1_V3_ACCEPTANCE_MATRIX.md) pada `4f4115a`, 57,5/85 (68%). Baseline memuat **40 kriteria: 25 parsial × 0,5 + 15 terblokir × 1 = 27,5**. Batch ini menutup A03 (+0,5, cakupan fixture), sehingga sisa **39 kriteria: 24 parsial × 0,5 + 15 terblokir × 1 = 27**. A03 tercatat di [matriks](V1_V3_ACCEPTANCE_MATRIX.md) beserta bukti; tidak dihitung dua kali di tabel sisa. Dampak, dependensi dan jalur penutupan ditulis per ID; bobot bukan estimasi waktu atau janji selesai. P0 memblokir rilis/risiko data; P1 fungsi atau UX utama; P2 perlu ruang lingkup produk baru. P0 yang tertahan tidak menghentikan P1 lokal.

## Tiga indikator yang berbeda

1. **Implementasi fitur:** inventaris bukti terbaru 46 selesai, 24 parsial, 15 terblokir berdasarkan kriteria, termasuk kriteria nonfitur. Untuk batch ini nilai fitur berdasarkan perilaku yang ditambah dan kriteria tertulis, bukan jumlah commit. Mandiri sasaran berarti dapat ditutup jika seluruh bukti dalam lingkup tertulis lulus, bukan sudah lulus.
2. **Pengujian otomatis:** buktikan per kandidat, dengan perintah, hasil dan ruang lingkup; angka tes terarah tidak menjadi persentase seluruh suite. Batch ini: 20 tes fitur terarah, 8 tes pemeriksa matriks/backlog, lint delta, typecheck penuh dan build offline; bukan satu run regresi penuh final dan bukan uji runtime staging.
3. **Rilis / UAT aktual:** staging aktif tetap `3e206fe`, promosi **HOLD**, production **NO-GO**. Restore PG17 actual + DDL/izin, ACL Storage HTTP terisolasi, receipt login asli v7, regresi kandidat gabungan dan UAT role/perangkat/provider yang relevan belum ditutup. Tidak boleh mengganti bukti ini dengan data fixture.

| Jalur | ID tersisa | Poin | Arti |
| --- | ---: | ---: | --- |
| Campuran | 19 | 9,5 | Bagian lokal bisa maju; penutupan penuh masih memiliki dependensi. |
| UAT eksternal | 4 | 3 | Menunggu perangkat, role, provider atau kandidat terotorisasi. |
| Gerbang operator | 5 | 5 | Butuh rute/sumber/target bukti sah; tidak ada approval tersirat. |
| Keputusan produk | 11 | 9,5 | Butuh definisi/kebijakan terlebih dahulu; fixture aman tetap boleh maju. |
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
| G09 | P0 | 1 | Pintu resmi import gagal tertutup | Keputusan produk | Butuh sumber/lisensi/CRS/tahun/atribusi, ambang sel kecil serta UAT versi/total; tidak ada DPT individu. |
| A07 | P0 | 0,5 | Rekonsiliasi LPJ, kas dan bukti tanpa menghitung ganda | Campuran | Mandiri: invarians klasifikasi dan fixture. Bukti dua sisi transfer, cakupan valid, akses dan histori/artefak harus disahkan. |
| V1-05 | P1 | 0,5 | Sinkronisasi kalender tanpa kehilangan agenda atau duplikasi | Campuran | Lengkapi perilaku kalender yang memang didukung dan mock; consent/live V1-06 dan pengecualian tanda waktu tetap dipisah. |
| V1-22 | P1 | 1 | Push nyata: perangkat terkunci, deduplikasi, jam tenang, revoke | UAT eksternal | Provider/runner staging disetujui, uji dua perangkat dan jendela ≤60 menit. Jangan hidupkan Cron. |
| V1-24 | P1 | 0,5 | Aksesibilitas, tampilan seluler dan state interaksi | Campuran | Lanjutkan regresi kandidat dan perbaikan terbukti; fokus/tanggal/iPhone serta bar Android perlu uji pada perangkat aktual. |
| V2-09 | P1 | 1 | Ekstraksi dokumen dengan privasi | Keputusan produk | Persetujuan engine lokal Rp0, fixture sintetis, provenance dan kontrol scanner; tidak ada byte dokumen ke provider. |
| V2-10 | P1 | 0,5 | Retrieval makna tanpa membuka dokumen di luar mandat | Keputusan produk | Tetapkan taksonomi terkontrol, reviewer dan aturan grant versi native; implementasi fixture tidak membenarkan pemasangan native. |
| V3-07 | P1 | 0,5 | Mandat dan serah terima yang dapat ditelusuri | Campuran | Bangun kesinambungan predecessor/successor exact-scope tanpa identitas privat; UI yang diperlukan dan bukti lintas mandate final tetap diperiksa. |
| V3-12 | P1 | 1 | Poligon/geografi operasional sah | Keputusan produk | Wilayah/level/sumber resmi, tahun/CRS, lisensi/atribusi dan hak redistribusi. Fixture bukan batas resmi. |
| V3-13 | P1 | 0,5 | Sekretariat, versi dan retensi dokumen | Campuran | Perkuat native provenance dan batas izin lokal. Retensi/arsip, scanner dan E2E menunggu kebijakan/provider. |
| G01 | P1 | 0,5 | Lifecyle konfigurasi Dapil dan mandat tepat | Campuran | Perkuat scope/read/registry lokal. Mutasi Worker butuh kebijakan khusus, UI dan mandat per Dapil; jangan perluas grant untuk menutup skor. |
| G02 | P1 | 0,5 | Pemisahan status simulasi dan batas resmi | Keputusan produk | Definisi rilis resmi, pengesah dan provenance; lifecycle simulasi sudah ada. Tidak ada aktivasi otomatis. |
| G05 | P1 | 0,5 | Replay statistik historis yang immutable dan idempotent | Campuran | Lanjutkan verifikasi dan paparan bukti receipt fixture. Jalur POST Worker dilarang kontrak saat ini dan tidak boleh dibuka lewat grant longgar. |
| G07 | P1 | 0,5 | Peta lintas layer dengan scope dan sumber jelas | Campuran | Kontrol/tes layer sintetis mandiri; data resmi, hasil pemilu, boundary dan persetujuan rilis diperlukan. |
| G08 | P1 | 0,5 | Pemisahan fakta, proyeksi kegiatan, dan agregat elektoral | Campuran | Konsistensi rilis tersaring dan denial lokal; kebijakan antar-rilis resmi dan data sah perlu operator/pemilik. |
| C03 | P1 | 0,5 | Jumlah kegiatan, penyebut pemerataan dan wilayah belum dikunjungi | Campuran | Perkuat konsistensi cakupan dengan fixture. Validasi apa yang dihitung kunjungan, sumber nonpersonal, batas resmi dan UAT; bukan dukungan politik. |
| A02 | P1 | 0,5 | Evaluasi berbukti tanpa klaim kausal palsu | Keputusan produk | Tetapkan indikator, baseline, target, metode, sumber dan reviewer. Simulasi bisa maju, pengesahan operasional tidak. |
| A04 | P1 | 0,5 | Drilldown KPI sesuai mandat divisi | Campuran | Uji data sintetis dan denial. Definisi/sumber KPI operasional, peninjau dan mandat resmi masih perlu disepakati. |
| A05 | P1 | 0,5 | Perbandingan periode/wilayah hanya saat dasar cocok | Campuran | Perkuat fixture dan provenance geografis; hasil geografis resmi menunggu batas dan otorisasi, jangan campur elektoral dengan kinerja. |
| A06 | P1 | 0,5 | Laporan tahunan final immutable lintas sumber | Campuran | Workflow Agenda lokal sudah ada. Integrasikan sumber yang sah, pertahankan peran peninjau dan finalisasi; butuh pengesahan operasional dan UAT. |
| A08 | P1 | 0,5 | PDF/XLSX dari satu snapshot dengan redaksi konsisten | Campuran | Lokal: cakupan/penolakan input dan format. Sumber lintas modul dan buka file pada HP/artefak staging belum lulus. |
| A09 | P1 | 0,5 | Manifest sumber, lampiran, perubahan dan audit ekspor | Campuran | Konsistensi manifest fixture mandiri; izin lampiran/boundary/KPI lintas domain serta UAT menunggu input berwenang. |
| A10 | P1 | 0,5 | Snapshot otomatis 03.00 WIB yang aman terhadap data telat | Campuran | Selesaikan rehearsal, watermark, telemetry dan fail-closed. Jadwal nyata memerlukan sumber final serta persetujuan terpisah; jangan aktifkan sekarang. |
| A11 | P1 | 0,5 | Laporan 06.00 WIB hanya dari snapshot valid | Campuran | Uji status tertunda/terakhir, lineage dan anti-duplikat lokal; publikasi dan jadwal cloud tidak memenuhi mandat saat ini. |
| V2-11 | P2 | 1 | Ringkasan, retensi dan routing yang dapat diaudit | Keputusan produk | Definisi retensi/legal hold dan scope, model lokal jika diperlukan, tinjauan manusia. Tidak ada purging/aksi otomatis. |
| V2-13 | P2 | 1 | Asisten baca-saja dengan sumber dan kontrol data | Keputusan produk | Otorisasi lokal/Rp0, evaluasi output, jenis input sintetis dan pemisahan instruksi tak tepercaya. |
| V3-08 | P2 | 1 | Orkestrasi lintas modul tanpa aksi tidak sah | Keputusan produk | Pilih aksi/kontrak yang boleh dijalankan, pihak pemberi persetujuan, idempotensi/audit; tidak menyulap draf menjadi keputusan otomatis. |
| V3-15 | P2 | 1 | Executive AI dengan bukti dan opsi tolak | Keputusan produk | Menunggu pilihan lokal/Rp0 V2-13, referensi sumber terverifikasi dan privasi; bukan mandat menjalankan model. |
| V3-16 | P2 | 1 | Workflow cerdas dengan review eksplisit | Keputusan produk | Kontrak aksi V3-08, consent/role, idempotensi/audit dan pemisahan input tidak tepercaya. |

## Satu paket keputusan produk; tidak diperlukan untuk batch lokal sekarang

- **Data dokumen/AI:** tentukan taksonomi, pengesah label dan grant per versi untuk V2-10. Untuk OCR, AI dan orkestrasi, pilih tunda atau evaluasi lokal Rp0 dengan fixture sintetis; tetapkan retensi/legal hold, reviewer, dan aksi yang selalu memerlukan konfirmasi. Tanpa pilihan, tetap nonaktif.
- **Peta dan cakupan:** tentukan wilayah/level/tahun yang diprioritaskan, data resmi berlisensi, sumber geometri, atribusi, agregasi aman, serta pengesah. Tetapkan bukti nonpersonal yang boleh dihitung sebagai kunjungan dan penyebut rencana. Jangan pakai DPT individu atau menyimpulkan dukungan politik.
- **Laporan dan keuangan:** tetapkan definisi KPI/sumber, baseline/target, reviewer, koreksi, cakupan histori dan jenis bukti dua sisi transfer yang boleh dipakai. Pilot sintetis dan perbaikan integritas tidak menunggu keputusan ini.
- **Operasional:** gunakan [satu checklist manual](OWNER_MANUAL_RELEASE_CHECKLIST_2026-12-20.md) hanya saat pemicunya terpenuhi. Tidak ada permintaan Termux, reset, upload arsip, pemasangan secret, UAT atau aktivasi live sekarang.

Tidak ada izin tersirat untuk resource berbayar, deployment, Cron, Google live, data nyata, perubahan Access atau Rekhastha. Pertahankan desain yang disetujui dan Rp0.
