# AYN Office · Product blueprint dan roadmap V2/V3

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

## V3 · Executive OS

| Milestone / fitur | Status awal & prioritas | Ketergantungan | Acceptance criteria |
| --- | --- | --- | --- |
| **V3.1 · Stabilisasi dan Enterprise Security:** kesiapan kandidat, isolasi runtime, pemulihan | **Parsial**, P0. Pemeriksa artefak tertutup dan runbook tersedia, kontrol akses V1 dipertahankan. | Build fixture yang dipin, target Access/Hyperdrive yang terpisah, audit dan bukti restore. | Kandidat gagal tertutup jika ada preview/binding tak diizinkan, tidak menampilkan secret, dan keterlacakan SHA/log tersedia. Sesudah build staging lokal terbaru, jalankan `pnpm qa:frontend-candidate` agar kesalahan tipe/UI tidak lolos seperti pada increment sebelumnya. Uji anggota tak berhak serta rollback terpisah dari rollback data. Pemeriksa artefak saja bukan hasil uji live. |
| **V3.2 · Command Center dan Organizational Management:** ringkasan eksekutif, jejak mandat, koordinasi lintas modul | **Parsial**, P1. Beranda, IAM, register dan audit domain sudah ada; orkestrasi lintas modul dan command center lanjutan **belum** ada. | V2.2–V2.4, definisi KPI dan kontrak action lintas modul, hierarki mandat. | Hubungkan aksi ke detail sumber yang sah; ringkasan tidak bocor ke role yang tak berhak. Aksi konsekuensial butuh keputusan eksplisit, idempotency, audit serta batas scope. Jangan merombak Beranda V1. |
| **V3.3 · Smart GIS dan Digital Secretariat:** wilayah operasional dan jejak dokumen menyeluruh | **Parsial**, P1 untuk fixture, P2 untuk operasi nyata. Peta sintetis dan register dokumen sudah ada; layer operasional dan bukti pemindaian nyata **belum** tersedia. | Dataset wilayah berlisensi/terverifikasi, privasi koordinat, scanner privat dan retensi, tanpa layanan berbayar. | Marker dan batas terlihat tanpa WebGL; filter waktu/wilayah, lapisan dan agregasi cakupan Agenda/PORA mengikuti data berizin. Data operasional punya tahun/CRS/lisensi/atribusi; tidak melacak individu atau mengirim koordinat ke pihak luar tanpa izin. Dokumen tetap privat dan upload nyata gagal tertutup tanpa bukti scan/provenance. |
| **V3.4 · Executive AI dan Intelligent Workflow:** saran keputusan dan koordinasi terukur | **Belum**, P2. Tidak ada klaim model aktif atau langkah otomatis. | V2.4 lulus, kontrak aksi V3.2, kebijakan data, model/provider disetujui. | Saran bisa dilacak atau ditolak; embedded instruksi dari dokumen/pihak luar tidak menjalankan aksi. Persetujuan, mandat dan audit tetap memegang kendali; tidak ada data produksi pada fixture. |

**Keluar V3:** bukti runtime dan UAT seluruh scope yang disepakati, anggaran frontend, recovery/replay terverifikasi, dan daftar batasan nyata. V3 bukan izin untuk production atau untuk melewati gerbang V1.

## Kemajuan acceptance criteria · 20 Desember 2026 WIB

| Milestone | Bukti/keterbatasan terbaru |
| --- | --- |
| V1 | [UAT visual Android](V1_ANDROID_UAT_2026-12-20.md) sebagian besar lulus dan agenda sintetis tersimpan. Koreksi browser untuk kalender, penghitung Tugas, waktu Notifikasi, peta, tema aplikasi dan ikon PORA tidak menggantikan retest OS/keyboard/kalender pada HP atau UAT visual iPhone. PWA fisik dan Storage sebelumnya lulus. Google/Push nyata, scanner privat, histori/restore production terbuka. |
| V2.1 | Pencarian PORA/Sekretariat tersedia di staging, hanya pada halaman yang dimuat. |
| V2.2 | Ekspor agenda kantor, antrean kas berizin dan antrean Tugas mengikuti cakupan API; laporan menampilkan sumber/definisi serta batas halaman. Browser sintetis lulus. Belum ada alur otomatis lintas divisi. |
| V2.3 | Facet arsip dan penelusuran versi template tersedia; pencarian semantik, OCR, ringkasan berizin dan retensi otomatis belum tersedia. |
| V2.4 | Laporan baca-saja untuk pimpinan/PA pada mandat kantor menunjukkan agenda WIB, status Tugas dan persetujuan; kas organisasi hanya bagi pimpinan. Tidak ada AI atau rekomendasi otomatis. |
| V3.1 | Kandidat staging privat lewat typecheck/budget, binding yang diizinkan, dan verifikasi Access/TOTP. Pemulihan konfigurasi/data production tetap belum terbukti. |
| V3.2 | Ada fondasi command center baca-saja dan tautan ke modul; jejak aksi lintas modul, idempotensi untuk aksi tersebut, dan organisasi lanjutan belum lengkap. |
| V3.3 | Peta tanpa WebGL memakai lapisan Agenda kantor/PORA, pilihan wilayah/tanggal WIB dan detail lokasi; geometri tetap sintetis, bukan data wilayah operasional. Penelusuran sumber dokumen adalah increment sekretariat, bukan bukti scan/retensi. |
| V3.4 | Belum tersedia; tidak ada model atau otomasi aksi yang aktif. |

### Increment tindak lanjut dan koordinasi

- **V2.2:** Draf tugas tindak lanjut menggunakan judul saja. Pengguna memilih penerima/tenggat dan meninjau sebelum simpan; jika respons hilang, aplikasi menyediakan retry dengan ID dan payload identik. Tidak membuat relasi backend yang belum ada, tidak menyalin isi tugas, dan tidak menjalankan otomasi.
- **V2.3:** Pencarian literal pada teks versi tersimpan yang sedang terbuka berjalan di perangkat. Hanya versi yang diotorisasi; tidak ada pengindeksan lintas arsip, pembacaan lampiran, OCR, atau layanan AI. Penelusuran versi template tetap tersedia.
- **V3.2:** Laporan menampilkan tindakan yang benar-benar tersedia dari halaman data, dan membuka detail setelah modul sumber memeriksa ulang hasil API untuk mandat yang sama. ID detail tidak disimpan ke URL/penyimpanan, tidak ada keputusan otomatis. Daftar mandat langsung berizin menampilkan tenggat 7/30 hari; bukan daftar seluruh organisasi.
- **V3.3:** Komparasi PORA/Agenda kantor berjalan pada tanggal WIB yang sama, mencatat angka masing-masing halaman menurut wilayah dan menghitung titik bersama sekali. Keduanya harus selesai sebelum angka gabungan tampil. Tidak memakai agenda pribadi, geocoding, pengiriman data atau batas wilayah resmi.
- **V2.4/V3.4 dan V3.1:** model/otomasi belum dinyalakan, metrik/saran baru masih perlu keputusan, dan pemulihan production tidak bisa disimpulkan dari rollback staging. [Daftar blocker manual V1–V3](V1_V3_MANUAL_GATES.md).

### Increment UAT fisik berikutnya

- **V1:** Android meluluskan scroll dengan keyboard, penghitung Tugas dan waktu Notifikasi. iPhone 11 meluluskan safe area/dark mode dan empat alur yang dicoba. Kalender diperiksa terhadap dua tanggal beragenda kantor di workspace sintetis; CSS yang mewarnai tanggal kosong dikoreksi. Retest koreksi UAT perangkat dan bar sistem tetap terbuka. 
- **V2.3:** Compare dua versi tersimpan memeriksa ulang izin untuk keduanya, lalu menampilkan perubahan teks terbatas secara lokal. Tidak membuka lampiran, OCR, maupun mengirim data.
- **V3.2:** Riwayat serah terima membedakan menunggu, diterima, atau ditutup dari halaman undangan tersedia; tidak menyatakan mandat penerus masih aktif. Tidak ada aksi otomatis.
- [Bukti UAT fisik dan pemeriksaan baca-saja](V1_V3_PHYSICAL_UAT_2026-12-20.md) · [daftar blocker manual terpadu](V1_V3_MANUAL_GATES.md).

## Urutan kerja hari ini

1. Pertahankan bukti [UAT Android pada `04604c9`](V1_ANDROID_UAT_2026-12-20.md). Kembangkan P0 pada branch V2/V3, simpan checkpoint terpisah, dan jalankan pengujian terfokus tanpa mengulang suite backend lama.
2. Kandidat berikutnya boleh dipromosikan ke staging privat jika fixture, tes dan isolasi lulus. Temuan kolektif Android menjadi input regresi, bukan instruksi untuk redesign.
3. Lanjut P1 secara modular; jangan menyalakan P2 karena tenggat. [Go/no-go V1](V1_DESIGN_LOCK_RELEASE_CHECKLIST.md) menyimpan tindakan manual untuk Google Calendar, Push nyata, host scanner, histori dan production. Tidak ada credential di chat, layanan berbayar, migrasi nyata atau deployment production dalam mandat ini.

**Scanner bukan integrasi Rekhastha.** Secure File Gateway Rekhastha adalah gateway akses/karantina dengan adapter klien opsional, bukan engine antivirus yang terbukti siap. Tidak dipakai sebagai scanner produksi AYN, tidak berbagi file/proyek/credential, dan Rekhastha tidak diubah. Rujuk [evaluasi terverifikasi](V2_V3_DELIVERY_TRACK.md#scanner-pembanding-rekhastha-baca-saja) dan [persiapan production](V2_PRODUCTION_PREPARATION.md).
