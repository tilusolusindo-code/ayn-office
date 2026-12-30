## 2026-12-28 — GIS Jakarta staging: registry, sumber data, dan gerbang Preview

- **Kode branch / PR:** PR #75 tetap Draft, base `integration/ayn-office-independent-20261220`, branch `feat/gis-national-electoral-analysis-20261228`. Basemap OSM MapLibre, perbaikan CSP, source gate RT, kandidat kelurahan/kecamatan opt-in, dan tes metadata sumber ada di branch ini. RT tidak dapat diaktifkan dari UI; layer kecamatan/kelurahan tidak tampil otomatis.
- **CI terakhir yang diperiksa:** run `52319849244` untuk commit `1aed5ab49b79a40b71122a959524abcef489b930`. Chromium desktop/mobile, PostgreSQL clean-install dan non-superuser sudah sukses; job contract/full Vitest masih berjalan saat catatan dibuat. Jangan menyebut run ini 4/4 sampai status selesai.
- **Koreksi status migrasi Supabase:** pemeriksaan read-only pada project AYN Office `nscbitmsewmixfcojaka` menemukan ledger `ayn_0060_gis_registry_v3_registry` sampai `ayn_0063_gis_registry_v3_security_owners` sudah tercatat. Tujuh tabel Registry (`gis_datasets`, `gis_dataset_versions`, `gis_dataset_version_evidence`, `gis_dataset_decisions`, `gis_mandate_dataset_scope_events`, `gis_dataset_geometry_payloads`, `gis_geometry_access_audit`) sudah ada, RLS aktif, dan masing-masing masih 0 baris. Jadi migrasi Registry V3 sudah masuk staging; geometri/dataset resmi belum diimpor.
- **Storage:** project `ayn-office-private-storage` (`pasjuepbrdpyoyzxjhtv`) sehat, memiliki bucket `ayn-office-private` privat dan 0 objek. Project app `ayn-office` (`nscbitmsewmixfcojaka`) juga memiliki bucket privat yang sama dengan 4 objek. Konfigurasi Worker saat ini masih memakai `SUPABASE_PROJECT_REF=nscbitmsewmixfcojaka`; project Storage baru belum dipakai oleh Worker. Jangan mengganti project/secret sampai objek, metadata, izin, dan rollback cutover direkonsiliasi.
- **Status sumber Jakarta:** metadata kecamatan dan kelurahan menyebut `isDataArchived=false`, tetapi tanggal edit terakhir masing-masing 12 Sep 2024 dan 1 Nov 2024; field deskripsi/copyright kosong sehingga hak penggunaan belum terbukti. Status keduanya tetap `metadata_only`. Metadata RT menyebut `isDataArchived=true`; timestamp edit layanan 20 Des 2026 bukan bukti edisi data. Status RT tetap `rights_review`.
- **Cloudflare Builds:** konfigurasi Worker terhubung ke GitHub tetapi auto-build nonaktif, Preview belum dibuat, dan production branch saat ini menunjuk branch fitur GIS. Konfigurasinya masih memakai root `/`, `pnpm run build`, serta perintah Wrangler, sedangkan repo ini menggunakan `cloudflare.config.ts`, package `cf`, target build `AYN_OFFICE_TARGET=postgres-staging`, dan variabel `AYN_STAGING_*`. Jangan membuat Preview sebelum perintah/target build diperbaiki, Access melindungi hostname Preview, dan sumber data backend diisolasi atau dibatasi read-only.
- **Belum selesai:** live browser test di Worker staging; konfigurasi Preview yang benar dan terlindungi; read-model/list endpoint serta selector dataset/versi (viewer masih meminta UUID manual); impor dan validasi artefak geometri; bukti izin/atribusi; UAT Android/iPhone sesudah kandidat benar-benar terpasang.
- **Batas perubahan:** tidak ada deployment Worker staging dari branch ini, tidak ada perubahan production, tidak ada migrasi setelah 0063, dan tidak ada pemindahan Storage.

# Development Handoff

## Bukti foto pemilik: UX password dan Tugas kosong · 24 Desember 2026, 10.19–10.21 WIB

Setelah Worker `6aa7d1a1`. Foto Android (akun pemilik) dan iPhone (akun Asisten). Pemilik: "Sudah bagus semua".

- **LULUS (tampilan):** lembar "Link password" berbingkai dengan kalimat pengantar, kolom Email anggota dan tombol merah; lembar "Atur password" tampil saat sudah masuk dengan kartu, dua kolom isian bergaris dan tombol "Simpan password"; layar **Tugas → Tim** milik Asisten tanpa anggota menampilkan penjelasan kenapa "Tugas baru" belum ada; **Undangan tim** menampilkan "Undangan ditarik." (penarikan undangan salah ketik berhasil).
- **Catatan kecil:** judul lembar "Atur password" tampil dengan garis fokus merah saat dibuka dari tautan (fokus otomatis pada judul oleh lembar). Tidak mengganggu; tidak diubah kecuali diminta.
- **Masih ada di sisi pemilik:** satu undangan Asisten berstatus Menunggu penerima dan dua mandat Asisten untuk email yang sama (cabut satu); rotasi key Supabase sebelum data nyata.
- **NOT TESTED:** simpan password pada lembar baru di HP lalu masuk dengan password dari layar masuk; respons anonim 401 dari luar. Skor **61/85** tidak berubah; production **NO-GO**.

## Worker staging diperbarui: versi `6aa7d1a1` (sumber `c9c67f8`) · 24 Desember 2026, 10.17 WIB

Atas izin umum pemilik. Pemilik menjalankan `wrangler versions upload` (versi 49, 10.16 WIB); deployment 100% dibuat lewat API versi.

- **Hasil (dibaca ulang):** deployment `c3bed3df-f28a-4051-8858-ea4fd95c50fd` menjalankan `6aa7d1a1-1f86-4218-9056-d5ea8de3398d` 100%. `workers.dev` aktif, preview mati, 12 binding sama dengan versi sebelumnya (secret Storage terbawa).
- **Isi:** form password berbingkai, lembar Atur password dirender setelah chunk ruang kerja, penjelasan Tugas kosong.
- **Rollback berurutan:** `7d952e6a` (deployment `b4fde518`), `e12a3f70` (`1cdd70d7`), `37eb32ba` (`8ed3945e`). Basis data tidak ikut dikembalikan.
- **NOT TESTED:** tampilan baru di HP pemilik; respons anonim 401 dari luar. Skor **61/85** tidak berubah; production **NO-GO**.

## Tampilan form password dan penjelasan Tugas kosong · 24 Desember 2026

- **Bukti pemilik (Android, 06.12–06.13 WIB):** setelah Worker `7d952e6a`, Link password yang dibuka saat sudah masuk menampilkan lembar "Atur password" (LULUS), dan pemilik berhasil masuk dengan password. Chrome menawarkan menyimpan sandi (LULUS). Baris Link password sekarang punya keterangan (LULUS).
- **Temuan pemilik:** kolom isian dan tombol form password tampil tanpa kotak, terlalu polos. **Perbaikan:** form berbingkai kartu, kolom isian dengan garis jelas, tombol utama merah, fokus terlihat, terang dan gelap diperiksa lewat tangkapan layar; lembar "Atur password" kini dirender di dalam batas Suspense setelah chunk ruang kerja (dan CSS-nya) termuat, sehingga tidak tampil tanpa gaya.
- **Tambahan:** layar Tugas untuk Asisten tanpa anggota menjelaskan kenapa "Tugas baru" belum ada ("Tombol Tugas baru muncul setelah ada anggota aktif di bawah mandat Anda...").
- **Uji:** password, access dan task-mobile-layout 12 lulus (desktop dan mobile); typecheck, lint, build dan anggaran UI lulus. Belum terpasang di staging. Skor **61/85** tidak berubah; production **NO-GO**.

## Worker staging diperbarui: versi `7d952e6a` (sumber `5c6723e`) · 24 Desember 2026, 06.09 WIB

Atas izin umum pemilik untuk kemajuan di staging ("silahkan lakukan saja jangan meminta izin", 06.03 WIB). Cara sama dengan sebelumnya: pemilik `wrangler versions upload` dari laptop (versi 48; versi 47 adalah upaya unggah sebelumnya yang tidak pernah menerima trafik), lalu deployment 100% lewat API versi.

- **Hasil (dibaca ulang):** deployment `b4fde518-33c3-477d-95b0-14b58227074e` menjalankan `7d952e6a-c6a8-40b9-b3b6-f673fe09c5d7` 100%. `workers.dev` tetap aktif, preview mati. Binding sama dengan `e12a3f70`. Kode Worker identik (etag skrip sama); yang berubah hanya aset UI (lembar Atur password, keterangan pengaturan).
- **Rollback:** `e12a3f70` (deployment `1cdd70d7`), lalu `37eb32ba` (deployment `8ed3945e`). Basis data tidak ikut dikembalikan.
- **NOT TESTED:** bukti di HP bahwa Link password yang dibuka saat sudah masuk kini menampilkan lembar "Atur password"; respons anonim 401 dari luar (sandbox tidak boleh menjangkau hostname). Skor **61/85** tidak berubah; production **NO-GO**.

## Mandat owner staging diperpanjang dan perbaikan UX password · 24 Desember 2026

- **Perpanjangan mandat owner (operator, staging, data sintetis):** atas izin pemilik ("okey", 24 Des 05.54 WIB). Tepat satu mandat owner akar yang masih berlaku (akhir 26 Des 22.28) diubah menjadi berakhir **23 Jan 2027 05.54 WIB** lewat satu UPDATE terarah (kandidat 1, diubah 1). Aplikasi belum punya tombol perpanjang untuk mandat owner, dan pemicu audit perpanjangan hanya mencatat mandat yang punya induk, jadi perubahan ini **tidak punya baris audit di aplikasi**; catatan ini adalah jejaknya. Aturan "mandat bawahan tidak boleh melewati induk" **tidak diubah**. Rancangan tombol perpanjang owner (dengan batas maksimal dan audit) menunggu keputusan pemilik.
- **Temuan UAT pemilik (Android dan iPhone, 24 Des):** notifikasi "Akses baru aktif" tiba di akun kedua setelah Ubah peran (LULUS). Tombol "Tugas baru" tidak muncul pada Asisten tanpa anggota di bawahnya: **sesuai desain** (`team-panel.tsx`), hanya kurang penjelasan. Entri undangan salah ketik berstatus Ditarik (LULUS). Masih ada undangan Menunggu dengan email berakhiran `.con` dan dua mandat Asisten untuk email yang sama; pemilik diminta menarik dan mencabut.
- **Bug ditemukan dan diperbaiki (PR `feat/password-ux`):** membuka Link password saat sesi Access sudah ada langsung membuka Beranda, karena form atur password hanya dirender di layar belum masuk dan token dibuang. Kini lembar "Atur password" tampil juga saat sudah masuk. Baris "Link password" dan "Ganti password" diberi keterangan, dan form diberi kalimat pengantar. Uji E2E baru lulus desktop dan mobile dan **gagal bila perbaikan dicabut** (mutasi); spec password dan access lain tetap lulus; typecheck, lint dan anggaran UI lulus (JS 101.616 B dari 115.000, CSS 5.885 B dari 6.500). Belum terpasang di staging sebelum digabung dan di-deploy.
- **Skor 61/85 tidak berubah**; production **NO-GO**.

## Worker staging dipasang: versi `e12a3f70` · 23 Desember 2026, 20.01 WIB

Atas izin eksplisit pemilik ("saya izinkan, lanjutkan", 20.01 WIB), setelah pemilik mengunggah versinya sendiri dari laptop.

- **Cara:** repo tidak punya konfigurasi `wrangler` (build memakai alat `cf`), dan runbook melarang deploy konfigurasi buta karena `workersDev:false` bisa mematikan hostname staging. Karena itu dipakai jalur **versi**: build offline dari `8191473` (`AYN_OFFICE_TARGET=postgres-staging`, push simulasi, `AYN_STAGING_V33=true`), `wrangler versions upload` oleh pemilik (tanpa trafik), lalu deployment 100% lewat API versi. Pengaturan Worker tidak diterapkan ulang.
- **Hasil (dibaca ulang):** versi `e12a3f70-487d-4473-80b8-b7b7a2e92b4f` (nomor 46), deployment `1cdd70d7-b590-4953-8a33-6f44f0a1d11c`, 100% trafik. `workers.dev` tetap aktif, preview tetap mati. Binding sama dengan versi lama ditambah `ENABLE_POSTGRES_STAGING_V33=true`; secret Storage terbawa.
- **Rollback:** versi `37eb32ba-88ad-4673-8d69-a65da42c99e3` (deployment `8ed3945e`) tetap ada. Kembali dengan deployment 100% ke versi itu; migrasi database tidak ikut dikembalikan (semuanya aditif).
- **Bukti pemilik (9 foto iPhone, 20.04 sampai 20.07 WIB, tanpa email atau kode di dokumen ini):** Access menampilkan halaman login Cloudflare; Beranda; Sekretariat (Pusat dokumen, satu dokumen UAT berstatus Draf); Mandat aktif dengan aksi **Ubah peran**; Agenda (hari dan bulan); **Operasi kampanye** (Register kegiatan dan kunjungan, V33); **Peta wilayah** (katalog sintetis, 3 lokasi). Semua LULUS pada tampilan.
- **Ubah peran terbukti di staging:** database menunjukkan satu audit `mandate.role_changed` pada 23 Des sekitar 20.05 WIB, mandat Administrator lama ditutup (`previous_mandate_id` cocok) dan tidak ada audit `mandate.revoked` baru. Peran anggota kedua kini Asisten dengan akhir mandat tetap 26 Des 2026 08.45. Pengujian oleh pemilik, akun sintetis.
- **NOT TESTED:** respons 401 anonim dari luar (sandbox tidak boleh menjangkau hostname), login password, notifikasi "granted" pada akun kedua, tombol "Tampilkan semua bawahan", unggah arsip, E2E penuh terhadap staging, Worker lama vs baru pada rute lain.
- **Skor 61/85 tidak berubah** (belum ada penutupan kriteria); production **NO-GO**.

## Cabut mandat gagal di staging, diperbaiki dengan 0055 · 24 Desember 2026

Pemilik melaporkan "Gabisa dicabut" (pesan "Perubahan tidak tersimpan"). Log Postgres: `permission denied for table access_audit`. Penyebab: migrasi 0053 membuat trigger `audit_mandate_lifecycle()` membaca `access_audit` (untuk diam saat ganti peran), sedangkan role runtime staging hanya boleh INSERT. Setiap pencabutan mandat gagal; perpanjangan dan ganti peran tidak terkena karena tidak melewati cabang itu.

- **Perbaikan:** migrasi `0055_mandate_lifecycle_audit_definer.sql` (fungsi trigger berjalan dengan hak pemilik, `REVOKE ALL FROM PUBLIC`). Role runtime tidak mendapat hak baca baru. Diterapkan ke staging sebagai `ayn_0055_mandate_lifecycle_audit_definer` (ledger 41).
- **Tes:** PGlite sebagai role runtime: cabut menghasilkan satu baris audit `mandate.revoked` dan satu notifikasi `revoked`. Tanpa 0055 tes gagal dengan galat yang sama persis (mutasi terdeteksi).
- **Belum diuji:** cabut dari aplikasi staging oleh pemilik. Skor 61/85 tidak berubah; production NO-GO.

## Rapi layar Mandat anggota aktif · 24 Desember 2026

Pemilik mengonfirmasi cabut mandat berhasil di staging setelah 0055 ("Mandat dicabut."), lalu meminta tampilan dirapikan. Hanya markup kelas dan CSS (`mandate-panel.tsx`, `desk-admin.css`): ringkasan menjadi kartu, tombol alat menjadi chip, filter tersegmen, tiap mandat menjadi kartu dengan lencana peran dan tombol aksi grid (Cabut mandat bergaris merah). Tidak ada perubahan perilaku atau API. Tes e2e akses dan ganti peran lulus (desktop dan mobile); locator tes "bawahan aktif" dipersempit ke pesan status. Belum dipasang ke staging (perlu Worker baru). 61/85; production NO-GO.

## Rapi kartu mandat dan riwayat undangan · 24 Desember 2026

Foto pemilik di Worker `5aeae2a4` (314b3d1): filter sudah bagus, tetapi isi kartu mandat menempel ke tepi dan tombol aksi tanpa bingkai karena `premium-operations.css` (padding 6px 0 dan border transparan) lebih spesifik. Perbaikan: spesifisitas CSS dinaikkan dan gaya kartu dipakai juga di Riwayat undangan (kartu per undangan, filter chip, tombol Tarik undangan merah). Hanya kelas dan CSS. Tes e2e akses, ganti peran, serah terima dan device-polish 18/18; anggaran UI lulus. 61/85; production NO-GO.

## Audit kelas bug "trigger membaca tabel tanpa hak" · 24 Desember 2026

Setelah bug cabut mandat (0055), semua fungsi trigger non-definer di skema `ayn_office` diperiksa terhadap hak role runtime staging. Hasil: tidak ada fungsi lain yang membaca tabel tanpa hak SELECT. `audit_delegated_invitation` membaca `pora_event_access_closures` lewat hak kolom (0011), sisanya hanya INSERT ke tabel audit. Tes PGlite sebagai role runtime sekarang mencakup perpanjang, cabut dan tarik undangan (urutan audit: invitation.issued, mandate.renewed, mandate.revoked, invitation.revoked; notifikasi renewed dan revoked). 61/85; production NO-GO.

## Latihan restore independen cadangan staging + keputusan "tidak ada data lama" · 25 Desember 2026

- **Keputusan pemilik (25 Des 06.06 WIB):** tidak ada data lama yang perlu dipindahkan ke aplikasi ini. Cutover histori V1-28 tidak punya sumber untuk diimpor; yang tersisa adalah bukti backup dan restore data aplikasi sendiri.
- **Latihan restore (lokal, tanpa egress, tanpa menyentuh staging):** cadangan logis staging 23 Des (SHA-256 `5e4db421…d05d87`, 68 tabel, 101 baris) dipulihkan ke PGlite baru yang dibangun dari migrasi 0001 sampai 0055. Hasil: **66 dari 68 tabel sama persis** (jumlah dan digest per tabel). Dua selisih bukan kehilangan data: `commerce_demo_orders.items_json` (teks JSON, urutan kunci berbeda) dan `pora_event_reports.finalized_at_ms` (kolom yang baru ada setelah cadangan; nilai awal null). Dua migrasi tidak jalan di PGlite karena ekstensi/skema khusus Supabase (0002 bucket Storage, 0052 pgcrypto); tabel `password_credentials` dan token kosong sehingga tidak terpengaruh.
- **Belum dibuktikan:** restore ke lingkungan independen sungguhan (proyek Supabase terpisah), byte objek Storage (satu lampiran arsip dan satu lampiran tugas), dan cadangan baru setelah migrasi 0053 sampai 0055. V1-28 tetap Terblokir sampai itu ada. Skor 61/85; production NO-GO.

## UAT HP 25 Desember dan simbol hari ini di Agenda · 25 Desember 2026

Pemilik menguji lewat Android (mode gelap): navigasi Menu, Sekretariat (register surat, pusat dokumen, detail dokumen), Agenda mingguan. Hasil pemilik: "semuanya lolos". Langkah lampiran TXT (status, pratinjau, unduh, penolakan non-TXT) belum selesai karena bagian "Arsip dokumen" berada di bawah formulir versi pada Detail dokumen; V1-29 tetap Parsial sampai itu dicoba. Temuan visual: angka hari ini di strip minggu tampak lonjong dan dikelilingi kotak. Perbaikan CSS di `premium-agenda.css`: lingkaran 34 px tetap, cincin untuk hari ini yang tidak dipilih, kotak latar tombol dihapus, cincin fokus mengikuti lingkaran. Dicek dengan screenshot Chromium mobile gelap; e2e agenda dan device-polish 12/12; anggaran UI lulus. Belum dipasang ke staging. 61/85; production NO-GO.

## Lampiran TXT lulus di HP dan umpan balik simpan dokumen · 25 Desember 2026

Pemilik (Android, Worker `fc296307`): unggah dan unduh lampiran TXT di Sekretariat lulus (nomor 5 UAT HP); satu lampiran "1/8" tampil di dokumen final. Pemilih file Android hanya menawarkan .txt sehingga penolakan non-TXT terjadi di pemilih; penolakan di aplikasi (file lebih dari 64 KiB) belum diuji. Temuan UX: "Simpan versi baru" berhasil (versi naik) tetapi tanpa tanda terlihat, sehingga pemilik mengira gagal dan menyimpan berulang (versi 6, 7); dokumen tetap Draf sampai "Finalisasi dokumen". Perbaikan: pesan status di Detail dokumen setelah simpan dan finalisasi (`documents-panel.tsx`, `desk-admin.css`); tes e2e secretariat menambah asersi dan gagal tanpa perbaikan. V1-29 tetap Parsial. 61/85; production NO-GO.

## Worker 951b0bf1 dan hasil UAT HP Android 25 Desember · 25 Desember 2026

- **Staging:** versi `951b0bf1-27a0-4eeb-82f2-50c50b46cc39` (sumber `4218b87`) aktif 100% sejak 25 Des 10.35 WIB (deployment `b3f527e9-5157-4afc-8613-1f933404b30d`); sebelumnya `fc296307`. Urutan rollback: `fc296307`, `0adaf1de`, `5aeae2a4`, `6aa7d1a1`, dan seterusnya. Binding diperiksa lengkap sebelum pengalihan.
- **Hasil pemilik (Android, mode gelap), PASS:** (1) pesan "Versi baru tersimpan sebagai draf" muncul setelah Simpan versi baru; (2) finalisasi dokumen menampilkan pesan final dan Unduh PDF berfungsi; (3) penanda hari ini di Agenda berupa lingkaran rapi.
- **NOT TESTED:** penolakan file TXT lebih dari 64 KiB di aplikasi (opsional; pemilik meminta dianggap lulus, tetapi tidak diuji sehingga dicatat belum teruji). iPhone, tanggal/keyboard iPhone, uji Excel di HP, retensi dan rollback lampiran runtime.
- **Skor:** V1-24 dan V1-29 tetap Parsial (iPhone dan retensi belum ada). 61/85; production NO-GO.

## Gateway pasif dan hold/reseal dipromosikan jadi migrasi 0056 dan 0057 · 25 Desember 2026

- Dua proposal SQL dipindah dengan `git mv` menjadi `0056_passive_archive_gateway.sql` dan `0057_passive_archive_hold_reseal.sql`; semua tes dan dukungan tes yang memuatnya diperbarui. Isi SQL tidak berubah (hanya komentar kepala). Unit penuh 155 file lulus, 464 tes lulus (sebelum dan sesudah sama).
- **Staging tidak disentuh.** Staging memakai jalur lampiran sederhana (`archive_attachments`, migrasi 0033) yang diuji pemilik. Gateway pasif hanya aktif lewat flag `passiveArchiveGateway` pada profil development dan tidak ada di build staging. Mengaktifkannya berarti mengganti jalur unggah (karantina, segel, pratinjau sandbox, hold/reseal) sehingga perilaku yang dilihat pemilik berubah; butuh keputusan pemilik.
- **V1-29 tetap Parsial:** juga masih menunggu latihan pemulihan oleh operator, IAM operator dan verifikasi cadangan Storage. 61/85; production NO-GO.

## Migrasi staging diterapkan sampai 0054 · 23 Desember 2026

Atas izin eksplisit pemilik ("Ya terapkan semuanya migrasi ke stagging", 14.31 WIB). Proyek Supabase staging `nscbitmsewmixfcojaka`, lewat `apply_migration`, satu per satu, berhenti pada kegagalan pertama (tidak ada yang gagal).

- **Sebelum:** backup logis tabel (68 tabel, 101 baris, sesi dikecualikan, SHA-256 `5e4db421336c8b7d6da050ab0d1298055480d11a44c907db64196cc1d0e05d87`), disimpan di luar GitHub. Byte objek Storage staging (1 objek sintetis 55 byte) tidak dibackup; pemilik menyetujui pengecualian itu.
- **Diterapkan:** `ayn_0038` sampai `ayn_0049`, lalu `ayn_0053_mandate_role_change` dan `ayn_0054_staging_mandate_role_change_role`. Ledger: 26 menjadi **40** entri.
- **Diverifikasi (read-only setelah terapan):** 83 tabel, **0 tabel tanpa RLS**; EXECUTE `change_mandate_role` benar untuk peran staging dan salah untuk `anon` dan `authenticated`; trigger notifikasi ada; kolom `finalized_at_ms` ada; jumlah baris mandat (5), identitas (5), tugas (2) tidak berubah. Baris `access_audit` 29 (27 saat backup; selisih aktivitas masuk setelah backup).
- **Belum dilakukan:** Worker staging **tetap `37eb32ba`** (kode lama); login password dan UI "Ubah peran" belum aktif karena belum ada pemasangan Worker. Rehearsal 0038 sampai 0049 pada salinan lokal dilewati atas keputusan pemilik "kalau eror kita perbaiki"; tidak ada uji fungsional terhadap staging.
- **Perhatian:** migrasi 0048 menambah aturan bahwa laporan PORA hanya bisa final jika acaranya sudah selesai dan berakhir. Worker lama bisa menolak finalisasi laporan untuk acara yang belum berakhir. Itu perilaku baru yang disengaja di kode terbaru.
- **Rollback data:** semua migrasi menambah; tidak ada penghapusan. Jangan hapus objek; pemulihan dari backup hanya dengan alasan teknis tertulis dan izin pemilik.

Skor **61/85 tidak berubah**; production **NO-GO**.

## Suite unit penuh pada integration `59f0b2a` · 23 Desember 2026

Dijalankan di sandbox (Node 22): 161 berkas, 458 tes lulus, 13 dilewati, **5 gagal**. Kelimanya (`agenda-catalog-location`, `google-postgres-sync-lease`, `postgres-push-lease`, `postgres-push-one-shot`, `postgres-push-rotation`) memuat semua migrasi ke PGlite polos, sedangkan migrasi 0052 (login password) butuh `pgcrypto`: regresi dari penggabungan login password. Perbaikan hanya di tes (memuat ekstensi `pgcrypto`); setelah perbaikan kelimanya lulus (6/6). Suite penuh belum diulang setelah perbaikan; e2e penuh tidak dijalankan di sandbox. Skor 61/85 tidak berubah; production NO-GO.

## Prasyarat pemasangan staging · 23 Desember 2026

`docs/STAGING_INSTALL_PREREQUISITES_2026-12-23.md` merangkum keadaan staging yang dibaca ulang (ledger 26 entri; belum ada 0038 sampai 0049, 0053, 0054; Worker `37eb32ba`), gerbang, urutan, dan rollback. Hanya rencana; tidak ada yang dijalankan. Keputusan pemasangan tetap tertunda di pemilik. Skor 61/85 tidak berubah; production NO-GO.

## Ubah peran mandat (opsi C) · 23 Desember 2026

Pemilik memilih opsi C. Kode ada di cabang `feat/mandate-role-change` (migrasi 0053 dan 0054, route `POST .../mandates/:id/role`, daftar `view=tree`, UI "Ubah peran"). Tes: PGlite 1/1 dengan 10 penolakan dan 3 mutasi terdeteksi, e2e 4/4, tes delegasi/akses/password terkait 21/21, tsc dan eslint bersih. Migrasi belum diterapkan ke staging dan Worker belum dipasang. Detail: `docs/MANDATE_ROLE_CHANGE_DESIGN_2026-12-23.md`. Skor 61/85 tidak berubah; production NO-GO.

## Bukti UAT identitas kedua dan konfigurasi Access App Launcher · 23 Desember 2026

- Pemilik masuk ke staging dengan identitas kedua (One-time PIN lalu pendaftaran MFA). Semula gagal karena aplikasi Access "App Launcher" hanya menerima metode Cloudflare dan satu email. Pemilik menambah One-time PIN dan email kedua di dashboard Cloudflare. Saya hanya membaca konfigurasi Access lewat API (App Launcher, aplikasi staging, Runtime Probe, penyedia identitas) dan tidak mengubah apa pun; dua percobaan ubah lewat API tidak dijalankan (ditolak filter privasi dan mode otomatis).
- Hasil dari foto: beranda terbuka, tombol "Tugas baru" terlihat, Mandat aktif memuat 1 Administrator, Undangan memuat satu undangan diterima. Rincian di `docs/V1_V3_PHYSICAL_UAT_2026-12-20.md`.
- Tindakan pemilik tertunda: periksa entri undangan dengan ejaan email berbeda, rapikan entri email tanpa "@" di kebijakan aplikasi staging, putar atau cabut kunci rahasia Supabase lama.
- Tidak diuji: membuat dan menyimpan tugas baru, keputusan persetujuan, iPhone (tanggal, fokus keyboard). Worker staging tetap `37eb32ba`; login password belum aktif di staging. **Skor 61/85 tidak berubah; production NO-GO.**

## Login password: kode digabung, migrasi 0050 sampai 0052 diterapkan ke staging · 23 Desember 2026

Integrasi `b09043d` memuat `feat/login` (PR #28) dan hashing bcrypt di PostgreSQL (PR #30, migrasi `0052`; Worker Free hanya 10 ms CPU, scrypt di Worker ±140 ms). Dengan izin pemilik, migrasi tambahan **0050, 0051, 0052** diterapkan ke database staging (`nscbitmsewmixfcojaka`) lewat Supabase, setelah prasyarat diperiksa (role, view `active_mandates`, `pgcrypto@extensions`, belum ada tabel password) dan backup logis tersedia. Ledger staging kini 26 entri (`ayn_0050`..`ayn_0052`). Diverifikasi: `hash_password` menghasilkan `$2a$10$`, `check_password` benar/salah/null sesuai, hak EXECUTE hanya untuk role staging (bukan `anon`/`authenticated`), 0 kredensial tersimpan, bcrypt ±75 ms CPU **di database** (bukan Worker), `log_statement=ddl`. **Worker staging belum diperbarui** (versi `37eb32ba` tanpa rute password), sehingga login password belum aktif di staging; 20 migrasi lain tetap belum diterapkan. Belum diuji: Worker memakai fungsi ini, perilaku di bawah Access, log parameter selain `log_statement`. Rancangan: [AUTH_PASSWORD_LOGIN_DESIGN_2026-12-23.md](AUTH_PASSWORD_LOGIN_DESIGN_2026-12-23.md). **Skor tidak berubah** (61/85); production **NO-GO**.

## Latihan backup/restore logis (2/2 lulus) · 22 Desember 2026

`tests/unit/passive-gateway-restore-live-storage.test.ts` (opt-in `AYN_LIVE_STORAGE=1`, menolak ref staging, objek dibersihkan): unggah ke Storage nyata, ekspor baris `passive_archive_files` dan audit beserta byte objek, hapus objek, bangun database baru yang kosong, pulihkan baris lalu objek di kunci asli (tanpa timpa), `reconcile` melaporkan hilang sebelum dan bersih sesudah pemulihan, lalu gateway melayani unduh/preview lagi dengan digest terverifikasi. Ini latihan **logis**, bukan backup provider: backup Storage Free plan tidak diasumsikan. Divalidasi hanya terhadap Storage tiruan di memori (bukan bukti); typecheck/eslint lulus; terlewati tanpa opt-in. **Status: PASS pada Storage nyata, 2/2** (dijalankan pemilik, 22 Desember 2026; bucket kembali 0 objek, diperiksa lewat SQL). Cakupan terbatas pada latihan logis: backup provider (database dan Storage), pemulihan operator, dan UAT perangkat tetap terbuka. **Skor tidak berubah** (61/85); production **NO-GO**.

## Uji live alat rekonsiliasi (2/2 lulus) · 22 Desember 2026

`tests/unit/passive-gateway-reconcile-live-storage.test.ts` (opt-in `AYN_LIVE_STORAGE=1`, menolak ref staging, objek dibersihkan): unggah satu file ke Storage nyata, ekspor manifes dari PGlite, jalankan `reconcile` dengan pembaca Supabase asli (manifes bersih), ubah objek sealed (`sealed_size_mismatch`), hapus (`sealed_missing`), dan pastikan laporan tanpa kunci, digest atau kredensial. Divalidasi hanya terhadap Storage tiruan di memori (bukan bukti); typecheck/eslint lulus; terlewati tanpa opt-in. **Status: PASS pada Storage nyata, 2/2** (dijalankan pemilik, 22 Desember 2026, termasuk endpoint list; bucket kembali 0 objek, diperiksa lewat SQL). **Skor tidak berubah** (61/85); production **NO-GO**.

## Uji live jalur PORA pada Storage nyata (2/2 lulus) · 22 Desember 2026

`tests/unit/passive-gateway-pora-live-storage.test.ts` (opt-in `AYN_LIVE_STORAGE=1`, menolak ref staging, objek dibersihkan) mencakup jalur `kind:'report'`: lingkup (orang luar 404, owner tidak bisa menulis pada laporan buatan asisten), karantina lalu segel, replay/409, preview CSP, unduh, blokir PDF, perubahan byte langsung di Storage (503/404/`failed integrity`), audit. Divalidasi hanya terhadap Storage tiruan di memori (bukan bukti), typecheck/eslint lulus, terlewati tanpa opt-in. **Status: PASS pada Storage nyata, 2/2** (dijalankan pemilik, 22 Desember 2026, commit `bb182c5`; bucket kembali 0 objek, diperiksa lewat SQL). Jalur PORA kini punya bukti live, jalur lampiran finance/team belum. **Skor tidak berubah** (61/85); production **NO-GO**.

## Alat rekonsiliasi manifes versus Storage (baca-saja), kandidat loopback · 22 Desember 2026

`tools/release/reconcile-passive-storage.mjs` membandingkan baris `passive_archive_files` (diekspor owner sebagai JSON: `state, bytes, sha256, quarantineKey, sealedKey`) dengan Storage privat: objek hilang, ukuran atau digest berbeda, kunci tidak valid, dan yatim. Hanya list dan baca, tanpa tulis/hapus; laporan hanya berisi hitungan dan nomor baris, tanpa kunci, nama, digest atau kredensial. Salinan sealed lama yang dipertahankan kebijakan reseal akan terhitung yatim (disengaja). Bukti: `node --test tools/release/reconcile-passive-storage.test.mjs` 4/4 lulus, mutasi (hapus cek digest) tertangkap, eslint bersih. Belum dijalankan pada Storage nyata (perlu ekspor manifes dan kunci Anda). **Skor tidak berubah** (61/85); production **NO-GO**.

## UI legal hold dan reseal untuk owner, kandidat loopback · 22 Desember 2026

`PassiveAttachments` memakai rute `hold` dan `reseal` yang sudah ada (tanpa API baru). Hanya owner yang menerima `legalHold`, sehingga tombol hanya muncul untuk owner: pasang/lepas legal hold (`aria-pressed`, lencana `Legal hold aktif`) dan, untuk entri `failed` dengan alasan integritas/penyimpanan, `Pasang ulang salinan tersegel` dengan konfirmasi dua langkah. Pratinjau yang terbuka ditutup saat reseal. Asisten tidak melihat kontrol apa pun. Bukti: e2e `passive-gateway-fixture` **10/10** (desktop+mobile, termasuk skenario baru: salinan lama yang diubah tetap ada, 2 objek sealed, audit `hold`/`release`/`resealed`/`integrity_failed`, tanpa kebocoran kunci), tsc/eslint/build/ui-budget lulus. Belum diuji: perangkat nyata, jalur PORA. **Skor tidak berubah** (61/85); production **NO-GO**.

## Legal hold dan reseal gateway pasif (API), kandidat loopback · 22 Desember 2026

Proposal `passive_archive_hold_reseal.sql`, rute `POST .../:attachmentId/hold` dan `/reseal` (owner kantor saja), dan kontrak opsional `legalHold`. Reseal non-destruktif: salinan sealed baru dari karantina terverifikasi, objek lama dipertahankan. Bukti: `passive-archive-hold-reseal-native.test.ts` lulus, regresi gateway (native 1/1, kebijakan 4/4, e2e UI 8/8), tsc/eslint/build/ui-budget lulus; uji live `passive-gateway-hold-reseal-live-storage.test.ts` **2/2 lulus pada Storage nyata** (pemilik, 22 Desember 2026; bucket kembali 0 objek). UI owner: lihat bagian di atas. **Skor tidak berubah** (61/85); production **NO-GO**. Rincian: [retensi dan pemulihan](ATTACHMENT_RETENTION_RECOVERY_2026-12-22.md).

## Retensi dan pemulihan lampiran · default dikonfirmasi PO, 22 Desember 2026

[Kebijakan retensi, legal hold dan pemulihan](ATTACHMENT_RETENTION_RECOVERY_2026-12-22.md) menetapkan default (sealed tidak dihapus otomatis, karantina 90 hari sebagai kandidat tinjau, blocked/failed 30 hari, audit tidak dihapus) dan memisahkan yang ditegakkan kode dari yang belum ada (penanda legal hold, jalur pemasangan ulang, latihan pemulihan, cadangan Storage). Dikonfirmasi Product Owner pada 22 Desember 2026. **Skor tidak berubah** (61/85); production **NO-GO**.

## V1-29 / V3-14 · Gateway pasif pada Storage privat nyata, 22 Desember 2026

Proyek Supabase khusus `ayn-office-private-storage` (Free, Rp0, ap-southeast-1), bucket non-publik `ayn-office-private` (5 MiB), RLS aktif pada `storage.objects` dengan nol policy. Staging `ayn-office` tidak disentuh.

- **Bukti (dijalankan pemilik, Windows, Node 24.22.1):** `tests/unit/passive-gateway-live-storage.test.ts` 2/2 lulus (5,7 dtk). Worker, kebijakan dan skema PostgreSQL asli (PGlite); Storage nyata. Tercakup: karantina lalu segel (`gate-quarantine` → `gate-sealed`), replay 200 dan konflik 409, preview (CSP sandbox, no-store, tanpa kunci Storage), unduh (attachment, nosniff), blokir PDF 422, akses silang 404, manipulasi objek sealed langsung di Storage (unduh 503, preview 404, status `failed`/`integrity`), audit, dan pembersihan objek. Setelah uji, `storage.objects` pada bucket berisi 0 baris (diperiksa lewat SQL). Probe adapter terpisah (PR #10) lulus 3/3 pada 21 Desember 2026.
- **Belum dicakup:** kebijakan retensi/legal hold, pemulihan dan rollback, ACL operator, UAT perangkat nyata, lampiran finance/team, jalur PORA pada Storage nyata (hanya jalur Sekretariat yang diuji), cabang kunci publishable pada probe adapter.
- **Skor tidak berubah** (61/85): V1-29 tetap parsial (retensi/rollback terbuka), V3-14 tetap terblokir. Production **NO-GO**. Kunci secret lama pernah terlihat di percakapan dan harus sudah dicabut; uji memakai kunci baru.

## V1-29 / V3-14 · Bukti Storage privat nyata (probe live), 21 Desember 2026

Proyek Supabase khusus `ayn-office-private-storage` (Free, Rp0, ap-southeast-1) dengan bucket non-publik `ayn-office-private` (batas 5 MiB), RLS aktif pada `storage.objects` dan nol policy (anon/authenticated ditolak). Staging `ayn-office` tidak disentuh.

- **Bukti (dijalankan pemilik di Windows, Node 24.22.1):** `tests/unit/supabase-storage-live.test.ts` 3/3 lulus terhadap adapter `attachmentStore` nyata: simpan dan baca ulang objek `gate-quarantine/` dan `gate-sealed/`, timpa ditolak (`x-upsert:false`), hapus lalu baca ulang menghasilkan `null`, dan URL publik tidak menyajikan objek. Setelah tes, `storage.objects` pada bucket berisi 0 baris (diperiksa lewat SQL).
- **Tidak dicakup:** cabang kunci publishable tidak dijalankan (`SUPABASE_PUBLISHABLE_KEY` tidak diisi); alur gateway lengkap (karantina, segel, audit, preview) terhadap Storage nyata; retensi/legal hold; pemulihan dan rollback; UAT perangkat; lampiran finance/team.
- **Skor tidak berubah** (61/85): V1-29 tetap parsial, V3-14 tetap terblokir. Production **NO-GO**. Kunci secret pernah terlihat di percakapan dan harus dianggap bocor serta diganti; kunci baru dipakai untuk uji ini.

## Codex · pengujian mobile Sekretariat dan Persetujuan

Kandidat Codex terpisah memakai baseline `20c80a7`, lalu mengikuti `20e9c9a` yang membawa perubahan Calendar Dot di luar batch ini.

- **V3-13 / V1-24:** pembaca Sekretariat bergerak dua arah dengan cursor riwayat versi yang sudah tersedia. Fokus pindah ke judul setelah versi terverifikasi ditampilkan dan kembali ke baris saat dialog mobile ditutup. PDF yang masih diminta dibatalkan saat pembaca ditutup atau versi/mandat berubah. Pembukaan ulang tetap dapat mengunduh PDF. Chromium desktop/mobile mencakup jawaban dokumen/versi yang salah, retry versi tepat, keyboard dan 320 px, serta alur PA → disposisi/arsip → finalisasi oleh Pimpinan dan unduhan.
- **V3-08:** skenario mobile tertunda lulus pada Vite loopback → Hono → PGlite. Setelah respons pertama hilang, retry menghasilkan satu tugas, satu receipt dan satu audit sesuai konfirmasi reviewer. Jalur simulasi tetap di luar paket yang dapat dipromosikan. Bukti desktop sebelumnya tidak diulang.

Bukti sintetis: enam skenario Chromium Sekretariat (tiga per viewport), satu mobile Persetujuan, typecheck, lint perubahan, build lokal, anggaran aset awal (100.235 B JS / 5.827 B CSS gzip) dan penjagaan pemisahan artefak Persetujuan lulus. Gunakan `playwright.preview.config.ts` untuk Sekretariat dan `AYN_APPROVAL_TASK_REHEARSAL=1` dengan `playwright.approval-rehearsal.config.ts --project=mobile` untuk Persetujuan. Matriks tetap **60,5/85 (71,18%)**, 49 selesai, 23 parsial, 13 terblokir. Tambahan bukti ini bernilai **+0 poin**. Retensi/scanner, pemasangan operasional alur Persetujuan, serta UAT fisik dan staging masih terbuka. Staging `3e206fe` tetap aktif. Production **NO-GO**.

## Secure Preview · UI lampiran gateway pasif (Issue #5), kandidat loopback · 21 Desember 2026

Basis `0d538d7`, branch `feat/ayn-secure-preview-ui` (terpisah dari Issue #4). Hanya sisi UI: tidak ada perubahan SQL, rute, adapter, atau kebijakan gateway. Kontrak bertambah satu berkas (`packages/contracts/src/archive-attachment-view.ts`, union halaman pasif/legacy) dan `index.ts` mengekspor `passive-archive-gateway`.

- **Komponen:** `apps/office/src/archive-attachments.tsx` diperluas, bukan diganti. Halaman pasif dirender oleh `PassiveAttachments`; halaman legacy tetap lewat jalur lama (unduh blob 5 MiB) sehingga `secretariat.spec` dan `pora.spec` tidak berubah.
- **Perilaku:** status Indonesia (`Menunggu pemeriksaan`, `Tersegel · aman dipratinjau`, `Ditolak`, `Gagal diperiksa`) dengan alasan terpetakan; hanya entri `sealed` yang punya aksi. Pratinjau memakai `<iframe sandbox="" referrerPolicy="no-referrer">` ke rute `/preview` server (HTML statis dengan CSP sandbox) dan tertutup otomatis bila entri tidak lagi sealed. Unduh memakai tautan `download` ke rute `/download`. Tidak ada blob byte asli maupun kunci Storage di UI. Unggah hanya `.txt` hingga 64 KiB di sisi klien; respons 201/200/422/409/429/404/400-413-415/503/jaringan dipetakan, id unggah dirotasi setelah jawaban pasti dan dipakai ulang setelah kegagalan jaringan.
- **Peran:** owner melihat semua status; asisten hanya sealed. Sesi dicabut terbaca 404 `not_found` (bukan 401); runtime tanpa flag membalas 503.
- **Menjalankan:** `PLAYWRIGHT_CHROMIUM_EXECUTABLE=<chrome> pnpm exec playwright test -c playwright.passive-gateway.config.ts` (PGlite + runtime native `passiveArchiveGateway:true` + Storage palsu dalam proses; tanpa Supabase, Cloudflare, staging, atau production). Playwright tidak dapat mencegat `<a download>`, jadi tes hanya menegaskan atribut `download` lalu menghapusnya di dalam tes; produksi tetap memakainya.
- **Bukti:** 8/8 (4 skenario × desktop dan Pixel 7) lulus; dua mutasi (sandbox `allow-scripts`; aksi pada status non-sealed) membuat tes gagal sebagaimana mestinya; `tsc --noEmit` dan lint bersih; `secretariat.spec` dan `pora.spec` lulus 4/4; build produksi dan `qa:ui-budget` lulus (JS 100.238 B, batas 115.000).
- **Belum teruji:** Storage Supabase nyata (ACL, retensi, rollback), UAT perangkat nyata, lampiran finance/team, dan tes unit backend (tidak terdampak).
- **Skor tidak berubah** (61/85): V1-29 tetap parsial, V3-14 tetap terblokir. Production **NO-GO**.

## Calendar · UI seri berulang (Issue #4), kandidat loopback · 21 Desember 2026

Basis `3ccddc0`, branch `feat/ayn-calendar-ui`. Hanya sisi UI (kepemilikan Codex): tidak ada perubahan SQL, rute, adapter, atau kontrak request/receipt yang sudah ada. Kontrak bertambah satu berkas skema respons (`packages/contracts/src/google-series-response.ts`), dan `index.ts` kini mengekspor kontrak recurrence dan seharian yang sebelumnya hanya diimpor lewat path relatif oleh API.

- **Komponen:** `apps/office/src/google-series-import.tsx`, dimuat lazy dari `GoogleImport` hanya bila `import.meta.env.DEV` dan `VITE_AYN_TEST_GOOGLE_SERIES=1`. Build yang dapat dipromosikan tidak memuat chunk maupun marker; guard `tests/tools/approval-rehearsal-boundary.mjs` (dipanggil `qa:ui-budget`) diperluas dengan `google-series-import` dan `ayn-local-google-series`.
- **Alur:** pilih rentang tanggal sipil WIB (maksimal 31 hari) → `series-discovery`; seri dipisah `Seri bertimestamp` dan `Seri seharian` dan dipilih lewat judul, tanpa ID mentah → preview (`recurring-preview` atau `recurring-day-preview`) → pilih kejadian (maksimal 20) dan centang consent → impor. Kejadian dibatalkan tampil tanpa judul dan tidak dapat dipilih. Hari terakhir yang ditampilkan untuk seri seharian adalah sehari sebelum `endDateExclusive`, termasuk lintas bulan dan tahun. UI hanya mengirim `id` dan `revision` dari server, tidak pernah judul atau tanggal buatan sendiri.
- **State:** kosong, terbatas (`complete:false` tidak dibaca sebagai pembatalan), preview terpotong (impor ditahan), 401, 404, 429, 503, dan 409. Pada 409 UI memuat ulang preview, mengosongkan pilihan dan consent, dan tidak mengulang dengan revisi usang. Impor seharian menampilkan salinan dari `/all-day/imports`; impor bertimestamp memakai jalur Agenda yang ada dan memanggil `onImported`.
- **Temuan perilaku backend (tidak diubah):** pada runtime PostgreSQL tanpa flag lokal, rute seri membalas **503** (`notFound` dipetakan ke `unavailable`), bukan 404. 404 hanya untuk kalender tidak dipin atau zona waktu tidak didukung. Token halaman provider yang berulang pada discovery ditolak sebagai `invalid_provider_page`.
- **Menjalankan:** `PLAYWRIGHT_CHROMIUM_EXECUTABLE=<chrome> pnpm exec playwright test -c playwright.google-series.config.ts` (PGlite + runtime native + provider sintetis, tanpa port Worker, akun Google, Cron, staging atau production). Atur `AYN_CALENDAR_TEST_CHROMIUM_SINGLE_PROCESS=1` hanya bila lingkungan membutuhkannya.
- **Bukti:** 4/4 skenario Chromium lulus (desktop dan Pixel 7), `tsc --noEmit` dan lint delta bersih, 6/6 tes guard batas bundle, build produksi dan `qa:ui-budget` lulus (JS 100.235 B, batas 115.000; tidak ada marker di hasil build), `google-calendar.spec.ts` lulus 2/2.
- **Belum teruji:** Google live, UAT perangkat nyata, iPhone dan bar Android, dan tes unit backend (tidak terdampak). `tests/e2e/calendar-dot-visibility.spec.ts` gagal sama persis pada `3ccddc0` tanpa perubahan ini (menunggu tombol "Bulan"); penyebab: spec tidak menyediakan sesi/agenda sintetis sendiri (berbeda dari `agenda.spec.ts`) dan bergantung pada Worker hidup di belakang proxy Vite, yang tidak tersedia di sandbox; halaman tetap di layar Masuk. Ini kegagalan lingkungan, bukan regresi, dan belum diverifikasi pada lingkungan dengan Worker lokal.
- **Skor tidak berubah** (Issue #4 bukan pemberian poin): V1-05 tetap parsial, V1-06 tetap terblokir. Production **NO-GO**.

## V1-29 · Secure File Gateway, keputusan Product Owner

TXT UTF-8 hingga 64 KiB pada kandidat arsip lokal: karantina otomatis, klasifikasi terbatas, sealed copy privat, audit sebelum keluarnya preview/download, dan status untuk administrator. Format lain ditahan. Gateway bukan antivirus; transport ClamAV tetap opsional dan tidak diaktifkan. 11 tes terarah lulus: filter, adapter Storage terisolasi, serta alur native Worker/PostgreSQL untuk Sekretariat dan PORA dengan Supabase palsu; termasuk karantina sebelum akses, penolakan format, segel berbeda, replay, ACL lintas workspace/mandat, bukti audit, pencabutan akses saat membaca, dan kegagalan integritas. **61/85**, V1-29 parsial; V3-14 tidak dihitung ulang. [Kebijakan risiko, kontrol dan batas rilis](PASSIVE_ATTACHMENT_GATEWAY_2026-12-20.md). Production **NO-GO**, staging tidak diubah. Lampiran finance/team dan Storage aktual belum tercakup.

## Calendar · seri seharian permanen dan integrasi UI

- **Discovery:** `POST /changes/series-discovery` memakai `{fromDate,toDateExclusive}` dan mengembalikan `{series:[{seriesId,title,shape}],complete}`. Hanya kalender sekunder yang dipin, terverifikasi owner dan memakai `Asia/Jakarta`; parent privat/managed atau tidak terverifikasi dikecualikan. Hasil berlabel terpotong jika mencapai batas; persempit jendela. UI tidak perlu mengetik ID sendiri.
- **Seharian berulang:** `POST /changes/recurring-day-preview` menerima `{seriesId,fromDate,toDateExclusive}`, rentang maksimal 32 hari sipil. Kejadian confirmed memberi `id,revision,title,originalStartDate,startDate,endDateExclusive,status`; cancelled hanya identitas dan status, tanpa revision atau judul. `POST /changes/recurring-day-import` memakai input yang sama ditambah `mandateId,consent:true,selected:[{id,revision}]` (maksimal 20). 201 untuk ada salinan baru, 200 jika seluruh batch merupakan salinan yang sudah ada; 409 bila revisi/cakupan bermasalah atau ada benturan jenis. Respons `{entries:[{id,officeEntryId,status}]}`. Ini **bukan** ID agenda bertimestamp; baca dari `GET /all-day/imports` dengan mandat dan jendela tanggal.
- **Perilaku UI:** tampilkan tanggal lokal sipil, jangan konversi ke app midnight, dan hari terakhir di layar adalah sehari sebelum `endDateExclusive`. Jangan izinkan impor dari preview yang terpotong atau cancelled. Upload hanya pilihan ID+revision dan consent eksplisit; GitHub branch UI terpisah. Perubahan jadwal di Google tidak mengubah identitas asli atau menimpa salinan lama. Tidak ada write balik Google, Cron, atau jalur cloud aktif. Route dapat diuji menggunakan fixture dengan `googleRecurringDayImports:true` pada konstruktor development loopback, setelah kedua proposal SQL dimuat pada database sintetis.

**Bukti:** 15/15 tes terarah (empat berkas) lulus, termasuk discovery parent privat, recurrence seharian lintas tahun, rollback saat jenis bentrok, pin/zona salah, revisi usang dan replay setelah ID provider berubah. Regresi seri bertimestamp yang berbagi penyimpanan juga lulus; delta D1 4/4 tetap bukti checkpoint sebelumnya. V1-05 masih parsial: UI dan kontrol promosi/migrasi belum diverifikasi pada kandidat terintegrasi; Google live serta Cron tetap OFF dan staging tetap `3e206fe`. Production **NO-GO**. Tidak ada poin baru. A06 tetap memerlukan bukti lintas sumber yang dibekukan dan pengesahan berwenang; data PORA terkini bukan arsip bersama. Pekerjaan Codex PR #2/#3 tidak disentuh.

## Calendar · impor permanen seri bertimestamp pada kandidat lokal

- Jalur development loopback yang diaktifkan eksplisit menambahkan `revision` untuk kejadian confirmed di `POST /changes/recurring-preview`. `POST /changes/recurring-import` menerima `{seriesId,from,toExclusive,mandateId,consent:true,selected:[{id,revision}]}`, maksimal 20 kejadian dalam jendela 32 hari. Rute membaca ulang provider yang dipin, menolak halaman terpotong, revisi usang, kejadian batal dan akses yang hilang; permintaan tidak boleh membawa judul atau waktu buatan browser.
- Respons `{entries:[{id,agendaId,status}]}`; 201 jika ada impor baru, 200 jika semua sudah tersimpan, 409 untuk konflik seluruh kelompok. Salinan menjadi Agenda kantor dengan audit dan linkage impor native; tidak dapat dikirim balik sebagai event baru. Identitas asli seri/slot disimpan sehingga pindah waktu tidak membuat duplikat atau menulis ulang salinan. Satu sumber tidak dapat diimpor sebagai seharian, bertimestamp biasa, dan berulang secara bersamaan. Tidak menyalin tanpa persetujuan, tidak menjadwalkan Cron, tidak mengimpor seri tanpa batas, dan tidak mengubah data Google.
- Proposal `google_recurring_permanent.sql` bergantung pada proposal seharian. Keduanya di luar ledger otomatis, nonaktif pada Worker bawaan. Belum ada Google live, integrasi UI Codex, bukti UAT eksternal, atau impor recurrence bertipe tanggal saja. Tidak ada perubahan pada frontend, branch Codex, staging, production atau Rekhastha.

**Bukti:** 1 skenario native HTTP → provider sintetis → PostgreSQL → Agenda/audit lulus (14,80 dtk), mencakup rollback satu batch, impor beberapa kejadian, perubahan jadwal, pembacaan ulang salinan dan larangan kirim balik. Regresi delta D1 final 4/4 lulus dalam 16,53 dtk memakai batas setup/tes asli dan runner serial; mencakup penyaringan, retry idempoten, cursor 410 dan Retry-After. Typecheck, lint dan validator skor lulus. Skor **60,5/85**; scope yang lebih luas belum dipromosikan atau dianggap lulus. [Kontrak Codex](CODEX_FRONTEND_API_HANDOFF.md).

## Integrasi backend Calendar setelah `f130fde`

- **Acara seharian:** pada konstruktor PostgreSQL loopback opt-in, `POST /changes/pull?previewAllDay=yes` mengalir dari provider yang dipin ke kandidat seharian dalam transaksi yang sama dengan pembaruan cursor. Hanya sesi, workspace, kalender, generation dan lease yang valid. Pencabutan/reseleksi di tengah fetch menahan halaman dan cursor. Acara privat, perubahan ke jam, pembatalan, atau pull tanpa opt-in membatalkan kandidat lama jika sumber itu muncul; tidak pernah menghapus salinan historis. Proposal menahan satu sumber agar tidak menjadi salinan timed dan date-only sekaligus. API persetujuan dan baca memakai tanggal sipil asli; kode default tidak memasangnya di cloud.
- **Acara berulang:** adapter sekarang dipasang pada `POST /changes/recurring-preview` dengan opt-in konstruktor, nonaktif secara default. Hanya sesi kantor dengan koneksi dan pin yang cocok; grant diperiksa ulang sebelum hasil ditampilkan. ID kejadian yang dipindah tetap sama, hasil terpotong dinyatakan, dan seri tidak ditulis.
- **Kepemilikan:** Dot mengubah core Calendar, proposal PostgreSQL, kontrak, dan tes backend. Tidak ada perubahan pada `apps/office`, tes browser, branch Codex, konfigurasi cloud, atau modul independen Codex. Rute date-only tetap khusus konstruktor development loopback dan proposal tidak ikut ledger migrasi. Jangan aktifkan provider atau promosi staging dari perubahan ini.

**Bukti:** uji HTTP native PostgreSQL dari provider sintetis sampai salinan tersimpan, pergeseran jenis dua arah, pembatalan dan reseleksi pasca-fetch lulus; uji role/consent PGlite dan uji route recurrence D1 sintetis lulus; lint dan hitungan matriks lulus. Uji lama delta D1 yang diminta sebagai regresi tambahan mencapai batas waktu runner; tidak diklaim lulus. Matriks tetap 60,5/85 karena UAT/aktivasi nyata, sinkronisasi otomatis, dan perluasan recurrence di luar cakupan uji belum diverifikasi. Production **NO-GO**.

## V1-05 · impor seharian permanen, rehearsal PostgreSQL

Backend menyimpan judul dan rentang tanggal asli (`date`, akhir eksklusif) hanya setelah konfirmasi eksplisit candidate+revision. Salinan lokal tetap dapat dibaca oleh mandat kantor yang sah setelah putus koneksi Google. Retry tidak menggandakan entri; versi sumber lama, penulisan langsung oleh role uji, dan lintas workspace ditolak. Data penerimaan tersimpan bersama entri; sumber tidak diubah. API belum tersambung ke ingest provider dan belum dipasang pada Worker. 

Adapter acara berulang membaca instance bertimestamp dari kalender sekunder yang dipilih dan dipin. Rentang maksimal 32 hari, maksimal dua halaman; identitas berdasarkan seri dan waktu awal asli, sehingga pindah jam tidak membuat kejadian baru. Pembatalan membawa identitas saja, kejadian privat tidak diproyeksikan, dan hasil terpotong dilabeli. Adapter belum dipasang dan tidak menyimpan atau mengubah seri.

**Bukti:** 1 skenario HTTP/PGlite dari role tersendiri dan 7 tes instance provider sintetis lulus, bersama lint dan pemeriksaan tipe perubahan. Matriks tetap 60,5/85. Tidak ada perubahan frontend/browser, live Google, Cron, staging, production, atau Rekhastha. [Kontrak dan kepemilikan Codex](CODEX_FRONTEND_API_HANDOFF.md).

## Codex · V3-08 Persetujuan → Tugas pada runtime PostgreSQL lokal

Branch `feat/codex-approval-follow-up` dari checkpoint Dot `f130fde`. [Kepemilikan, kontrak, dan rollback](CODEX_V3_08_FOLLOW_UP.md). Codex menangani Persetujuan/Tugas, Dot tetap menangani Calendar. Kandidat ini berdiri sendiri dari PR Sekretariat #2 untuk menghindari duplikasi perubahan.

UI Persetujuan mengecek status native sebelum menawarkan tindak lanjut. POST terkonfirmasi pada persetujuan final membuat tugas untuk pengaju, audit Tugas, dan receipt private dalam satu transaksi. Migrasi 0049 bersifat aditif dan memperketat akses receipt dengan RLS. Retry tidak menggandakan tugas, dan pembukaan ulang menunjukkan receipt yang sudah tercatat. Receipt kini membuka tugas di luar halaman pertama melalui Team Office dengan pengecekan ulang hak baca. Gate development PostgreSQL default off. Staging `3e206fe`, migrasi cloud dan konfigurasi rilis tidak berubah.

Bukti sintetis lulus: 2 skenario HTTP/PGlite (native dan rehearsal, termasuk rollback commit, task terlihat oleh pengaju dan lintas workspace ditolak), 3 regresi Worker/PostgreSQL dengan skema lama, 2 Chromium native desktop/mobile, 1 Chromium mobile rehearsal, typecheck, lint perubahan, build dan pemeriksaan artefak rehearsal. Pada iterasi receipt → Tugas, 2 tes HTTP/PGlite dan 6 skenario Chromium desktop/mobile lulus, termasuk penolakan tugas pindah scope, halaman pertama penuh, navigasi Executive dan alur tindak lanjut Tugas sebelumnya. Pemeriksaan gabungan lokal dengan Calendar Dot `140376a` bebas konflik dan 2 tes HTTP/PGlite lulus, tanpa merge ke branch Dot. Aset awal 100.236 B JS / 5.827 B CSS gzip. Matriks tervalidasi **60,5/85 (71,18%)**, **+0 poin**. Implementasi native untuk alur ini selesai lokal. Alur tulis yang ditetapkan selesai secara lokal. Status V3-08 tetap parsial sampai staging dan UAT terverifikasi. [Inventaris cakupan dan gerbang](CODEX_V3_08_FOLLOW_UP.md#cakupan-penerimaan-dan-gerbang-yang-tersisa). Deployment dan production tetap **NO-GO**.

## V1-05 · pratinjau acara seharian Google

Pratinjau seharian merupakan hasil sementara dari halaman penarikan manual pada kalender sekunder yang dikunci. Menampilkan tanggal asal dengan akhir rentang eksklusif, tanpa mengubah tanggal menjadi jam. Tidak masuk kandidat impor, tidak menyimpan judul seharian, dan tidak ada kemampuan tulis acara Google seharian. Rentang invalid, acara privat/rahasia, berulang, campuran tanggal dan jam, serta event dengan penanda AYN ditahan. Outbox menolak pengubahan/penghapusan apabila event yang sebelumnya dijadwalkan berbentuk seharian. Provider tetap mock; OAuth, sinkronisasi langsung, Cron dan deployment tetap nonaktif. Uji: HTTP/Hono + D1 sintetis untuk pin, sesi, tanggal eksklusif dan penolakan impor; uji outbox mock membuktikan tidak ada PATCH/DELETE pada acara seharian; Chromium mobile lulus untuk penayangan tanggal dan pembersihan setelah 401. Build lokal dengan binding dummy dan anggaran aset awal lulus (100.234 B JS / 5.827 B CSS gzip).

Matriks tetap 60,5/85. Impor seharian yang dapat disimpan sebagai tanggal (bukan rentang jam), kejadian berulang, penarikan otomatis, dan UAT Google tetap terbuka. G07 belum dapat memakai lokasi rencana register sebagai bukti lokasi realisasi; rilis hasil pemilu historis belum punya sumber dan kebijakan agregasi terverifikasi. Staging tetap `3e206fe`; production **NO-GO**.

## V2-10 · penelusuran subkonsep pada metadata versi tepat

Pencarian dokumen pada rehearsal PostgreSQL/Hono sekarang dapat menyertakan turunan konsep yang sudah ditinjau, tanpa harus menebak satu label spesifik. Hasil menjelaskan label tepat atau subkonsep; dokumen yang cocok lebih dari satu label tidak digandakan. Hanya versi terkini dengan grant mandat persis dan RLS native yang dibaca. Label di luar kosakata tidak dianggap sudah ditinjau. Bentuk lama tetap berlaku tanpa opt-in. Tidak membaca judul/isi/lampiran, memakai layanan AI, atau membuka rute Worker.

**Bukti:** 5 tes kosakata fixture, 1 skenario HTTP/PGlite (termasuk grant, versi, cakupan, batas katalog dan kompatibilitas lama), 1 skenario Chromium 320 px (subkonsep, konten rahasia ditahan, dan tata letak tanpa overflow), lint delta dan validator matriks lulus. Percobaan mobile V3-13 tidak sampai ke pembaca Sekretariat: shell masih memuat saat batas awal skenario tercapai. Tidak ada bukti regresi produk di sana; desktop tidak diulang. A02 tetap menunggu definisi indikator, baseline/target, sumber berversi dan pengesah berwenang; jumlah aktivitas bukan bukti dampak.

**Penerimaan:** tetap **60,5/85 (71,18%)**. Katalog operasional dan penetapan grant metadata belum dipasang. Staging tetap `3e206fe`, restore aktual dan UAT akhir belum diverifikasi, production **NO-GO**. Tidak ada tindakan HP/GPG baru.

## Penguatan kandidat mandiri setelah `3a240bf`

- **Calendar:** uji browser terarah di desktop dan viewport seluler memakai agenda sintetis, zona Los Angeles, dan API fixture. Kegagalan GET 503 bisa dicoba ulang tanpa memanggil provider; pratinjau dan konfirmasi tetap memakai WIB, pembatalan konfirmasi tidak menulis, dan GET 401 membersihkan pratinjau. Ini tidak menguji OAuth atau kalender nyata. Uji memakai konfigurasi loopback khusus, bukan suite default.
- **Persetujuan:** UI tindak lanjut simulasi hanya dikompilasi saat Vite development dengan opt-in khusus. Konfigurasi rehearsal menolak mode build agar tidak menghasilkan paket release. `qa:ui-budget` sekarang memeriksa juga bahwa HTML, chunk browser dan bundle Worker yang dapat dipromosikan tidak menyertakan marker, aset atau endpoint simulasi ini. Gate diuji terpisah atas output lokal; tidak menjalankan deployment.
- **A09:** unduhan PDF/XLSX menahan file dan audit persiapan jika basis arsip berubah selama render. Pemeriksaan internal mencakup sumber pengesahan yang sudah ada dan tanggal hingga mikrodetik; hash/identitas tidak diekspor dan tidak menambah SELECT atas catatan audit.
- **Sekretariat:** pembaca dokumen memeriksa ID, jenis dan versi historis sebelum menampilkan isi, provenance atau aksi. Respons yang tidak sesuai tidak dapat membuka preview; retry tetap meminta versi yang dipilih. Tidak ada perubahan grant, scanner, atau retensi.

**Bukti uji:** guard paket lulus 5 tes Node dan diperiksa pada build staging lokal dengan variabel opt-in simulasi sengaja diisi. Uji baru A09 lulus terpisah di PGlite/Hono. Chromium Calendar lulus desktop dan emulasi seluler; Sekretariat dan pemisahan formulir Persetujuan lulus desktop. Pengujian mobile untuk dua perubahan terakhir belum lulus penuh karena batas waktu runner. Semua ini bukti sintetis, bukan UAT atau provider live.

**Penerimaan dan rilis:** tetap **60,5/85**. Kode dan bukti lokal bukan runtime login, restore PostgreSQL 17/ACL Storage, data kabupaten atau kunjungan resmi, maupun UAT fisik. Staging `3e206fe` tidak dipromosikan; production **NO-GO**, Google live dan Cron tetap nonaktif, tanpa biaya tambahan atau perubahan Rekhastha.

## Penutupan parsial setelah `f5f6ad1`

- **G05 dan A05 selesai pada cakupan fixture sintetis.** Peta menampilkan receipt replay historis yang benar-benar dipersistenkan oleh operator terpisah. Kondisi terlambat menghasilkan cut-off baru; fakta dan hasil lama tetap. Laporan Eksekutif membandingkan dua wilayah atau dua periode dengan dasar sumber, periode WIB, versi/checksum batas, dan cakupan yang sebanding; menahan delta ketika dasar berbeda. Kedua alur lulus Chromium desktop/seluler dan tes terarah. Gate geografi resmi dan UAT staging dipisahkan.
- **A07/A08:** Pimpinan dapat meminta perbandingan snapshot LPJ final exact-version dengan buku kini di seluruh cohort, tidak hanya halaman aktif. API menutup angka bagi PA. Verifikasi offline mengurai PDF dan XLSX native yang disajikan dari arsip final dengan Poppler/OpenPyXL; uji HP belum ada. Bukan total kas atau verifikasi transfer aktual.
- **V3-08/V2-10:** formulir loopback Persetujuan → Tugas memerlukan judul baru, tenggat WIB, dan konfirmasi. Simulasi respons hilang tetap menghasilkan satu tugas, satu audit dan satu receipt. Preview terisolasi konsep dokumen kini teruji browser → Hono → PostgreSQL dengan RLS. Alur umum, mount operasional dan UAT masih terbuka.
- **V1-05/A10/A11:** pratinjau Calendar memakai WIB dan muat ulang lokal; tidak mengaktifkan Google. Scheduler sintetis memicu 03.00/06.00, menahan laporan bila sumber telat atau gagal, menjaga tanggal bisnis WIB dan mencegah duplikasi. Tidak ada Cron cloud.
- **V1-24:** pemuatan awal hanya mengimpor kontrak health/sesi yang diperlukan. Validation dan nama ekspor lama tetap sama; perubahan ini tidak mengubah desain atau menggantikan UAT perangkat.

**Bukti kandidat:** lint perubahan, typecheck dan build offline lulus. Startup 100.234 B JS / 5.827 B CSS gzip; kontrak health/sesi tetap identik dan modul privat tetap lazy. Tidak ada pengujian yang dianggap lulus hanya karena fixture lain lolos atau browser dihentikan sebelum skenario.

**Penerimaan: 60,5/85 (71% dibulatkan), 49 selesai, 23 parsial, 13 terblokir.** Peta sisa dan kriteria tidak menukar bukti operasional dengan fixture. Staging tetap `3e206fe`, akses privat tidak diubah, promosi ditahan, production **NO-GO**. Tidak ada biaya atau perubahan Rekhastha. GPG/HP tetap diparkir. [Checklist tunggal](OWNER_MANUAL_RELEASE_CHECKLIST_2026-12-20.md).

## Batch lintas modul · setelah `dd8b19c`

- **V3-08:** alur baru Persetujuan final → Tugas pengaju berjalan pada rehearsal PostgreSQL/Hono di bawah role terbatas. Peninjau berizin harus mengonfirmasi tindakan; tidak ada perubahan keputusan, penyalinan isi pengajuan, atau tindakan otomatis. Tugas, audit native, dan receipt korelasi disimpan dalam satu transaksi. Retry input identik mengembalikan tugas yang sama; input berbeda, sumber belum final, dan sesi/mandat tidak tepat ditolak. SQL proposal tidak masuk ledger migrasi dan adapter tidak dimount ke Worker.
- **Calendar:** tinjauan konflik mempunyai cursor sendiri; pengajuan setelah entri ke-20 kini bisa dibuka tanpa memutuskan entri terdahulu atau menyentuh penyedia. Bentuk lama dan alur impor tetap kompatibel.
- **Sekretariat:** pencarian konsep native terisolasi memeriksa klasifikasi dokumen, modul/divisi, versi terkini dan grant eksplisit; tidak membuka isi/label yang tidak direview dan tidak memakai AI eksternal. Proposal tidak diterapkan.
- **Mandat dan GIS:** histori undangan dapat melihat status predecessor dari baris sah; map loopback menampilkan rilis agregat sintetis per workspace/revisi dengan provenance, data tersaring/tidak tersedia yang tidak disamakan nol, dan tanpa data individu atau import resmi.
- **Laporan:** bukti tahunan memperlihatkan arsip Agenda final dan cakupan LPJ PORA sejenis, terpisah menurut waktu tangkapan/observasi. Diagnosis sumber dan fallback publikasi memeriksa evidensi WIB; receipt yang tidak konsisten tidak dianggap laporan yang sah. Tidak ada penerbitan baru, perubahan seal, atau Cron.

Bukti batch: tes HTTP/PostgreSQL/D1 sintetis untuk pagination, taksonomi, orkestrasi, GIS, sumber snapshot, dan bukti tahunan; tes Chromium desktop/seluler untuk mandat, GIS, diagnosis snapshot, serta bukti tahunan (mobile lulus pada percobaan dengan diagnostik). Chromium Calendar **belum diverifikasi**; emulator macet sebelum menguji fitur. Lint dan typecheck delta lulus; build profil staging lokal lulus dengan 114.977 B JS / 5.827 B CSS gzip. Anggaran JS 115.000 B tidak dinaikkan; skema opsional dipisah dari paket startup. Ini bukan satu regresi penuh final, UAT fisik, atau bukti perubahan staging.

**Penerimaan:** 59,5/85 (70% dibulatkan), 47 selesai, 25 parsial, 13 terblokir; 38 ID / 25,5 poin tersisa. [Peta sisa](V1_V3_ACCEPTANCE_BACKLOG_2026-12-20.md) dan [checklist tunggal](OWNER_MANUAL_RELEASE_CHECKLIST_2026-12-20.md) memisahkan bukti lokal dari izin dan verifikasi eksternal. Staging tetap pada `3e206fe`; belum ada promosi atau migrasi aktual. Production **NO-GO**, GPG/HP diparkir, Google live dan Cron tidak aktif.

## A04 · KPI organisasi dan divisi terlihat pada mandat yang tepat

Setelah checkpoint data `2a20617`, panel Tugas yang sudah ada menampilkan indikator divisi **hanya** pada mandat ketua divisi dengan event/divisi yang sah, saat dibuka. Menyajikan periode WIB, cakupan Tugas dan waktu pemeriksaan; parser strict menolak payload kantor pada panel divisi. Angka nol hanya ditampilkan dari metrik terukur; tidak tersedia tetap berlabel. Tidak menambah grant, UI lintas divisi, sinkronisasi atau snapshot historis. Panel kantor tetap mengukur enam sumber secara terpisah. A04 **selesai pada kandidat lokal** (+0,5); tidak mengubah status A06/A10/A11 atau UAT staging.

Dua Chromium tambahan desktop/mobile (320 px) lulus: pilihan mandat tak lengkap tidak memunculkan panel, tidak ada prefetch/panggilan KPI kantor oleh panel divisi, batas bulan WIB tepat, state nol/tidak tersedia/konten scope salah ditangani. Bukti role nyata relatif kepada sesi fixture PostgreSQL/Hono terbatas tercatat di batch sebelumnya. Total batch 40 tes terarah + 8 pemeriksa matriks/backlog. Delta lint, typecheck penuh, build offline terintegrasi dan batas startup lulus kembali (114.789 B JS / 5.655 B CSS gzip). Bukan satu run regresi penuh produk. **59/85 (69% dibulatkan)**, sisa 38 kriteria/26 poin. [Rincian backlog](V1_V3_ACCEPTANCE_BACKLOG_2026-12-20.md). Staging aktif `3e206fe`; restore PG17, ACL, receipt runtime dan UAT tetap terbuka. Production **NO-GO**; GPG/HP diparkir.

## Batch data terukur dan bukti dari cd30170 · 20 Desember 2026 WIB

Pemilik mendelegasikan keputusan reversible sesuai desain; lihat [backlog dan gerbang](V1_V3_ACCEPTANCE_BACKLOG_2026-12-20.md) dan [checklist eksternal](OWNER_MANUAL_RELEASE_CHECKLIST_2026-12-20.md). GPG dan Termux diparkir. **58,5/85 (69%)**, naik 0,5 di V2-09 dari terblokir ke parsial; 39 kriteria/26,5 poin tersisa. Staging aktif `3e206fe`, promosi dan production **NO-GO**.

- **V2-09/V2-10**: Poppler/Tesseract membaca PDF dan raster sintetis yang dibangkitkan sendiri, menghasilkan teks sama dan jejak versi/hash. Tool menolak masukan eksternal; tidak ada pipeline dokumen privat. Retrieval konsep fixture menambah facet tetap modul, divisi, tipe dan klasifikasi setelah grant exact scope dan versi; tidak membuka tag lama/belum direview. Native mount, UI konsep, scanner dan dokumen nyata belum tersedia.
- **C03/G09**: API/panel pilihan Campaign menampilkan rencana, selesai, dibatalkan, inkonsisten, lalu realisasi audit deduplikasi di tanggal WIB aktual. Status visit independen tetap null; tidak memakai pin Agenda sebagai bukti fisik. [Preflight GIS](OFFICIAL_GIS_BOUNDARY_PREFLIGHT.md) memvalidasi metadata rilis, jenis penerbit KPU/BIG, izin yang dinyatakan, hash byte dan GeoJSON lokal berlingkup review; tidak mengimpor/mengaktifkan batas atau membuka data individu. Izin/penerbit/topologi/hasil UAT aktual masih terbuka.
- **A04/A05/A07**: KPI office baca-saja terukur dari enam sumber berizin dan tampil on-demand; jalur divisi tersendiri hanya Tugas event/divisi yang dicakup mandat. Angka tidak diketahui/ditolak tetap null. Perbandingan Agenda final mengungkap basis dan batas historis secara opt-in; tidak mengklaim geografi/versi sumber yang tidak ada. Rekonsiliasi kas menahan total eksternal bila pasangan tidak sebanding, bruto/audit/histori tidak ditimpa dan alasan tanpa ID bukti tersedia opt-in. Masing-masing tetap parsial; tidak ada data historis/keuangan aktual atau bukti lapangan yang ditarik.

Verifikasi batch: **38 tes terarah** termasuk 4 Chromium desktop/mobile dan OCR dengan engine lokal aktual; 8 uji matriks/backlog. Typecheck penuh, lint delta, build offline profil staging sintetis, dan anggaran startup lulus: 114.790 B JS / 5.655 B CSS gzip (plafon 115.000 / 6.500; headroom JS 210 B). Pertahankan pemuatan lazy sebelum menambah entry. Bukti bukan regresi penuh final/tindakan cloud. Restore PG17, DDL/izin, ACL Storage terisolasi, receipt runtime v7 serta UAT kandidat masih terbuka.

## Batch fitur independen dari 4f4115a · 20 Desember 2026 WIB

[Lajur sisa penerimaan dan keputusan produk](V1_V3_ACCEPTANCE_BACKLOG_2026-12-20.md) memetakan baseline 40 ID/27,5 poin. Setelah bukti A03, sisa 39 ID/27 poin; matriks **58/85 (68% dibulatkan)**, naik 0,5 tanpa klaim produksi. [Checklist pemilik](OWNER_MANUAL_RELEASE_CHECKLIST_2026-12-20.md) tetap dijalankan setelah pemicu, bukan permintaan Termux atau provider sekarang. Kandidat terpisah, staging aktif `3e206fe`, production **NO-GO**.

- **A03 (selesai dalam lingkup fixture tertulis):** endpoint opt-in `periods=observed` dan panel cakupan yang sudah ada merekonsiliasi detail Agenda kantor aktif dan PORA/LPJ menurut WIB (12, 4, 1), tanpa mencampur seri atau nominal. Menampilkan definisi, cakupan, waktu pemeriksaan, data telat setelah tutup tahun, keterbatasan waktu, dan kebijakan pembetulan tanpa menulis arsip. 1 PGlite/Hono + 2 Chromium desktop/mobile lulus. Bukan publikasi historis lintas sumber atau jadwal 03.00/06.00.
- **V3-07:** kelanjutan mandat opt-in menyajikan state predecessor exact-scope dan waktu penerimaan; tidak membuka identitas/token, tidak memberi akses, dan tidak mengubah bentuk lama atau audit saat dibaca. 1 tes restricted-role PGlite/Hono lulus. Ringkasan organisasi penuh dan UAT belum ditutup.
- **G05:** GET loopback mengikat receipt ke workspace, pasangan versi/checksum berurutan, periode/cutoff dan definisi; menolak proyeksi/receipt tertukar tanpa membuka ledger atau fact hash. 10 tes terarah lulus. POST tidak dipasang; sesuai standar jalur Worker hanya baca. Tidak ada perluasan grant.
- **V1-05:** halaman delta Google mock menolak cursor eksplisit rusak/ambigu, tidak menyimpan perubahan prematur, dan mengulang dari cursor tepat pada kalender yang dipatok; 6 tes terarah lulus. Tidak ada Google live dan statusnya tetap parsial.

Integrasi satu batch: 20 tes fitur terarah, 8 tes alat matriks/backlog, lint delta, typecheck penuh, build offline profil staging dan anggaran startup lulus (114.329 B JS / 5.655 B CSS gzip, plafon 115.000 / 6.500). Bukti bukan satu run regresi final/UAT actual. Tidak ada migrasi, upload/deploy, perubahan Rekhastha, akses provider atau biaya baru. Restore PG17, verifikasi DDL/ACL, Storage terisolasi dan receipt v7 tetap menahan promosi.

## Jalur pengembangan tanpa restore aktual · 20 Desember 2026 WIB

Kandidat kerja terpisah; staging aktif tetap `3e206fe` dan production **NO-GO**. [Checklist tunggal pemilik](OWNER_MANUAL_RELEASE_CHECKLIST_2026-12-20.md) menetapkan pemicu mulai; tidak ada tindakan sekarang. Backup terenkripsi sudah ada, tetapi PG17/DDL, ACL Storage aktual dan receipt login runtime v7 masih terbuka. Tidak ada perubahan cloud, provider, migrasi, desain ataupun Rekhastha.

Matriks dihitung ulang dari 85 baris: **57,5/85 (68%)**. V3.1 memiliki 3 selesai, 5 parsial, 1 terblokir. Angka lama 58,5/85 berasal dari ringkasan V3.1 yang tidak cocok, bukan penurunan fitur. `node tools/release/verify-acceptance-matrix.mjs`; 5/5 uji alat lulus. V2-10 ditinjau tanpa patch: katalog/taksonomi sintetis sudah menguji cap dan batas izin; aktivasi native menunggu kebijakan taksonomi dan grant.

Delta kode: V1-04/26 menambah regresi Agenda PostgreSQL untuk batas WIB milidetik, konflik acara kantor yang berwenang, acara privat/batal/bersebelahan/lintas workspace, serta sesi dicabut (1 uji terfokus lulus). A06/A09 menyamakan proteksi daftar/detail arsip Agenda dengan perbandingan/ekspor: segel rusak tidak dianggap final atau dibuka kembali sebagai draf; fixture merah 200, hijau 404 (1/1). G08 memvalidasi ulang JSON rilis tersaring (identitas layer/rilis, cakupan, unit, duplikat dan ambang); tidak menambah grant atau fallback ke data mentah (3 uji baru + 2 PGlite terkait lulus). Tidak mengubah status penerimaan.

Integrasi di atas seluruh blob non-dokumen `9f0f86a` terverifikasi: typecheck penuh dan lint delta lulus; build offline profil staging sintetis lulus dengan startup gzip 113.547 B JS / 5.655 B CSS, batas 115.000 / 6.500 B. Ini bukan deployment/receipt runtime. Suite lama yang tidak terdampak tidak diulang.

### Penguatan C03

C03: saat perbandingan cakupan diketahui dan setiap tautan lokasi lengkap, kontrak kini menolak hasil yang berbeda per wilayah walaupun totalnya cocok. Respons lama dan cakupan tidak diketahui tetap sah. Tiga suite terkait **9/9**; lint delta lulus. Build offline tetap dalam anggaran (113.583 B JS / 5.655 B CSS gzip). Bukti sintetis saja, tidak mengubah skor atau menggantikan batas resmi/UAT. Tidak ada deploy.

## Integrasi PR #1 dan gerbang 0048 · 20 Desember 2026 WIB

[Kandidat dan rencana rollback](STAGING_PR1_0048_RELEASE.md): empat koreksi audit Codex dipertahankan. Lint penuh, typecheck, build staging lokal, anggaran UI dan 16 uji validasi tambahan lulus; tidak mengulang 25 tes Codex. Receipt v7 kini meminta migrasi 0038–0048 dan segel LPJ yang diperiksa dari login runtime asli. Backup aktual dan UAT belum lulus; Worker aktif `3e206fe`, production **NO-GO**.

## Koreksi audit V3.3 untuk review Dot

Branch `fix/v33-audit-followups` dari integrasi `3724564`. A03/A06: runtime menolak finalisasi LPJ sebelum akhir kegiatan, menyegel waktu PostgreSQL dalam milidetik, dan memeriksa versi serta detik snapshot keuangan. Migrasi [0048](../database/postgres/0048_pora_report_finalized_at_ms.sql) menambah kolom nullable dan trigger. Baris historis tetap memakai presisi sebelumnya tanpa backfill. A05/A06/A08: paginasi opt-in, filter tahun/status, pemilihan arsip final lintas halaman, dan penanganan retry capture dengan ID tetap. Tahun hasil cakupan LPJ selalu terlihat. [Kontrak](CODEX_FRONTEND_API_HANDOFF.md#koreksi-audit-arsip-agenda-dan-finalisasi-lpj).

Bukti lokal sintetis: 8 tes PGlite Annual Agenda/cakupan LPJ, 3 tes integrasi Worker PostgreSQL, dan 14 tes Chromium desktop/mobile lulus (arsip, retry, cakupan LPJ, perbandingan, dan unduhan PDF/XLSX). `pnpm typecheck`, lint file TS/TSX yang diubah, `pnpm build`, dan `git diff --check` lulus. Lint seluruh repo masih melaporkan 14 error `no-undef` pada enam file lama yang tidak ikut berubah.

Untuk review Dot: sertakan migrasi 0048 sebelum kandidat runtime PostgreSQL baru, perbarui pin/receipt promosi untuk versi aplikasi dan migrasi yang final, dan pertahankan gerbang backup/restore aktual, probe runtime serta UAT staging. Audit ini tidak mengubah skor penerimaan, LPJ historis, database cloud, atau staging. Production **NO-GO**.

## Review Codex dan opsi backup dari HP · 20 Desember 2026 WIB

[Review 7d7b4c9 dan panduan HP](STAGING_BACKUP_PHONE_PATH.md): uji native sintetis diterima tanpa diulang. Hyperdrive aplikasi tidak dipakai untuk mengekspor backup; asal langsung tetap tidak dapat dijangkau oleh terminal Dot. Penyelesaian memerlukan rute Session Pooler yang benar dan unduhan Storage melalui sesi pemilik. Gerbang backup aktual serta runtime tetap terbuka. Tidak mengubah skor, staging, atau production.

## Pembagian Codex/Dot dan gerbang staging v6 · 20 Desember 2026 WIB

[Handoff promosi](STAGING_PROMOTION_HANDOFF.md): Codex menangani backup aktual PostgreSQL/Storage dan restore terisolasi di branch tersendiri. Dot mengunci receipt v6 pada dua identitas PostgreSQL yang teramati (`session_user`, `current_user`) dan membedakan login aplikasi dari grup grant NOLOGIN. Delapan tes perubahan lulus; tidak mengulang suite aplikasi atau backup. Artefak `b435310` tidak berubah. Promosi tetap menunggu bukti restore aktual dan probe autentik; staging `3e206fe`, production **NO-GO**.

## Backup staging tanpa biaya · 20 Desember 2026 WIB

[Prosedur dan bukti](STAGING_RP0_BACKUP_RESTORE.md): dua error dashboard berasal dari inspeksi katalog dan percobaan role pada latihan. Restore logis sintetis lulus (68 tabel, 115 kebijakan dan satu checksum objek). Backup sumber dan restore Storage aktual masih membutuhkan akses staging privat yang sah; receipt login runtime belum ada. Kandidat `b435310` belum dipromosikan; staging `3e206fe` dan production **NO-GO**.

## Staging privat · latihan cloud b435310

[Catatan bukti cloud](STAGING_B435310_CLOUD_REHEARSAL.md): DDL 0038–0047 dan kontrol katalog lulus latihan transaksional di Supabase staging, semuanya di-rollback dan fingerprint baseline cocok. Empat endpoint anonim tetap di balik Access/TOTP. Kandidat lokal cocok dengan konfigurasi staging; promosi tertahan oleh backup/restore staging dan receipt login aplikasi sebenarnya. Build aktif tetap `3e206fe`; production **NO-GO**.


## Penutupan regresi lokal · 20 Desember 2026 WIB

Regresi kandidat aplikasi `4a82b4e` dijalankan sekali dalam empat bagian: 125 file, 384 skenario. Hasil awal 382 lulus, 2 gagal: bentuk JSON daftar mandat lama berubah dan fixture kesinambungan mandat melewati timeout pada beban gabungan. Keduanya ditutup melalui uji terfokus pada koreksi `5d380fc`: 6 tes Worker/PostgreSQL dan 4 Chromium lulus. Pemeriksaan terisolasi memberi PGlite waktu setup terbatas tambahan tanpa mengubah assertion ataupun timeout runtime. Tidak mengulang file yang sudah lulus. Dua bukti penerimaan tambahan V2-08 dan A01 diuji terpisah; keduanya perubahan tes/dokumen saja. Ini bukan satu run penuh hijau pada SHA akhir.

Build profil V3.3 staging lokal lulus, startup gzip 113.436 B JS / 5.655 B CSS. Pemeriksa deployment tetap menolak binding placeholder dan receipt skema yang belum ada; ini hasil fail-closed yang disengaja, bukan bukti deployment. **58,5/85 (69%)** adalah matriks penerimaan, bukan indikator kesiapan production. Implementasi mandiri yang diidentifikasi pada sprint ini sudah diverifikasi; gerbang tersisa mencakup target dan receipt migrasi staging 0038–0047/rollback, dua identitas uji dan UAT perangkat, provider/scanner/izin data serta definisi resmi. Gunakan [daftar tindakan](V1_V3_MANUAL_GATES.md). Staging tidak diubah; production **NO-GO**.


## Penerimaan A01 · histori sintetis lintas batas tahun WIB

**58,5/85 (69%)**. [Bukti A01](V33_SYNTHETIC_CROSS_YEAR_HISTORY.md) melalui operator PostgreSQL fixture dan Worker baca loopback: fakta satu milidetik di kedua sisi pergantian tahun 2026/2027 masuk periode tepat, riwayat koreksi tidak menggandakan fakta, dan perubahan proyeksi batas tidak menulis ulang fakta/receipt yang sudah disegel. Lulus satu skenario Worker/PostgreSQL baru, lint dan typecheck. Tidak mengekspor ID aktivitas mentah, menjalankan migrasi, atau membuka data operasional.

A05 tetap parsial: arsip Agenda terkunci belum dilengkapi atribusi wilayah, dan receipt GIS tidak membawa definisi/populasi KPI non-elektoral maupun bukti kelengkapan sumber yang sama. Menyatukannya akan menebak cakupan. Gerbang staging/production tetap berlaku.


## Koreksi regresi · kompatibilitas daftar mandat

Klien yang tidak meminta ringkasan kembali menerima bentuk lama `{entries,next}`. Klien PostgreSQL yang memintanya dengan `includeSummary=yes` mendapatkan ringkasan 7/30 hari bila tersedia; nilai ini tidak digeneralisasi menjadi total anggota. UI bisa kembali sekali ke bentuk lama jika Worker versi lebih lama menolak parameter tersebut. D1 tetap bisa melayani daftar tanpa ringkasan. Otorisasi dan `no-store` tidak berubah.

Uji integrasi PostgreSQL yang sebelumnya menemukan bentuk lama berubah kini lulus saat ditargetkan; uji kesinambungan mandat juga lulus pada pemeriksaan terisolasi. Empat Chromium desktop/seluler membuktikan mode opt-in dan fallback. Pemeriksaan ini bukan sign-off atau UAT staging. Matriks tetap **58/85 (68%)**, production **NO-GO**.


## Completion Sprint · penerimaan kolaborasi manual V2-08

**58/85 (68%)**. Uji native Worker/PGlite baru membuktikan alur komite PORA dua divisi: pimpinan event melihat roster berizin; ketua divisi mengirim undangan anggota dengan mandat yang diwarisi; penerima yang tepat membuat sesi dan hanya melihat lingkupnya. Divisi sejawat, event lain dan pemilihan mandat yang tidak sah ditolak; si penerbit dan tindakan tercatat di audit. Alur ini melengkapi bukti Tugas tim, keputusan manual dan disposisi Sekretariat. 1 tes Worker/PostgreSQL, lint dan typecheck lulus. V2-08 selesai lokal; perutean otomatis dan UAT staging lintas peran tetap terbuka.

Tidak ada perubahan aplikasi, skema, staging, Cron atau production. Regresi gabungan kandidat aplikasi berjalan terpisah dan belum boleh disimpulkan lulus dari tes ini.


## Completion Sprint · kesiapan Push, fakta lokasi, dan koreksi UI/operator

**57,5/85 (68%)**. V1-21 selesai untuk fondasi teknis lokal; uji native membuktikan bahwa respons 201/410 untuk langganan Push lama tidak menimpa status atau menghapus langganan pengganti, sementara 410 untuk langganan yang sama tetap membersihkannya. Uji nyata/provider dan perangkat V1-22 terbuka. G06 selesai pada cakupan ledger lokasi sintetis: riwayat append-only menyimpan wilayah dasar yang diketahui meski koordinat kosong; tidak menebak koordinat. Replay/watermark dan bukti lama tetap utuh. Writer lokal tidak boleh mengubah atau menghapus fakta.

- **G05/G08:** replay sintetis pada cutoff yang sama memakai receipt lama; cutoff baru membuat receipt berbeda, dan drift mundur ditolak. Worker loopback membaca kedua receipt. Rilis agregat tersaring pada dua versi tetap berasal dari sumber berbeda; aktivitas split/merge tidak mengubah fakta sumber, rilis yang tersimpan, atau angka sel kecil. Tidak ada DPT individu, data resmi, atau jalur penulisan cloud.
- **V1-05:** Google Calendar menahan PATCH atau DELETE jika acara terkelola sudah memiliki peserta atau daftar peserta dari provider tidak lengkap. Pin dan versi ETag tetap berlaku; tidak memanggil akun nyata. Impor seharian/berulang atau penarikan otomatis belum tersedia, dan UAT provider masih ditahan.
- **V1-24:** setelah keputusan disimpan dan baris pindah/hilang, fokus kembali ke filter status aktif. Uji Chromium 320 px mencakup Escape dan simpan via keyboard; retest perangkat fisik tetap terbuka.
- **V2-10:** [adapter metadata native untuk rehearsal](V2_NATIVE_CONCEPT_REHEARSAL.md) membuktikan pencarian exact/turunan dengan grant versi dan sesi/mandat aktif, tanpa membuka teks/berkas. Proposal tidak dimigrasikan, taksonomi nyata belum disahkan.
- **A03:** [agregat PORA/LPJ per bulan dan kuartal](V33_PORA_COVERAGE_PAGING.md) memakai kohort tahunan WIB yang sama, termasuk batas awal/akhir tahun dan jumlah belum final. Tidak menyatukan data Agenda, menerbitkan arsip, atau membuka nominal ke PA. Statistik terpadu dan cloud tetap terbuka.
- Build profil V3.3 staging **offline** dengan binding placeholder lulus. Pemeriksa deployment menolak target placeholder dan receipt migrasi yang belum tersedia (hasil yang diharapkan); modul startup gzip 113.433 B JS / 5.655 B CSS di bawah ambang. Tidak ada deployment, migrasi aktual, perubahan provider atau Cron cloud. Staging tidak berubah, production tetap **NO-GO**.


## Completion Sprint · versi geografi, audit ekspor, dan mandat KPI

**55,5/85 (65%)**. G03 dan G04 selesai untuk cakupan sintetis yang bisa diuji mandiri. G03: paket persisten dengan dataset, versi, masa berlaku, CRS, atribusi dan checksum; replay membedakan garis batas, tumpang tindih, luar dan tanpa titik. Geometri rusak atau berubah tanpa checksum yang cocok ditolak sebelum menyentuh kalkulasi fakta. G04: dua versi dalam dataset yang sama bisa dibandingkan bolak-balik; identitas area ditambah/dihapus eksplisit dan fakta/receipt sebelumnya tetap utuh. UI simulasi menawarkan dua dari tiga versi; 2 Chromium lulus. Verifikasi nyata, mandat per Dapil dan UAT staging bukan bagian yang ditutup.

- **V1-26/V3-13:** uji PostgreSQL/Worker menahan PDF saat sesi dicabut di tengah alur atau audit gagal di COMMIT. Sesi valid hanya menerima versi final setelah audit tersimpan.
- **A04:** [harness KPI sintetis](V33_FIXTURE_KPI_SCOPE.md) memakai otorisasi native dengan workspace, event, divisi dan reviewer tepat; tidak dibuka di Worker staging/production. Definisi, sumber dan sign-off nyata tetap terbuka.
- Staging tidak berubah, tidak ada migrasi/provider/Cron cloud atau perubahan Rekhastha, dan production tetap **NO-GO**. Ini bukti terfokus, bukan regresi final/UAT autentik.


## Completion Sprint · briefing non-AI, rekonsiliasi LPJ, dan GIS lokal

**54,5/85 (64%)**. V2-12 selesai pada cakupan briefing non-AI kandidat lokal. Panel Perlu Perhatian menggunakan dua aturan yang bisa dibaca: tugas terbuka yang melewati tenggat serta persetujuan actionable pada mandat aktif. Sumber, waktu WIB dan batas cakupan ditampilkan; saat agregat tidak tersedia, panel tidak menebak dari halaman. Tautan hanya membuka modul sumber, bukan mengeksekusi tindakan. Kontrak menolak tanggal bisnis yang tidak cocok dengan stempel waktu WIB; 10 tes unit/Worker PostgreSQL dan 2 Chromium sintetis lulus. V2-08 diperkuat dengan satu uji Worker PostgreSQL melalui dua mandat divisi, tugas/checklist, keputusan eksplisit, audit dan isolasi; tidak menguji routing otomatis atau UAT lintas dokumen.

- **A07:** [cakupan LPJ/RAB tahunan](V33_PORA_COVERAGE_PAGING.md) opsional untuk Pimpinan mengelompokkan bukti seluruh tahun, bukan 20 baris halaman ini. Total RAB beku muncul hanya saat periode WIB tutup dan seluruh LPJ final memiliki snapshot persis. Nol berwenang berbeda dari total tertahan. PA tetap tanpa nominal; snapshot event tidak dipakai menjumlahkan kas atau membuktikan transfer/lampiran. Lulus 5 tes Worker/PostgreSQL dan 2 Chromium.
- **G01/G04/G05/G07/G08:** [entry point GIS loopback](V33_GIS_LOCAL_RUNTIME_READS.md) hanya GET inventaris, pasangan versi, receipt replay yang sudah tersimpan dan agregat tersaring. Mandat/sesi/RLS membatasi ruang; metode/rute lain ditolak sebelum membuka koneksi. Standar staging dan production tidak memasang jalur ini. Lulus 3 tes Worker/PostgreSQL. Batas resmi, mandat per Dapil, UI/UAT staging, dan rilis resmi tetap terbuka.
- **A01/A05:** pembanding arsip Agenda tahunan hanya menerima dua arsip dengan rantai pengesahan yang tervalidasi, sama seperti PDF/XLSX/manifest. Uji Worker membuktikan perubahan sumber yang melintasi batas tahun WIB tidak mengubah hasil arsip; arsip dengan jejak seal tidak sah ditolak. Histori lintas modul dan komparasi resmi masih terbuka.
- Tidak ada migrasi cloud, provider live, jadwal baru pada aplikasi, perubahan Rekhastha atau deployment. Production **NO-GO**. Bukti ini bukan regresi final atau validasi cloud.


## Completion Sprint · bukti penerimaan, cakupan dan pengamanan provider

Matriks naik ke **54/85 (64%)**. V1-27 selesai sebatas latihan sintetis: 68 tabel sumber diklasifikasikan, backup SQLite dan PostgreSQL serta 5 objek dipulihkan independen; kesetaraan namespace, skema, proteksi, data dan digest objek diperiksa. Perubahan byte pada salinan pemulihan ditolak; sumber tidak berubah. Bukan cutover atau bukti restore cloud. C01 selesai untuk register sintetis lewat Worker nyata + PostgreSQL lokal: periode WIB, aktivitas dan kunjungan, status, tautan Agenda kantor/Tugas/katalog yang berizin tanpa isi privat, dan tanpa membuat PORA otomatis.

- C03: [cakupan area rencana sintetis](V33_CAMPAIGN_PLANNED_AREA_COMPARISON.md) opt-in, membedakan area tanpa realisasi, area tak terpetakan, tautan bersama, dan penyebut tidak tepercaya; bukan kunjungan lapangan terverifikasi atau pemerataan resmi.
- A09: [manifest arsip Agenda tahunan](V33_NATIVE_ANNUAL_AGENDA_MANIFEST.md) terikat ke PDF/XLSX final dan versi sumber yang sama; bukti lintas modul belum lengkap. Panel final-only memperlihatkan sumber dan pengesahan WIB sesuai arsip yang dipilih, tidak prefetch dan menolak respons silang arsip. V3-07: ringkasan mandat langsung 7/30 hari dihitung sebelum pagination dan sesuai sesi.
- Google Calendar: cache kalender lain atau pin lama tidak dibaca/dipakai saat pin aktif. Push: konfigurasi live yang belum lengkap gagal sebelum mutasi antrean; simulasi tidak memakai job live. Google OAuth, Push fisik dan scanner privat tetap menunggu gerbang masing-masing.
- Validasi: harness gabungan histori, satu tes penerimaan C01; tes terfokus PostgreSQL/provider tiruan untuk perubahan yang relevan; 6 skenario Chromium dari build lokal, typecheck, lint terfokus, dan build lulus. Belum regresi menyeluruh atau UAT fisik kandidat ini. Staging tetap `3e206fe`; tidak ada migrasi cloud, Cron, provider live, atau perubahan production/Rekhastha.

## Completion Sprint · 0047 pengaitan katalog per entri Campaign

0047 menyimpan satu pengaitan katalog PORA sintetis yang sudah tertaut, setelah Pimpinan meninjau dan mengonfirmasi rencana aktif. PostgreSQL memeriksa ulang sumber, versi BIGINT tanpa pembulatan, scope dan status; menulis stempel waktu serta audit sendiri. Ulangan memakai ID yang sama, stale review harus ditinjau ulang, sumber tidak berubah. UI membedakan katalog kini dan catatan konfirmasi; bukan bukti kunjungan dan bukan input C03. [Kontrak](V33_CAMPAIGN_ENTRY_CATALOG_BINDING.md). Rute dan capability terpisah, default OFF; promosi kandidat sengaja menolak flag tulis.

Bukti: 5 tes capability/HTTP/PGlite termasuk Worker sebenarnya dan BIGINT di atas batas JS, 21 tes probe/preflight, 2 Chromium desktop/mobile, typecheck, lint dan build. Latihan 0047 menjaga 48 tabel legacy, 5 objek, 13 tabel target-only dan rollback DB/file; startup 112.065 B JS / 6.279 B CSS gzip. Receipt v5 dan layout shadow 0047 mencakup 13 tabel native target-only. Catatan yang sudah ada perlu preserve/restore terpisah, bukan truncation. Matriks tetap **53/85 (62%)**; C01 tetap parsial untuk cakupan semua sumber dan pemeriksaan staging. Staging masih pada `3e206fe`, tidak melakukan migrasi cloud, mengaktifkan Cron atau mengubah production/Rekhastha.


## Completion Sprint · panel kesiapan snapshot native

A10/A11: Laporan Eksekutif membaca status sumber native hanya ketika panel dibuka dengan mandat dan tanggal bisnis WIB terpilih. Panel tampil setelah daftar arsip native berhasil dimuat, menyebut 03.00/06.00 WIB sebagai batas rancangan, menampilkan bukti yang masih kurang, dan tidak mengeluarkan angka historis atau menyatakan publikasi/Cron berjalan. Dua Chromium desktop/mobile menguji tidak ada prefetch, pilihan tanggal/mandat tepat, 401/404/503, coba lagi, dan panel hilang ketika rute native ditutup. Typecheck/lint terfokus lulus; tidak ada migrasi, layanan aktif atau deployment. A10/A11 tetap parsial.


## Completion Sprint · halaman LPJ tahunan dan konteks PORA native

- A07: halaman LPJ memuat maksimum 20 event dengan keyset tanggal mulai WIB + ID persis, sambil mempertahankan total cohort tahunan utuh pada setiap halaman. Hanya detail halaman dihitung, Pimpinan tetap melihat buku kini vs bukti LPJ final, PA tanpa angka. Cursor lama/tidak sesuai tertutup; [kontrak halaman](V33_PORA_COVERAGE_PAGING.md) menjelaskan data buku kini bukan snapshot lintas halaman. Tidak membuat klaim kas tahunan final.
- C01: konteks PORA memperlihatkan katalog sintetis saat ini dari event asli yang sudah tertaut ke campaign. RLS Campaign dan PORA diperiksa ulang; tidak bisa meminta event sesuka hati. Bisu untuk event non-PORA, tidak dipetakan, batal, atau di luar izin. Panel memuat saat dibuka dan tidak masuk hitungan C03, kunjungan historis atau analitik elektoral.
- Cakupan regresi aplikasi `a8f5cb0`: proses pertama berhenti pada batas 20 menit (13.49–14.09 WIB) setelah 105 file, lalu 8 file yang belum melaporkan hasil lulus 16/16. Gabungan awal: 350 lulus, 4 gagal pada run awal, dan 2 tidak sempat dijalankan dari 356 skenario. Dua timeout PORA/staging lulus setelah boot dipisah; dua replay GIS dan satu Push one-shot lulus terfokus tanpa perkakas cloud. Alur Keuangan D1 yang sebelumnya belum selesai kini dibagi tiga fase terurut dengan fixture sama, assertion lama tetap, 3/3 lulus 14,37 detik. Ini bukti terpartisi, **bukan satu regresi final tanpa interupsi**. Tes yang lulus tidak diulang.
- Bukti perubahan baru: 7 tes LPJ/PGlite + 3 tes konteks/Hono + 1 tes melalui Worker staging lokal; 4 Chromium desktop/mobile pada aplikasi gabungan, typecheck, lint terfokus dan build lulus. Anggaran awal 111.818 B JS / 6.279 B CSS gzip. Worker test menemukan fallback parent 503 pada route yang dinonaktifkan; C01/C03/C04/GIS observasi sekarang mengirim 404 eksplisit untuk jalur tertutup/tanpa scope, tanpa mengubah izin. Matriks tetap **53/85 (62%)**; A07/C01 tetap parsial. Staging `3e206fe` tidak diperbarui, Cron tetap mati, production **NO-GO**. Tidak ada perubahan data nyata, provider, billing atau Rekhastha.


## Regresi exact aplikasi · pisahkan boot dari skenario yang diuji

Run serial pada aplikasi `a8f5cb0` diteruskan tanpa mengulang file yang telah lulus. Dua timeout 25 detik (PORA parity dan restricted PostgreSQL staging HTTP) berhasil pada rerun terfokus setelah inisialisasi DB fixture diberi deadline terpisah; assertion dan batas produk tidak berubah. Skenario Keuangan D1 panjang masih timeout; pemisahan boot dan kenaikan terbatas tidak membuktikan lulus dan tidak diterapkan ke tes tersebut. Setup fixture operator replay GIS juga belum memberi hasil final. Regresi menyeluruh masih terbuka. Staging, Cron dan production tidak diubah.


## Bukti staging saat ini dan probe katalog kandidat

Pemeriksaan metadata **baca-saja** 20 Desember 2026 sesudah 13.50 WIB: Worker privat tetap `3e206fe` versi Cloudflare 45 (100% trafik); Cron 0. Supabase staging punya Agenda native dan role grup dibatasi; objek yang diperiksa untuk 0038–0043, 0045 dan 0046 belum ada. Tidak ada pembacaan baris kantor atau perubahan cloud. [Probe katalog](../tools/release/staging-v33-catalog-probe.sql) baru memeriksa skema, RLS, role sesi, fungsi dan grant; 1 tes PGlite lulus untuk baseline hilang, bentuk lengkap, `SET ROLE` yang bukan autentikasi nyata, transaksi tulis, serta perubahan grant/RLS. Tidak mengganti receipt asli Hyperdrive, restore/cutover, atau UAT. Jangan mempromosikan artifact V3.3 pada skema lama. Regresi kandidat kode `a8f5cb0` belum selesai dan staging tidak dipromosikan.


## Completion Sprint · cakupan lokasi, kesiapan snapshot dan pengamanan cutover

- C03 native GET + panel on-demand: hanya cakupan lokasi katalog sintetis dari tautan Agenda kantor eksplisit pada entri selesai, 1–32 hari WIB. Jalur berizin dari PostgreSQL, rincian per area tidak tersedia untuk mandat terbatas, tautan bersama dikeluarkan, hasil parsial mempertahankan nilai belum diketahui. Ini bukan bukti kunjungan, heatmap atau metrik elektoral.
- G05/G06: observasi katalog 0046 mencatat kondisi saat dibaca dengan waktu DB, akses owner/PA, receipt immutable dan retry utuh. Flag capture kedua default off dan ditolak verifier promosi ini. Sumber, boundary dan histori tidak ditulis ulang. Preflight v4 schema 0038–0046; fresh shadow 0046 wajib memiliki 12 tabel native kosong, atau berhenti dan rencanakan preserve terpisah.
- A10/A11: readiness DB membedakan belum waktunya, perubahan setelah cutoff, timestamp tidak konsisten dan belum ada bukti sumber. Tidak mengklaim payload atau publikasi 03.00/06.00. V2-10: proposal SQL tidak dimigrasikan, ACL versi/mandat dan RLS teruji, tanpa membuka byte dokumen, label operasional atau grant aplikasi.
- Bukti: 11 tes PGlite/HTTP terfokus, 18 tes Node preflight, 2 Chromium Campaign, 4 Chromium Agenda (Minggu dan navigasi dipilih, light/dark dan desktop/mobile; bar OS menunggu perangkat fisik), typecheck, lint terfokus, build dan budget 111.675 B JS / 6.279 B CSS gzip. Latihan 0046 lulus 48 tabel legacy, 5 objek privat, 12 tabel native kosong, rollback DB/file dan sumber tetap sama. Regresi serial `5515016`: 338 lulus/342, empat timeout 5 detik di CMS, Commerce dan dua kasus PORA. Empat kasus lulus dengan batas terfokus 20 detik untuk simulasi; assertion dan batas aplikasi tidak berubah. Regresi exact kandidat terbaru belum memiliki hasil menyeluruh. Semua tetap parsial pada acceptance matrix **53/85 (62%)**. Tidak ada perubahan staging, data nyata, Google live/Cron, production, atau Rekhastha. Gerbang eksternal dan UAT tetap terpisah.


## Completion Sprint · cakupan tahunan LPJ PORA native

A07: `GET …/analytics/annual-pora-coverage?mandateId=…&year=…` terpasang pada profil development opt-in V3.3; tidak memerlukan migrasi baru. Pimpinan melihat LPJ final vs buku kini dan selisih RAB/buku per kegiatan. PA hanya melihat status dan jumlah. Tahun berdasarkan mulai WIB dan masa pengamatan server; cohort status saat ini bukan replay as-of. Tidak menerbitkan saldo kas, menulis histori, atau menambahkan aktivasi jadwal. Panel on-demand memakai desain kandidat. PGlite/HTTP 3 tes termasuk Worker sebenarnya dan flag off, 3 regresi fixture, Chromium desktop/mobile 2/2; typecheck/build, budget awal 110.938 B JS / 6.279 B CSS gzip. A07 tetap parsial dan matriks **53/85 (62%)**. Staging belum diubah dan production tetap NO-GO.

## Completion Sprint · C02 penggantian rencana dan regresi

0045 menambah supersession atomik: rencana asal dipertahankan dengan audit pembatalan dan pointer pengganti, tidak mewariskan tautan, terminal tidak dapat diubah, gagal membuat pengganti me-rollback semua, retry manapun tetap idempoten. Scope mandat aktif dan jalur kandidat default off. 3 SQL + 3 HTTP, 2 Chromium panel, dan 2 Chromium workspace gabungan lulus. C02 ditutup untuk cakupan lokal; [matriks](V1_V3_ACCEPTANCE_MATRIX.md) **53/85 (62%)**. Preflight/cutover kini membedakan layout 0044 vs 0045; latihan exact 0045 lulus 48 tabel legacy, 5 objek privat, 11 tabel native target-only kosong, rollback database/file, sumber tetap utuh.

Regresi awal lokal: 323 lulus, 6 gagal, 7 skipped, dua timeout setup. Semua kasus gagal dipulihkan pada rerun terarah: lima file (11 tes) lulus serial tanpa mengubah timeout/kode; fixture staging Agenda memerlukan 0037 dan Google pin sintetis; fixture Push perlu origin/jendela tepat (kontrol runtime tetap). Re-run serial kandidat sekali melalui `pnpm test:release-local`; hasil baru dicatat setelah keluar. Build lokal kandidat lulus JS 110.549 B / CSS 6.279 B gzip. Staging tidak diubah, Google live/Cron/billing tidak diaktifkan dan production NO-GO.

## Cutover histori: skema kandidat V3.3 tidak boleh ditimpa histori legacy

[Preflight](V1_HISTORY_CUTOVER_PREFLIGHT.md) mengenali kesepuluh tabel PostgreSQL-native 0038–0044 sebagai target-only yang harus terbukti kosong pada **shadow baru**. Receipt legacy v2 tidak bisa menggantikan bukti layout V3.3 v3; tabel asing, tabel setengah terpasang, dan data native yang tidak kosong memblokir cutover. Jangan hapus data untuk meloloskan pemeriksaan; histori native membutuhkan jalur preserve/restore terpisah. Latihan sintetis `rehearse-v09` lulus (68 sumber/76 target, 48 tabel legacy dan 5 objek privat, rollback DB+file, sumber tetap sama), 11 tes preflight lulus. Bukan bukti backup/restore sumber nyata atau izin cutover. Matriks tetap **52,5/85 (62%)**; deployment tidak dilakukan.

## Completion Sprint · rekonsiliasi, tautan, ekspor, dan perbandingan native

0042/HTTP/UI: tautan per entri Agenda kantor/Tugas append-only, owner berizin pada kedua sisi; perubahan scope menyembunyikan pointer tanpa menghapus audit. C04: cohort WIB tanpa batas halaman dan drill sumber entri berizin, konflik tidak menjadi realisasi/angka palsu. 2 Chromium gabungan lulus; [matriks](V1_V3_ACCEPTANCE_MATRIX.md) **52,5/85 (62%)**. 0043 PDF/XLSX final Agenda dengan audit sebelum byte dan renderer PDF dipisahkan dari startup. Dua arsip final bisa dibandingkan tanpa klaim dampak; 4 tes browser Annual gabungan lulus. V3-07 status penerus kini terlihat saat diminta (2 Chromium). 0044 hanya preview struktur dan bukti sisi pengeluaran, tanpa publish klasifikasi. Preflight V3.3 v2 meliputi 0038–0044. [Kandidat](V33_RUNTIME_INTEGRATION.md) build synthetic-only 110.422 B JS / 6.279 B CSS gzip, 9 binding; provider/fixture/Cron/preview absen. Regresi unit menyeluruh masih diverifikasi. Tidak ada deploy/Akses Cloudflare/migrasi cloud; production **NO-GO**.

## Completion Sprint · UI native digabungkan dalam kandidat

Campaign runtime tampil hanya setelah capability mandat PostgreSQL terkonfirmasi; rencana dan realisasi harus dikonfirmasi, retry memakai ID lama. Arsip Annual Agenda tampil hanya bagi mandat yang dapat memuatnya, review/final eksplisit, dan tidak mengklaim seluruh sumber. Kas tahunan di Keuangan membedakan bruto, eksternal terverifikasi dan nilai belum tersedia, tanpa kehilangan presisi. GIS dan Briefing native sudah terhubung. Desain Codex dipertahankan; Agenda menggunakan permukaan netral dan asli merah sebagai aksen. Chromium: Campaign wire 2/2 dengan PGlite native, navigasi gabungan 2/2, Annual UI 4/4 terhadap kontrak mock dan backend native diuji terpisah; kas lulus format dan smoke mobile. Typecheck + build gabungan opt-in **lokal** lulus; budget 109.747 B JS / 6.269 B CSS gzip. [Preflight V3.3](V33_RUNTIME_INTEGRATION.md) memverifikasi receipt offline saja, bukan persetujuan/migrasi cloud. Tidak ada staging deployment. Empat dari empat jalur batch native sudah dirutekan dengan UI; matriks produk **52/85 (61%)**, readiness belum siap rilis.

## Completion Sprint · empat jalur backend native, default tertutup

Branch integrasi menambahkan **0038 Campaign**, **0039 cash classification read model**, **0040 GIS katalog**, **0041 Annual Agenda**. Masing-masing memakai tabel/RLS PostgreSQL bukan fixture schema. Route kandidat hanya profil development dengan opt-in `AYN_STAGING_V33=true`. GET capability memeriksa mandat/sesi serta objek DB yang diperlukan; tanpa flag atau migrasi tidak mengiklankan aksi ke UI. Keempat migrasi diuji berurutan pada PGlite sintetis; tes native/HTTP per jalur, typecheck dan build gabungan synthetic-only lulus. GIS UI memakai ringkasan katalog bila scope/periode cocok, fallback berlabel per halaman; 2 tes Chromium lulus. Campaign menyimpan setup, rencana tetap, terminal append-only/retry; belum ada tautan sumber operasional. Konsolidasi kas membuang pasangan transfer sekali **hanya** bila kedua leg reciprocal dan provenance disahkan; bila hilang/ambigu, angka eksternal ditahan, bukan Rp0. Belum authoring/verifikasi provenance produksi. Annual Agenda membekukan hitungan native kantor, review owner berbeda dan final hanya arsip tahun tertutup; bukan Annual lintas sumber. [Panduan kandidat](V33_RUNTIME_INTEGRATION.md). Tidak ada migrasi cloud, flag cloud, provider, Cron atau deploy; matriks **52/85 (61%)**.

## Completion Sprint · Dot mengambil alih integrasi (13.02 WIB)

Branch `integration/ayn-office-v1-v33` berawal dari backend `2783f11` + 28 blob Codex `f5f0b6e` terverifikasi; branch Codex, branch backend lama dan main utuh. V2-12: route native PostgreSQL baca-saja terpasang pada profil development kandidat, dengan scope sesi, workspace, mandat dan RLS. UI mempertahankan desain dan daftar aksi, memakai total cakupan mandat atau fallback yang dilabeli. 7 tes runtime/fixture dan 2 browser lulus. Enam tes UI Agenda (kontras light/dark, 320px, focus form dan regresi filter) dan build lokal lulus. [Preflight baseline](../tools/release/verify-staging-baseline-artifact.mjs) lulus 3 tes dan menolak metadata placeholder; bukan izin deploy. Matriks **52/85 (61%)**, terpisah dari cakupan implementasi/kesiapan rilis. Belum ada perubahan staging, Secret, Google live, Cron, billing, atau UAT fisik. Production NO-GO.

## Completion Sprint · QA kandidat lokal 13.00 WIB

[Rekap dan provenance tes](CODEX_CANDIDATE_LOCAL_QA.md): Codex `f5f0b6e` lulus 8 browser compiled-preview + 2 GIS dev + 2 bridge dev setelah dependency `zod` dikoreksi. Kandidat gabungan source backend `569a574` lulus typecheck, 4 tes jadwal provider, dan build staging-profile **lokal**; budget 108.443 B JS / 6.269 B CSS gzip, tanpa rute/panel fixture, Cron atau provider. V3-10 ditutup untuk fungsi filter rentang WIB 1–32 hari dan wilayah pada fixture desktop/mobile; bukan geometri resmi atau UAT fisik. [Matriks](V1_V3_ACCEPTANCE_MATRIX.md) **52/85 (61%)**, V3 **53%**. Belum merupakan regresi menyeluruh pada kandidat final: UI Codex belum menggunakan semua API fixture baru, dan route/schema operasional, izin dan sumber yang tersisa, serta UAT final tidak dianggap selesai. Staging tidak diubah; production NO-GO.

## Completion Sprint · typecheck monorepo pada kandidat lokal

Typecheck gabungan exact backend `c9e889c` + overlay frontend/test Codex `f5f0b6e` menemukan modul fixture yang mengimpor `zod` tanpa dependency langsung di `@ayn/api`. Menambahkan **versi 4.6.7 yang sudah dipakai dan terkunci di workspace**, hanya satu deklarasi dan importer lock; pnpm 11.25.0 `--lockfile-only --offline` lulus. `tsc -p tsconfig.json` kemudian exit 0 pada sumber kandidat dan subset tes yang dimaterialkan. Regresi jadwal Google/Push **4/4** lulus pada worktree gabungan, termasuk pin kalender wajib, tanpa Cron, Secret atau provider nyata. Ini belum regresi browser lengkap atau izin promosi staging. Matriks tetap **51,5/85 (61%)**.

## Completion Sprint · workflow laporan dan operator GIS

A06/A09: [router fixture](../apps/api/src/analytics/annual-executive-artifact-routes.ts) menyelesaikan draft → permintaan review eksplisit → keputusan owner berbeda → final. Draft tidak berubah setelah data tambahan, draft belum lengkap tidak bisa final; 2 tes PGlite HTTP. G05: [router operator fixture](../apps/api/src/gis/geographic-replay-operator-fixture-routes.ts) menyimpan replay terotorisasi satu kali dan GET terpisah membaca artefak yang sama; masukan 2 KiB, idempotensi, cutoff drift 409, blokir akses/mode salah; 2 tes PGlite HTTP. C01: [bridge mandiri](../tests/support/v3-campaign-lineage-fixture.ts) siap dipakai tanpa jaringan; 4 tes PGlite dan typecheck terfokus. [Kontrak](CODEX_FRONTEND_API_HANDOFF.md) diperbarui. Tidak mengubah kode Codex, runtime staging/production atau jadwal; [matriks](V1_V3_ACCEPTANCE_MATRIX.md) **51,5/85 (61%)** karena kriteria operasional tetap terbuka.

## Completion Sprint · kesinambungan mandat PostgreSQL dan Push one-shot

V3-07: endpoint baca-saja dalam router delegasi PostgreSQL existing memeriksa status penerus dari mandat efektif dengan sesi aktif, scope induk yang sama dan hubungan undangan persis; `accepted_inactive` bukan akses berlanjut. D1 tidak mendukung dan tetap 404. Dua tes PGlite terfokus (alur serah terima/audit dan HTTP restricted role) lulus. Belum ada penyambungan UI atau validasi cloud. V1-21: satu latihan Push tanpa Cron dengan migrasi asli dan provider tiruan lulus, meliputi quiet hours, opt-in, revocation, retry sementara dan deduplikasi; tidak membuktikan notifikasi HP. Fixture tes schedule Google disesuaikan untuk pin; uji Worker schedule penuh belum dijalankan pada harness terisolasi yang sama. [Matriks](V1_V3_ACCEPTANCE_MATRIX.md) **51,5/85 (61%)**. Tidak ada deployment atau perubahan Cron/Secret.

## Completion Sprint · API lintas sumber dan audit unduh

C01: [tautan per entri](../apps/api/src/campaign/fixture-entry-link-routes.ts) memeriksa ulang izin Agenda kantor/Tugas, tanpa salin isi privat (3 tes). G04/G07: [pasangan versi, replay tetap dan layer agregat tersaring](../apps/api/src/gis/versioned-gis-fixture-routes.ts) via tiga GET berizin, koreksi tidak mengganti hasil lama (2 tes). V2-10: [GET metadata konsep](../apps/api/src/secretariat/fixture-document-concept-routes.ts) mengharuskan grant dokumen/mandat/sesi dan label berversi (3 tes). A08/A09: [POST download final](../apps/api/src/analytics/annual-executive-download-routes.ts) mengaudit persiapan PDF/XLSX sebelum merespons, bukan bukti penerimaan; audit gagal tidak mengeluarkan file (1 tes). Semua router ini fixture lokal, tidak dipasang ke Worker. [Kontrak](CODEX_FRONTEND_API_HANDOFF.md#delta-fixture--lineage-gis-konsep-dan-unduh) dan [matriks](V1_V3_ACCEPTANCE_MATRIX.md) diperbarui; **51,5/85 (61%)** tetap karena gerbang operasional/fisik belum ditutup. Tidak ada deployment.

## Completion Sprint · pemeriksaan LPJ/RAB dan buku event PORA

[A07](../apps/api/src/analytics/annual-pora-finance-fixture.ts): cohort event selesai berdasar mulai-tahun WIB dan cutoff LPJ sintetis. Owner meninjau kecocokan versi/waktu snapshot final terhadap RAB disetujui dan buku organisasi per event; PA hanya status LPJ tanpa angka keuangan. Tiga tes PGlite memakai migrasi asli dan RLS. Agregat kas tahunan sengaja tidak dihitung: snapshot satu event bukan buku berdasarkan tanggal posting, dan linkage transfer belum ada. Tidak ada perubahan sumber, penyimpanan ulang, API, audit lampiran, atau deployment. [Matriks](V1_V3_ACCEPTANCE_MATRIX.md) tetap **51,5/85 (61%)**; A07 parsial. Belum ada kandidat lengkap untuk regresi menyeluruh atau staging final. OAuth live, Secret, consent, UAT perangkat dan tindakan pemilik tetap ditunda. Production **NO-GO**.

## Completion Sprint · XLSX, konsep dokumen, dan konteks lokasi Campaign

A08: XLSX dua sheet dari final Agenda yang sama dengan PDF. Otorisasi diperiksa ulang; tidak ada formula/link eksternal atau data mentah; file dibuka independen dengan OpenPyXL dan jumlah/sumber cocok, serta byte tetap saat data sumber berubah. Dua tes ekspor lulus; fflate dipin lewat pnpm. Belum ada audit download/route runtime, laporan lintas sumber atau UAT HP. V2-10: pencarian hierarki konsep atas metadata fixture (4 tes), bukan pencarian substring atau model; katalog, adapter izin server dan UI belum ada. C01: GET context lokasi PORA pada event persis (2 regresi helper + 2 tes HTTP), bukan link per entri atau klaim kunjungan. [Delta Codex](CODEX_FINAL_INTEGRATION_PIN.md#delta-revisi-codex-belum-diuji-browser) `f5f0b6e` direview; belum diuji browser bersama. [Matriks](V1_V3_ACCEPTANCE_MATRIX.md) **51,5/85 (61%)**, V2 **64%**. Belum ada deployment.

## Completion Sprint · workflow Campaign, briefing lintas modul dan PDF tahunan

[Kontrak bridge Codex](CODEX_FRONTEND_API_HANDOFF.md): Campaign punya POST plan create/cancel berizin, retry idempoten, audit, dan register proyeksi; lifecycle dan HTTP 5 tes, bridge gabungan 5 tes. V2-12 punya bridge GET baru yang menghitung Agenda kantor, Tugas dalam mandat dan persetujuan actionable tanpa batas halaman pada PostgreSQL terisolasi; 4 tes. A02/A04: evaluasi KPI fixture dengan bukti, definisi dan exact-scope (bukan grant DB); 5 tes. A08: PDF Agenda dari final immutable saja, redaksi, dapat dibuka (1 tes); XLSX dan ekspor runtime belum ada. Google menahan job lama di luar kalender pin sebelum membuka token dan tidak membatalkan event luar/manually edited (3 tes). [Matriks](V1_V3_ACCEPTANCE_MATRIX.md) **51/85 (60%)**; V3.3 **50%**. Tetap perlu koneksi sumber C01, mounting runtime aman, sumber tahunan PORA/keuangan, serta final integration/regresi. Tidak ada perubahan cloud atau deployment.

## Completion Sprint · artefak tahunan tetap dan layer terpisah

[A06](../apps/api/src/analytics/annual-executive-artifacts.ts): membekukan draft dari publikasi Agenda, review oleh owner berbeda, final hanya jika cakupan 365/366 hari lengkap, dan bytes tidak berubah ketika sumber berevolusi; 2 tes PGlite. Belum ada route lifecycle/ekspor, sumber non-Agenda atau sign-off. [G08](../apps/api/src/gis/fixture-area-aggregate-release.ts): penyimpanan DPT/TPS/populasi sintetis terpisah dari ledger/aktivitas, provenance dan mandat/versi diperiksa, sel kecil disuppress sebelum disimpan, tidak ada kandidat/vote/individu atau indikator dukungan; 2 tes PGlite. Ini bukan kebijakan disclosure resmi. Pemeriksa Google kini menolak kandidat tanpa bukti pin privat (hanya boolean, bukan ID); 2 tes Node terfokus. [Matriks](V1_V3_ACCEPTANCE_MATRIX.md) **50/85 (59%)**, V3.1 **44%**. A06 tetap parsial; tidak ada staging/Cron/production.

## Completion Sprint · batch bridge API, replay GIS, pin Google

[Bridge](CODEX_FRONTEND_API_HANDOFF.md#delta-completion-sprint--api-fixture-lokal) kini memberi Codex POST realisasi idempoten, proyeksi register, GET rekonsiliasi C04 dan GET Annual Agenda dengan cakupan bulan/kuartal/tahun dan provenance publikasi harian. Empat tes gabungan PGlite lulus; 14 Campaign, 3 Annual, 3 GIS, dan 4 Google terfokus lulus. C01 masih menunggu tautan sumber berizin; C02 belum mencakup lifecycle rencana; C04 belum operasional; Annual belum mencakup finalisasi, sumber lintas modul dan ekspor. GIS menyimpan replay turunan berbeda per versi/cutoff dan menolak konflik tanpa menimpa fakta. Pin Google menolak kalender lain sebelum request provider, *bukan* pengurangan cakupan token dari Google. [Pembersihan UAT](GOOGLE_UAT_CLEANUP.md) siap. [Matriks](V1_V3_ACCEPTANCE_MATRIX.md) **49,5/85 (58%)**; bukti baru tidak otomatis menutup kriteria yang masih parsial. Tidak ada Worker, situs, cloud atau branch Codex yang diubah.

## Completion Sprint · GIS registry dan pin Codex

G01/G02: [registry Dapil sintetis](../apps/api/src/gis/fixture-boundary-registry.ts) menyimpan versi dan transisi proposal → review terpisah → publish/arsip owner secara append-only. Scope workspace/mandat/sesi, seleksi multi-batas dan akses versi lama serta penolakan lintas workspace lulus 2 tes PGlite. Fakta lokasi tidak diubah; tidak ada data atau promosi resmi, mandat per Dapil, route Worker maupun UI. [Matriks](V1_V3_ACCEPTANCE_MATRIX.md): **49,5/85 (58%)**, V3.1 **39%**. [Pin integrasi Codex](CODEX_FINAL_INTEGRATION_PIN.md) mencatat 26 blob frontend/tes dari `2b8cea0`; jangan ulang patch backend identik. Belum ada regresi kandidat akhir atau promosi staging.

## Completion Sprint · Google offline sampai UAT final

Pemilik menunda akun sintetis baru, Secret, consent dan live. Jangan ubah proyek, klien, kalender AYN OFFICE UAT, Cron, billing atau staging untuk pengecualian ini. Pekerjaan kode lokal tidak terblokir. [Runbook izin dan pembersihan](GOOGLE_UAT_CLEANUP.md) membatasi uji ke ID kalender/fixture yang dicatat, pencabutan grant dan rollback; akun pribadi hanya setelah persetujuan terpisah. V1-06 tetap terblokir/live ditunda; bukan syarat menahan batch backend lain.

## C04 · rekonsiliasi rencana vs realisasi fixture

[Helper baca-saja](../apps/api/src/campaign/fixture-reconciliation.ts) menghitung cohort **mulai rencana WIB** per mandat/kampanye, tanpa batas halaman register. Sumber yang cocok dapat ditelusuri tanpa identitas, alamat, bukti mentah atau URL; konflik versi menahan tanggal realisasi dan diberi status parsial, bukan dihitung selesai. Empat tes PGlite terfokus lulus, termasuk 24 baris rencana, batas hari WIB, isolasi kampanye/workspace/event/sesi dan tidak ada mutasi sumber. C04 menjadi parsial: belum ada API/runtime/UI atau verifikasi histori/sumber operasional. [Matriks](V1_V3_ACCEPTANCE_MATRIX.md): 48,5/85 (57%); V3.2 50%. Kontrak GET Codex, staging dan konfigurasi cloud tidak diubah.

## Google Calendar staging · akun terpisah sebelum consent

Pemilik melaporkan proyek `ayn-office-staging`, Calendar API aktif, klien Web, redirect dan test user tersedia. Akun itu juga memiliki kalender pribadi/kuliah. [Kode scope](../apps/api/src/google/client.ts) melakukan penemuan kalender, dan izin `calendar.events.owned` tidak terbatas pada kalender terpilih. [Callback](../apps/api/src/google/routes.ts) mewajibkan email grant sama dengan sesi AYN Office. Gunakan akun khusus sintetis dan allowlist staging minimum berizin; jangan consent atau memasang binding pada versi aktif. Pemeriksaan baca-saja: versi aktif staging tetap sama, tanpa binding Google, Cron kosong, preview mati. V1-05 parsial, V1-06 terblokir; lihat [runbook pemilik](OWNER_ACTION_RUNBOOK_V1_V3_3.md#a2-siapkan-akun-dan-klien-oauth-google--v1-05-parsial-v1-06-terblokir). Tidak ada perubahan Cloudflare atau consent.

## Persiapan pemilik dan pemeriksaan staging · 20 Desember WIB

[Runbook lengkap pemilik/operator](docs/OWNER_ACTION_RUNBOOK_V1_V3_3.md) memisahkan tindakan sekarang (UAT delta, persiapan akun/kalender, perangkat, scope, host dan keputusan) dari tindakan menunggu backend/otorisasi. Pemeriksaan baca-saja: `3e206fe` tetap 100%, Access satu owner + TOTP, preview mati, Cron kosong, Google/Push live tidak terpasang, Hyperdrive terpisah; proyek Supabase Free sehat dan bucket `ayn-office-private` nonpublik. Tidak ada konfigurasi cloud yang perlu atau aman diubah dalam mandat saat ini.

A05: [pembanding sintetis](../packages/contracts/src/fixture-performance-comparison.ts) menahan delta bila dasar definisi, satuan, cakupan, periode WIB atau versi batas tidak sebanding; nol terverifikasi tetap angka, data kurang tidak dipaksa nol. Lima tes terfokus, lint dan typecheck lulus. A05 parsial (tanpa proyeksi berizin/runtime dan tanpa bukti data resmi). [Matriks](V1_V3_ACCEPTANCE_MATRIX.md) **48/85 poin (56%)** dan V3.3 **41%**. Tim dapat lanjut tanpa menunggu pemilik. Tidak ada perubahan frontend, Rekhastha, Cron, paket, atau production. Production **NO-GO**.

## Kandidat staging privat d040fde · QA lulus (belum dipromosikan)

[Branch integrasi terpisah](https://github.com/tilusolusindo-code/ayn-office/blob/4927624d790a7db92434a5a48814884d73c94578/docs/STAGING_CANDIDATE_D040FDE.md) menyimpan `4927624d790a7db92434a5a48814884d73c94578` dengan backend `0be09f2` dan blob frontend/tes Codex yang dipin persis ke `d040fde`, tanpa cherry-pick Analytics ulang. C03 offline `172dd2c` ada pada backend sesudahnya dan tidak terhubung ke runtime kandidat. Empat tes Chromium Analytics/GIS desktop dan mobile, typecheck, lint, build staging, serta budget 106.409 B JS / 6.269 B CSS lulus. Manifest output memberi 11 binding dan tanpa Cron/preview; tidak ada upload/promosi atau smoke edge kandidat ini. Staging tetap `3e206fe`. Sebelum promosi, pastikan pilihan pin terhadap HEAD Codex yang bergerak dan cek Access/binding/tag/rollback. Production **NO-GO**.

## C03 · hitungan aktivitas pada area rencana sintetis

[Helper coverage fixture](../packages/contracts/src/geographic-fixture-coverage.ts) memverifikasi dua paket batas dan mengikat penyebut ke workspace, versi/checksum serta rentang WIB yang sama. Area rencana nol dipertahankan; aktivitas di luar rencana dan alasan lokasi tak terpetakan dicatat terpisah. Penyebut yang tidak diketahui, kosong, duplikat atau tidak cocok tidak mendapat rasio. Ini hitungan **aktivitas tercatat**, bukan kunjungan terverifikasi, dukungan politik atau hasil elektoral. Tidak ada API publik, mount Worker, perubahan frontend, jadwal atau staging. Tiga tes terfokus, lint dan typecheck lulus.

C03 parsial. [Matriks](V1_V3_ACCEPTANCE_MATRIX.md): **47,5/85 poin (56%)**, V3.2 **38%** dan V3.3 **36%**. Gerbang manual, data resmi dan production tetap **NO-GO**.

## Batch backend · bridge V3.2/V3.3, realisasi C02 dan manifest A09

[Bridge Codex](CODEX_FRONTEND_API_HANDOFF.md#bridge-lokal-untuk-codex) menjalankan empat GET lewat router nyata pada satu PGlite sementara; status snapshot berasal dari sumber fixture yang diproses pipeline. Tidak ada port, role cloud atau kredensial nyata. Dua tes integrasi menguji izin, register, snapshot terbit dan status tertunda.

- C02: [penyelesaian fixture](../apps/api/src/campaign/fixture-completion.ts) menerapkan transaksi dan audit append-only dengan mandat aktif, versi asal, bukti nonpersonal dan retry idempotent. Empat tes PGlite lulus; belum ada API tulis/proyeksi status baru di register. Tidak mengklaim konkurensi lintas koneksi cloud.
- A09: [manifest sumber](../apps/api/src/analytics/fixture-report-manifest.ts) membaca hanya publikasi yang cocok, mengikat identitas artefak, periode, revisi sumber, versi metrik dan watermark; tetap stabil setelah feed berubah. Tiga tes PGlite lulus. Batasannya: satu hari Agenda fixture, tidak membuktikan kelengkapan identitas dari snapshot saja; belum ada manifest tahunan, lampiran, pengesahan, atau audit ekspor.
- [Matriks 85](V1_V3_ACCEPTANCE_MATRIX.md): 47/85 (**55%**). V3.2 25%, V3.3 36%; baseline dan V3.1 tetap. [Gerbang manual](V1_V3_MANUAL_GATES.md) V1 tidak dianggap tertutup oleh fixture.

[Rencana integrasi staging berikutnya](STAGING_NEXT_INTEGRATION.md) memisahkan delta Codex yang dipin dari backend; tahap ini belum promosi. Belum ada deployment API V3.2/V3.3 atau perubahan frontend. Staging tetap `3e206fe`, snapshot lama dipertahankan, jadwal cloud tidak aktif, dan production **NO-GO**.

## V3.2 · register dan mandat fixture untuk Codex

[Kontrak dan contoh](V3_2_CAMPAIGN_REGISTER_CONTRACT.md) serta adapter lokal `campaignRegisterFixtureRoutes` menyediakan GET register dan mandat efektif. Query satu cakupan berdasarkan workspace, campaign, sesi dan mandat. Pimpinan/PA workspace atau ketua event yang cocok saja; tidak menambah role/grant cloud. Status dan periode WIB/pagination cursor diuji dengan PGlite. Tautan sumber sengaja kosong sampai pemeriksaan akses dari domain asal tersedia. Lima tes kontrak dan empat tes HTTP PGlite lulus, termasuk scope, paging, dan mode production yang ditolak. Router snapshot juga kini menolak profil non-development sebelum membaca data (tiga regresi HTTP lulus). Lint/typecheck lulus. Tidak ada route tulis, perubahan frontend, pemasangan Worker, migrasi, penjadwalan atau penggunaan data nyata.

C01 parsial; C02–C04 tetap terbuka. [Matriks 85](V1_V3_ACCEPTANCE_MATRIX.md) kini **46/85 poin (54%)**, V3.2 **13%**. Tidak menutup gerbang V1 yang memerlukan OAuth/Push/perangkat/scanner/restore atau UAT role cloud. [Blocker manual](V1_V3_MANUAL_GATES.md) tetap; production **NO-GO**.

## V3.3 · kontrak snapshot/status dan review integrasi GIS

[Kontrak API snapshot/status](API_CONTRACTS.md#v33--snapshot-eksekutif-sintetis-kandidat-backend) kini punya implementasi GET baca-saja dalam router fixture lokal. Status membedakan belum waktunya, menunggu snapshot, menunggu publikasi, atau terbit; endpoint payload hanya membaca publikasi pada workspace/tanggal/versi yang sama. Angka nol valid hanya dari snapshot terbit. Kronologi WIB, scope owner/PA, sesi dan RBAC memakai mekanisme existing. Tiga tes HTTP PGlite, lint dan typecheck lulus. Runner, preview koreksi dan histori tetap; tidak ada pemasangan rute di Worker cloud, perubahan schema cloud atau jadwal. A11 masih parsial; [daftar gerbang manual](V1_V3_MANUAL_GATES.md) tetap.

[Review GIS 3ee7ff2](CODEX_GIS_REVIEW_3EE7FF2.md) dipin terhadap backend `42cf962`: enam blob Analytics identik, tidak perlu cherry-pick; replay GIS browser masih simulasi fixture dan belum menggunakan ledger/checksum. Tidak ada perubahan branch Codex, frontend atau staging `3e206fe`. Production **NO-GO**.

## G06 / A01 · ledger histori lokasi sintetis

[Ledger lokal](../apps/api/src/gis/fixture-location-ledger.ts), [fixture SQL](../tests/fixtures/gis-location-ledger.sql) dan [tes](../tests/unit/fixture-gis-location-ledger.test.ts) menyimpan fakta kegiatan dan versi koreksi terpisah dari batas. Sumber, koordinat/kode administratif atau alasan tidak tersedia, presisi, tanggal kejadian, waktu pencatatan, dan alasan koreksi tersimpan. Retry identik tidak menambah baris; konflik versi, pendahulu hilang, dan perubahan tanggal kejadian ditolak. Role fixture hanya SELECT/INSERT. Revisi yang tercatat kemudian tidak muncul pada cutoff sebelumnya. Pada runtime kelak, sumber waktu pencatatan harus dikendalikan ingestor; fixture belum membuktikan replay histori produksi atau menangani backfill nyata.

Tes: 3 skenario PGlite lintas tahun WIB, scope/revisi dan dua paket batas ber-checksum; lint dan typecheck lulus. G06 tetap parsial (fixture), A01 naik parsial. [Matriks](V1_V3_ACCEPTANCE_MATRIX.md): 45,5/85 poin (54%), V3.3 32%, kelompok lain tetap. Selanjutnya gunakan referensi lokasi ini sebagai fondasi register sintetis C01, bukan data operasional kampanye atau batas resmi. Tidak ada migrasi cloud, deployment, jadwal, perubahan kontrak publik, frontend, Rekhastha atau branch Codex. Production **NO-GO**.

## UAT PWA Android · Analytics Agenda · 20 Desember 2026, 11.05 WIB

20 Desember 2026, 11.05 WIB: pemilik menguji PWA Android sambil login dengan mandat Pimpinan pada UAT kandidat staging `3e206fe` (label build di HP tidak dilaporkan terpisah). Laporan Eksekutif tampil; harian 20 Desember = 2, bulanan Desember = 2, kuartal IV = 2, tahunan 2026 = 2. Dark mode dan filter periode berfungsi. Ini bukti positif fisik atas skenario/pengguna tersebut; bukan uji iPhone, mandat PA/lintas workspace, pesan gagal, jumlah bucket, fokus keyboard, atau hasil snapshot terjadwal.

[Bukti fisik](V1_V3_PHYSICAL_UAT_2026-12-20.md) · [matriks 85](V1_V3_ACCEPTANCE_MATRIX.md) · [gerbang manual](V1_V3_MANUAL_GATES.md). Jangan ulangi skenario yang lulus tanpa dampak regresi. A03 masih parsial karena bukti terbatas pada Agenda kantor satu cakupan; skor tidak berubah dari UAT ini saja. Tidak ada perubahan staging, frontend atau production.

## Staging privat · integrasi Codex 515cdd0

[Staging](https://ayn-office-postgres-staging.adityaluthfifatih.workers.dev/?build=3e206fe) memakai `3e206fe8c9ac2d5d99128c86dfa4f164cdb563f9` pada branch `integration/v3-private-515cdd0`, Worker `37eb32ba-88ad-4673-8d69-a65da42c99e3`, deployment `8ed3945e-0fd8-4368-a44d-2b918b419063`, trafik 100%. Rollback kode ke Worker `1d0a76a0-db0e-4899-94da-4c4f68cbab2b` (build `4bba853`); konfigurasi dan basis data tidak berubah. [Catatan kandidat](https://github.com/tilusolusindo-code/ayn-office/blob/3e206fe8c9ac2d5d99128c86dfa4f164cdb563f9/docs/STAGING_INTEGRATION_515CDD0.md): sembilan blob frontend/tes Codex dipakai persis, tanpa perubahan pada branch Codex atau pengulangan cherry-pick API.

Bukti kandidat: empat tes HTTP PostgreSQL/RBAC dan enam skenario browser desktop/seluler, lint, typecheck dan budget JS/CSS lulus. Verifikasi cloud: delapan rute anonim termasuk Analytics diarahkan ke Access yang sama; kebijakan satu akun/TOTP, 11 binding, preview off dan **Cron kosong** tetap. Verifikasi itu bukan sesi autentik pemilik. UAT fokus: **Laporan Eksekutif → Analitik agenda kantor → Bulanan, Kuartalan, Tahunan**, dan uji fokus keyboard tanpa pindah rute. Tidak perlu mengulang Storage/PWA tanpa regresi. Data sintetis saja; Google/Push live dan jadwal snapshot/publikasi tetap nonaktif. Production **NO-GO**.

## V3.1 · provenance dua versi batas sintetis

[Validator G03](../packages/contracts/src/geographic-boundary-provenance.ts) mewajibkan metadata rilis fixture, versi/periode/CRS/atribusi, geometri persegi terbatas dan checksum konten. Wrapper memvalidasi **kedua versi** sebelum replay dan membawa provenance keduanya bersama keluaran. Checksum bukan tanda tangan penerbit; status keluaran tidak pernah resmi. Tidak mengubah koordinat/histori sumber, tidak ada proteksi akses baru, endpoint, impor nyata atau migrasi. Bukti 5 tes terfokus, lint dan typecheck. G03 parsial, G09 tetap terblokir. [Matriks](V1_V3_ACCEPTANCE_MATRIX.md) menjadi **45/85 poin (53%)**; V3.1 **28%**, kelompok lain tetap. Staging runtime tidak memakai helper offline ini.

## Matriks 85 kriteria dan persiapan integrasi

[Matriks 85 kriteria](V1_V3_ACCEPTANCE_MATRIX.md) mempertahankan baseline 61 serta 24 ekstensi. Status bukti: V1 **75%**, V2 **61%**, V3 baseline **50%**, V3.1 **22%**, V3.2 **0%**, V3.3 **27%**; total **44,5/85 poin (52%)**, bukan readiness production. Bukti sintetis, UAT perangkat, staging aktif, dan kandidat GitHub dibedakan.

HEAD Codex `515cdd0`; titik temu `6e76122`. Isi enam file API/kontrak/tes backend dari cherry-pick `8312d7e` identik dengan cabang Dot; asal `97231ff` sudah ada. Jangan cherry-pick lagi. Rencana kandidat: gunakan basis Dot untuk backend dan ambil sembilan blob frontend/tes Codex secara persis ke branch integrasi terpisah. Rekonsiliasi dokumentasi tanpa mengganti HANDOFF backend.

Gerbang V1 yang belum selesai: UAT identitas/perangkat, OAuth, Push, host scanner privat dan prosedur restore/cutover. V2: OCR/AI/retensi dan workflow tetap memerlukan kebijakan/sumber yang disetujui. V3: luluskan kandidat integrasi terlebih dahulu; fixture GIS/analytics bukan data resmi atau pekerjaan terjadwal. [Blocker manual terpadu](V1_V3_MANUAL_GATES.md). Tidak mengubah runtime atau branch Codex pada checkpoint matriks. Production **NO-GO**.

## V3.3 · tinjauan selisih revisi sumber (baca-saja)

[Preview revisi](../apps/api/src/analytics/synthetic-agenda-pipeline.ts) membandingkan snapshot yang telah diterbitkan dengan manifest terbaru yang lengkap pada waktu peninjauan. Status dibedakan: belum ada laporan, sumber belum siap, tidak berubah, angka berubah, atau sumber berubah walau angka sama. Preview tidak menerbitkan/menerapkan koreksi, tidak membuat catatan publikasi, dan tidak menimpa hasil lama. Kebijakan koreksi resmi/pengesahan tetap terbuka; fixture statistik tidak dipakai untuk klaim dampak.

Bukti: enam tes pipeline PGlite lulus (termasuk dua uji preview), lint dan typecheck lulus. Tidak ada perubahan kontrak API Codex, frontend, cloud, jadwal atau staging; A10/A11 tetap parsial dan **production NO-GO**.

## V3.3 · sumber sintetis → snapshot → Executive Report

[Pipeline](../apps/api/src/analytics/synthetic-agenda-pipeline.ts) menghubungkan ledger Agenda fixture ke snapshot 03.00 WIB dan payload Executive Report 06.00 WIB. Manifest mencatat revisi, daftar ID yang diharapkan, cakupan waktu dan waktu pengumuman. Verifikasi satu query mencocokkan himpunan ID, bukan sekadar jumlah. ID ekstra, duplikat, dan fakta di luar hari WIB ditolak; baris yang belum masuk atau watermark belum menutup periode menghasilkan status menunggu, bukan nol. Nol yang lengkap tetap sah. Runner hanya bisa membaca sumber fixture; tidak bisa mengarang kelengkapan dengan menulis ke ledger.

Executive Report membaca snapshot yang direferensikan publikasi, bukan sumber terbaru. Data yang tiba setelah 06.00 menyebabkan laporan tertunda dan dapat diproses setelah lengkap. Revisi yang tiba setelah publikasi memicu konflik pada kunci asal, tanpa menimpa sumber, snapshot atau laporan sebelumnya. Payload berisi rentang, versi metrik, versi sumber, jumlah dan waktu publikasi; tanpa data agenda individu.

Empat tes integrasi PGlite pipeline dan lima regresi rehearsal lama lulus; lint dan typecheck lulus. A10/A11 masih **parsial** (fixture PostgreSQL lokal). Tidak ada perubahan Worker/Cron, API publik/Codex, migrasi cloud, frontend, atau staging. [Gerbang manual](V1_V3_MANUAL_GATES.md) tetap berlaku. Production **NO-GO**.

## V3.3 · rehearsal snapshot analitik 03.00/06.00 WIB

[Runner rehearsal](../apps/api/src/analytics/wib-snapshot-rehearsal.ts) dan [fixture SQL](../tests/fixtures/wib-analytics-rehearsal.sql) menguji rantai dependensi dengan PostgreSQL lokal terisolasi. Hari bisnis adalah tanggal eksekusi WIB; cakupan snapshot adalah hari WIB sebelumnya yang sudah tutup. Feed harus cocok workspace, periode, dan metrik serta menyatakan cakupan sampai batas tutup (zero yang terbukti sah). Snapshot dan catatan publikasi memiliki kunci workspace/hari/versi metrik. Retry identik tidak menulis ulang; perubahan sumber setelah snapshot adalah konflik, bukan koreksi otomatis. Publikasi menunggu snapshot dengan kunci yang sama; tanggal laporan sebelumnya hanya konteks lama, bukan pengganti angka hari berjalan.

Bukti: 5 tes PGlite lulus untuk batas jam/UTC/tahun/kabisat, watermark, data terlambat, konkurensi retry, scope, dan publikasi yang menolak hasil belum siap. Role fixture hanya INSERT/SELECT; percobaan UPDATE ditolak. Lint dan typecheck lulus. A10/A11 **parsial**; kode tidak terhubung ke Worker, endpoint, sumber live atau Cron; fixture SQL bukan migrasi. [Daftar blocker manual](V1_V3_MANUAL_GATES.md) memuat persetujuan indikator/runner dan pekerjaan yang bisa lanjut tanpa tindakan pemilik.

Frontend, `feat/codex-frontend`, kontrak API publik, database cloud, dan staging `4bba853` tetap. Berikutnya: kontrak provenance/watermark dari sumber sintetis yang benar-benar terhubung, uji akses dan kegagalan worker terpisah, serta mekanisme koreksi nonmutasi sebelum membahas jadwal cloud. Production **NO-GO**.

## V3.3 · API Analytics Agenda dan serah terima Codex

[Kontrak frontend/backend](CODEX_FRONTEND_API_HANDOFF.md) memisahkan branch backend `feat/v2-v3-staging` dan frontend `feat/codex-frontend`; branch frontend tidak diubah. Codex dapat menggunakan skema, mock dan skenario uji tanpa menunggu promosi backend. Tidak ada perubahan `apps/office`, migrasi, provider, desain, atau deployment pada checkpoint ini.

API PostgreSQL development menghitung seluruh baris Agenda kantor aktif yang dimulai pada satu tahun WIB dan mengelompokkan bulan, kuartal atau tahun. Memakai sesi dan mandat pimpinan/PA existing, query bertanda workspace dan menggunakan rentang dari indeks Agenda. Tidak mengembalikan data event individual. Respons nol untuk hasil kosong terotorisasi, tidak untuk kegagalan akses. Rute tidak terpasang pada profil production. Ini data saat permintaan, bukan snapshot atau bukti histori lengkap (A03 tetap parsial).

Bukti: 4 uji HTTP menggunakan PGlite dengan peran staging terbatas, mencakup >30 baris, batas WIB, rekonsiliasi kuartal/tahun, penyaringan agenda privat/batal, workspace/role/sesi yang ditolak dan query invalid. Typecheck dan lint terfokus lulus. Staging tetap `4bba853`; promosi API bersama menunggu integrasi terarah dengan Codex. [Daftar blocker manual](V1_V3_MANUAL_GATES.md) tetap berlaku. Production **NO-GO**.

## Staging privat · Agenda bulanan WIB

[Staging](https://ayn-office-postgres-staging.adityaluthfifatih.workers.dev/?build=4bba853) aktif 100% dari `4bba8537af2a08317bfa7a8bb353dd62f71fa8c4`, Worker `1d0a76a0-db0e-4899-94da-4c4f68cbab2b`, deployment `2df83eac-8e77-42ff-8ecc-105420c3689c`. Rollback aplikasi ke `4c057ba5-2ce3-4f84-ae46-b1215e8dc7c2` (sumber `05d5fbb`); tidak mengembalikan basis data.

Worker API identik SHA-256 `731b4e1656a7e0f8f5400ef8cf70f0d82481722b1c273d32da8c010e2442fc5c`. Uji artefak: startup JS 104.611 B/CSS 6.246 B gzip. Tujuh rute anonim (root, JS startup/workspace/laporan, manifest, SW, dan health) 302 ke Access yang sama; policy satu email/TOTP, preview nonaktif, Cron kosong dan 11 binding tetap. Bukti edge anonim tidak membuktikan sesi pemilik. UAT opsional terfokus: buka **Laporan Eksekutif → Agenda resmi → Periode agenda → Bulanan**, lihat pemisahan cakupan bila hasil dipaginasi; jangan ulang Storage/PWA. Label SHA di **Profil dan pengaturan → Keamanan dan bantuan**. Production tetap **NO-GO**.

## V3.3 · Agenda bulanan dari Laporan Eksekutif

Mode Harian tetap default. Pilih Bulanan untuk tanggal yang dipilih; pakai API Agenda yang sama, selama maksimal satu bulan dan mandat pimpinan/PA yang sama. Hanya agenda aktif berlingkup kantor yang **dimulai** pada bulan WIB itu dihitung. Jika baru halaman awal, angka bukan total, dan tanpa baris yang cocok hasil parsial tertulis “Belum diketahui”. Tidak mengirim tindakan tulis, tidak memasukkan agenda pribadi dalam hitungan atau mengubah Beranda/desain V1. Bukan laporan lintas bulan atau Annual Executive Report.

Bukti sintetis: 5 unit model laporan, 2 browser mode bulanan dan 2 browser regresi detail persetujuan (desktop + seluler), lint, typecheck dan build/bujet UI lulus. Lihat [roadmap](V2_V3_PRODUCT_ROADMAP.md) dan [satu daftar gerbang manual](V1_V3_MANUAL_GATES.md). A03 tetap parsial. Tidak ada perubahan backend, provider, database, Cron, atau izin production.

## V3.3 · fondasi periode laporan WIB

[Agregat periode](../apps/office/src/annual-period.ts) memakai waktu Agenda yang sudah ada. Membagi bulan, kuartal dan tahun pada batas WIB; hitung nol hanya jika kelengkapan periode dibuktikan oleh pemanggil, laporkan hitungan parsial atau nilai belum diketahui jika tidak. Menolak fakta duplikat atau workspace lain. Ini fungsi internal, bukan otorisasi server atau Annual Executive Report. A03 parsial; histori persisten, pengesahan, snapshot, dan jadwal tetap terbuka.

Bukti: 4 tes `annual-period.test.ts`, lint terfokus, dan `pnpm typecheck` lulus. Tidak menambah dependensi, jalur runtime atau elemen desain, sehingga staging aplikasi tetap di `05d5fbb`. Next: hubungkan model ke sumber sintetis yang berizin dengan definisi cakupan; siapkan role/source manifest dan snapshot laporan sebelum workflow kampanye yang membutuhkan agregasi. [Daftar manual terpadu](V1_V3_MANUAL_GATES.md). Production **NO-GO**.

## V3.1 · replay geografis fixture

[Kontrak/replay offline](../packages/contracts/src/geographic-history.ts) menerima fakta lokasi terpisah dari batas, dua versi, dan periode WIB. Menghitung delta area dan hitungan per sumber; edge, tumpang tindih, luar batas dan lokasi kosong tetap terpisah. Input lama tidak ditulis; urutan versi bisa dibalik, repeat deterministik, ID duplikat dan workspace berbeda ditolak. Adapter hanya menerima persegi panjang sintetis EPSG:4326, tanpa importer resmi, data elektoral, database, route/API, atau perubahan UI. G04/G05 parsial di [roadmap](V2_V3_PRODUCT_ROADMAP.md), bukan bukti manajemen Dapil atau histori cloud.

Bukti: 5 tes `geographic-history.test.ts` lulus dan lint kedua file lulus. [Satu daftar tindakan manual](V1_V3_MANUAL_GATES.md) memisahkan kebutuhan UAT/izin/sumber dari pekerjaan sintetis. Tidak ada artefak runtime staging baru dari increment offline ini. Production **NO-GO**.

## Arah produk V3.1–V3.3 · 20 Desember 2026

[Product Blueprint](PRODUCT_BLUEPRINT.md#arah-produk-v31v33) dan [roadmap](V2_V3_PRODUCT_ROADMAP.md#ekstensi-v3--arah-produk-20-desember-2026) merekam perubahan arah; baseline tetap 61 dan empat nama milestone V3 lama mempunyai alias B-V3.x. Pada checkpoint audit `f3449e51`, skor baseline **V1 75%, V2 61%, V3 50%**. Ekstensi terpisah: **GIS & Electoral Intelligence 1/9 (11%)**, **Campaign Operations 0/4 (0%)**, **Organizational Performance & Annual Report 1,5/11 (14%)**. Nilai parsial tidak berarti tahapan baru sudah dieksekusi end-to-end.

Gunakan kembali katalog dan UI peta Agenda/PORA, ringkasan eksekutif berbasis mandat, LPJ per event dengan PDF, buku kas/RAB dan audit yang sudah ada. Belum ada sumber resmi Dapil berversi, heatmap kampanye, agregat multi-tahun, laporan tahunan PDF/Excel, atau job 03.00/06.00 WIB yang tervalidasi. Pisahkan fakta lokasi/administrasi, proyeksi kegiatan dan statistik elektoral; pergeseran batas tidak mengubah histori sumber. Aktivitas bukan metrik dukungan atau peluang menang.

Berikutnya: kontrak fakta/provenance dan fixture batas berversi, paralel dengan definisi indikator, snapshot laporan dan increment baseline independen. Lalu register kampanye sintetis, layer/cakupan dan konsolidasi tahunan; uji dua versi batas, dua tahun WIB, RBAC, retry dan rekonsiliasi sebelum promosi. Dataset resmi, akses dan metodologi harus tervalidasi sebelum penggunaan data nyata. Horizon 2026 fondasi, 2027 histori/evaluasi, 2028 laporan pimpinan dan konfigurasi resmi, 2029 operasi terintegrasi. V4–V6 ditunda.

Ini checkpoint dokumentasi saja: desain V1 `3ceab00` tetap, staging aplikasi tetap `05d5fbb`, tidak ada aktivasi Cron, perubahan UI/API/DB, perubahan gerbang manual atau deployment. Production **NO-GO**.

## Staging · koreksi UAT fisik `05d5fbb`

[Staging privat](https://ayn-office-postgres-staging.adityaluthfifatih.workers.dev/?build=05d5fbb) aktif 100% dari `05d5fbb5da05bd5287816ca1397e2d2a579d0658` (Worker `4c057ba5-2ce3-4f84-ae46-b1215e8dc7c2`, deployment `d01da860-780f-4dcd-a044-c477f6c746f3`, rollback aplikasi `068345d6-4d86-4915-bc30-b55a23503051` dari `4620310`). Tujuh rute edge tetap 302 ke Access. Kebijakan satu akun + TOTP, preview off, Cron kosong dan sebelas binding sesuai, API byte-identik. Label **Profil dan pengaturan → Keamanan dan bantuan → Build staging** berasal dari SHA yang disisipkan pada HTML saat packaging oleh `stampStagingBuild`, bukan query URL.

Verifikasi: 8 unit, 1 uji stempel artefak, 14 skenario Chromium desktop/mobile dan 6 skenario WebKit dengan viewport iPhone 11 melalui HTTPS sintetis. WebKit bukan perangkat iOS fisik. Dua tema menunjukkan warna penanda hanya pada tanggal beragenda. Startup 104.608 B JS dan 6.246 B CSS gzip; typecheck/lint terfokus lulus. [Bukti fisik dan agregat kalender](V1_V3_PHYSICAL_UAT_2026-12-20.md) serta [blocker manual](V1_V3_MANUAL_GATES.md). Production NO-GO.

## Koreksi perangkat dan dua alur independen

Temuan angka titik kalender direproduksi pada CSS, lalu dibatasi ke tanggal yang benar-benar aktif. Hitung staging baca-saja menemukan 19 dan 20 Desember pada filter Ruang kerja. Date field laporan/tenggat ditahan pada kontainer, fokus tetap tersedia untuk kontrol, judul internal tidak punya bingkai merah, teks/ikon/cap WIB dirapikan. Label build disisipkan hanya pada HTML staging dengan SHA sumber lengkap. Beranda dan design system V1 tetap menjadi acuan. V2 menambah perbandingan dua versi dokumen tersimpan yang diverifikasi ulang berdasarkan mandat; V3 memperjelas status serah terima dan tautan kedaluwarsa dari halaman yang diizinkan. Tidak ada model, OCR, aksi otomatis, migrasi nyata, atau deployment production.

## UAT fisik Android dan iPhone 11 · 20 Desember, 09.40 WIB

[Bukti pemilik dan identifikasi build](V1_V3_PHYSICAL_UAT_2026-12-20.md). Android: scroll dengan keyboard, penghitung Tugas saya dan waktu Notifikasi lulus; bar OS dan kalender staging tetap terbuka. iPhone: safe area/dark mode, peta komparatif, laporan, draf dan drill-down lulus; temuan visual perangkat ditangani terarah. Tidak mengulang aksi simpan atau keputusan. Production NO-GO.

## Staging privat · tindak lanjut dan koordinasi `4620310`

[Staging](https://ayn-office-postgres-staging.adityaluthfifatih.workers.dev/?build=4620310) aktif 100% pada Worker `068345d6-4d86-4915-bc30-b55a23503051`, deployment `a3ba87fc-46ed-4fb9-8c8c-4cb4590ad285`. Rollback aplikasi staging saja: `b8d42230-086a-4373-9257-da7d5b597db7` dari `7019cfb`; tidak mengembalikan skema/data. Access satu akun + TOTP, binding dan secret tetap, preview nonaktif, Cron kosong. Tujuh rute anonim diarahkan 302 ke Access; bukan bukti sesi cloud setelah login. Uji terfokus: 12 unit dan 10 browser, startup 104.523 B JS/6.246 B CSS gzip, API byte-identik. [Blocker manual terpadu](V1_V3_MANUAL_GATES.md). Desain V1 tidak diubah; Production NO-GO.

## V2/V3 · pekerjaan berizin dari ringkasan ke sumber

V2: tindak lanjut dari Tugas membuka draf terpisah untuk ditinjau, tanpa menyalin catatan, checklist atau lampiran; retry tidak pasti memakai payload+ID yang identik. Pencarian lokal dokumen hanya membaca versi tersimpan yang sudah dibuka dalam mandat dan tidak membaca lampiran. V3: Laporan eksekutif menampilkan tindakan nyata dari sumber berizin dan membuka detail setelah verifikasi daftar segar pada mandat yang sama; tidak ada aksi otomatis. IAM memprioritaskan mandat langsung yang berakhir dalam 7/30 hari. Peta membandingkan PORA/Agenda pada hari WIB, menunjukkan jumlah per halaman per wilayah serta titik bersama unik; batas tetap sintetis.

12 unit dan 10 skenario browser terfokus lulus (5 alur pada desktop dan seluler). Typecheck, lint dan anggaran startup lulus. Bundel API byte-identik `731b4e1656a7e0f8f5400ef8cf70f0d82481722b1c273d32da8c010e2442fc5c`. [Satu daftar blocker manual](V1_V3_MANUAL_GATES.md). Belum ada OCR/AI, data operasional GIS, otomatisasi konsekuensial, pemulihan production, atau izin rilis. Tidak ada perubahan V1 desain, backend, biaya, migrasi nyata, atau production.

## Staging terkini · `7019cfb`

Aplikasi privat 100% pada `b8d42230-086a-4373-9257-da7d5b597db7`, deployment `21c494bf-9c28-4fe9-87d1-0f915d18e43e`. Tujuh rute anonim meminta Access; TOTP, binding, batas biaya dan isolasi tetap. [Bukti, rollback staging, dan retest HP](V2_V3_STAGING_UAT_2026-12-20.md). [Acceptance criteria](V2_V3_PRODUCT_ROADMAP.md) menandai milestone parsial dan yang belum tersedia. Production NO-GO.

## V3 · penelusuran sumber dokumen

Detail dokumen kini dapat memeriksa metadata versi template asli dengan tindakan eksplisit. API riwayat yang sudah ada memeriksa mandat, workspace dan kerahasiaan. Hanya judul, versi dan tanggal yang terbukti persis dimuat; saat ditolak atau tidak ditemukan, UI tidak menampilkan versi pengganti atau isi template. 3 tes unit dan 2 browser sintetis lulus; tidak mengulang Storage. Ini melengkapi sebagian jejak Digital Secretariat, bukan pengganti antivirus, OCR, ataupun bukti pengamanan unggahan production.

## V1–V3 · koreksi Android dan increment operasional

V1: angka aktif/terlambat Tugas mengikuti filter dan halaman yang terlihat; notifikasi menempatkan waktu WIB konsisten; penanda kalender hanya untuk agenda aktif, sesuai filter dan irisan hari WIB. Tema disinkronkan saat aplikasi dibuka kembali; hasil bar OS tetap perlu Android fisik. Kontrol Peta dirapikan. Tombol Program/Event PORA sudah memakai ikon refresh yang sama; ditambahkan regresi, bukan redesign. Bukti pemilik tetap di [UAT Android](V1_ANDROID_UAT_2026-12-20.md).

V2.2–V2.4: antrean Tugas **Perlu tindakan saya** berdasarkan transisi server atau checklist pribadi; facet kategori dan status dokumen pada halaman yang sudah terotorisasi; **Laporan eksekutif** baca-saja berdasarkan mandat ruang kerja, jadwal resmi pada hari WIB, antrean Tugas/Persetujuan, dan kas organisasi untuk owner. Pembatas halaman dinyatakan; kas memakai total tercatat server tanpa lingkup event. Tautan menuju modul sumber; lintas workspace mungkin perlu memilih kembali mandat di modul. Agenda pribadi, flag konflik yang bisa berasal dari agenda pribadi, dan aksi otomatis tidak ditampilkan.

V3.2–V3.3: laporan menjadi fondasi command center baca-saja, bukan orkestrasi organisasi. [Peta](V3_SMART_GIS_INCREMENT.md) menambahkan sumber PORA/Agenda kantor, tanggal WIB, kontrol lapisan/wilayah, dan akses detail pada katalog sintetis tanpa WebGL. Data geografi operasional berlisensi, otomatisasi, dan AI belum lulus/tersedia. Keamanan server dan skema tidak berubah; Google/Push live, scanner, histori dan pemulihan production tetap terbuka.

Verifikasi sintetis: 12 unit dan 16 skenario browser desktop/mobile lulus (empat fixture/locator yang gagal pada lintasan pertama dikoreksi dan diuji ulang; skenario lolos yang tidak berubah tidak diulang). Typecheck, lint terfokus, dan anggaran startup lulus; bundel API staging byte-identik `731b4e1656a7e0f8f5400ef8cf70f0d82481722b1c273d32da8c010e2442fc5c`. Hasil fisik belum dihitung dari emulasi. Production NO-GO.

## V1 · bukti UAT fisik Android 20 Desember 2026

UAT visual utama pada staging `04604c9` sebagian besar lulus dan desain V1 tetap dikunci. [Catatan bukti dan temuan](V1_ANDROID_UAT_2026-12-20.md) mencakup agenda sintetis berhasil, tombol Kembali hilang setelah buka ulang, serta pemeriksaan bar Android, penanda kalender WIB, penghitung Tugas, waktu Notifikasi, jarak kontrol Peta dan refresh. Scroll saat keyboard aktif dan UAT visual iPhone masih terbuka. Pemilik mengizinkan staging diperbarui setelah uji terfokus lulus; catatan lama untuk menahan versi hanya histori. Production NO-GO.

## V2/V3 · blueprint rinci dan increment operasional (belum dipromosikan)

Roadmap 49d6fead32c8123a7756f2d78fb758c224958ea9 memisahkan V2 Intelligent Office, V3 Executive OS, fitur tersedia/parsial/belum, prioritas, dependensi, serta acceptance criteria; lihat [roadmap](V2_V3_PRODUCT_ROADMAP.md). Checkpoint 25151bbea4363176855edb8b942c22c02b439359 menambah ekspor `.ics` lokal hanya untuk agenda aktif ruang kerja, dan filter transaksi perlu tindakan berdasarkan izin yang dikembalikan API pada halaman aktif, tanpa mengubah saldo. Typecheck, lint terarah, 2 unit, dan 4 skenario browser desktop/mobile lulus; build lokal staging lolos anggaran UI (104.420 B JS dan 6.246 B CSS gzip) dengan API byte-identik. `pnpm qa:frontend-candidate` menggabungkan typecheck dan anggaran build lokal.

Staging privat tetap 100% pada UAT Android yang diterima `04604c9` (836197f5-ac4a-4400-8fba-2edf97515afa), tanpa Cron dan preview. Branch V1 tidak diubah. Jangan promosikan kandidat saat UAT Android berlangsung. Google/Push nyata, scanner privat, histori/cutover dan production masih tertahan sesuai [checklist V1](V1_DESIGN_LOCK_RELEASE_CHECKLIST.md). Secure File Gateway Rekhastha bukan pengganti antivirus. Tidak ada perubahan Rekhastha, layanan berbayar, migrasi nyata, atau deployment production.

## V2/V3 · increment independen pertama pada staging

V1 visual 3ceab00 tetap dijadikan patokan; branch V1 tidak diubah. Blueprint yang ada berakhir pada V1.0; [inventaris dan jalur awal](V2_V3_DELIVERY_TRACK.md) bukan klaim seluruh V2/V3 selesai. V2 3d6f9d41ad8cdb7c12b8a51097afdfd5aef58b8a menambah pencarian halaman aktif PORA/Sekretariat. V3 159aa9720453bcc5eef5e053e018486d49cb4fc9 menambah pemeriksa artefak fixture production tertutup dan [matriks operator](V2_PRODUCTION_PREPARATION.md). Koreksi impor ikon Perdagangan Demo sudah diuji. [Kandidat staging](https://ayn-office-postgres-staging.adityaluthfifatih.workers.dev/?build=04604c9) 100% dari 04604c9cbc3f1939d101f362dee38e65dece73d3; Worker 836197f5-ac4a-4400-8fba-2edf97515afa, deployment dfbf5710-f022-4f1b-a302-9f2e07c3d51e. Versi tepat sebelumnya 3bda3817-75b5-4154-b9f6-2315de5c8bc8 direkam hanya sebagai riwayat dan bukan kandidat UAT Perdagangan Demo (sebelum koreksi). Versi V1 visual dan data tetap dipertahankan, tidak ada rollback yang dilakukan. Lima rute anonim diarahkan ke Access/TOTP; enam skenario browser modul yang berubah dan tiga uji pemeriksa produksi lulus, tanpa mengulang audit backend. Gerbang manual V1 tetap [di checklist yang sama](V1_DESIGN_LOCK_RELEASE_CHECKLIST.md). Secure File Gateway Rekhastha bukan layanan scanner yang terverifikasi; tidak ada integrasi, akses data atau perubahan Rekhastha. Tidak ada resource berbayar, migrasi nyata, atau deployment production.

## Desain V1 dikunci · Production NO-GO

Pemilik menyetujui desain V1; koreksi minor aktif di [staging privat](https://ayn-office-postgres-staging.adityaluthfifatih.workers.dev/?build=3ceab00). SHA 3ceab00cf05df3cc7293fee70c068776be6147d0, Worker 65785aa0-0393-4951-8699-e865f3f36b13, deployment a787756c-c98a-4e2c-a0d0-b8236a2e8e95, rollback 13993be6-5d42-4607-a138-8b66f7ce19b6. Enam skenario browser lulus; bar sistem/keyboard perangkat fisik belum disahkan. Root, aset, manifest, dan health tetap di balik Cloudflare Access. [Satu checklist operator dan pemilik](V1_DESIGN_LOCK_RELEASE_CHECKLIST.md) menggantikan daftar tersebar: Google/Push nyata, scanner privat, histori, dan target production yang belum tersedia. Tidak ada provisioning, migrasi nyata, atau deploy production.

## UI V1 — pemolesan terakhir, UAT final

Pemilik menyetujui fondasi visual 0d9a017; Beranda dan logo tetap utuh. [Staging privat](https://ayn-office-postgres-staging.adityaluthfifatih.workers.dev/?build=35a1897) aktif 100%; sumber 35a18971ca13897db3478ddfb732e1037605e639; Worker 13993be6-5d42-4607-a138-8b66f7ce19b6; deployment ce7b0dcc-be86-458e-9ef6-93ab1cd4f782; rollback e6ec702b-6a87-4b51-8ec3-62f3f15b3bd6. [Checklist UAT perangkat](V1_FINAL_VISUAL_POLISH.md). 14 tes browser terfokus lulus; bar sistem dan keyboard fisik Android/iPhone masih harus diperiksa. Aset/manifest/health tetap ditutup Cloudflare Access. Backend byte-identik, tidak ada aktivasi penyedia atau perubahan production.

## UI V1 — UAT alur native setelah ebbd70f

Beranda dan logo dipertahankan, judul Ringkasan hari ini. Modul lain memakai alur kerja berbeda sesuai fungsi, sesuai [panduan UAT](V1_PREMIUM_NATIVE_UAT.md). [Staging privat](https://ayn-office-postgres-staging.adityaluthfifatih.workers.dev/?build=0d9a017) 100%, sumber 0d9a01718beeac8c9b2fb3c1a83b282ec0199a9c, versi Worker e6ec702b-6a87-4b51-8ec3-62f3f15b3bd6, deployment 5874f222-5f15-4d03-910c-ba0f9e586d88, rollback 66d8b77a-566d-478f-adfa-fe51db2ad609. Lima rute anonim tetap meminta Cloudflare Access, TOTP dan satu pemilik. 26 skenario browser lulus setelah retest. Peta sintetis berbasis SVG tidak memerlukan GPU; warna bar Android pada PWA yang sudah terpasang masih menunggu UAT fisik. Backend, database, keamanan, dan production tidak diubah.

## UI V1 — Workspace Desk, UAT terpadu

Beranda 94d7ecf disetujui sebagai fondasi visual dan tidak dirombak. Seluruh modul internal memakai alur Desk sesuai pekerjaannya; lihat [cakupan dan checklist UAT](V1_DESK_WORKSPACE_UAT.md). [Buka staging privat](https://ayn-office-postgres-staging.adityaluthfifatih.workers.dev/?build=ebbd70f). Deployment 100% dari ebbd70f4a38540da2bb4b6d531f785930b456cae; Worker 66d8b77a-566d-478f-adfa-fe51db2ad609; deployment 78467e64-d5c9-4eef-82e5-9784d01a8c2f; rollback afd4515a-5a12-43e8-8c9a-46e9f7a7f6c7. Root, JS versi baru, manifest, dan health tetap di balik Access dengan TOTP. 34 tes browser desktop/mobile lulus setelah retest; UAT fisik belum menyetujui build ini. Tidak ada perubahan backend, secret, data production, atau pengaktifan penyedia berbayar.

## UI V1 — kandidat penyempurnaan staging

Pemilik menyetujui arah `b1151fe` hanya untuk pengujian staging pada 20 Desember 2026 WIB. Lanjutkan dari `feat/v1-ui-finalization` dan baca [penyempurnaan UI, bukti dan batas UAT](V1_UI_POLISH.md). Bagian lain di bawah mencatat baseline backend dan histori, bukan versi frontend aktif. Production dan persetujuan visual final tetap terpisah.

## Milestone aktif

V1.0 · persiapan kandidat UAT pada `feat/v1-release-candidate`. Baseline
`6191430` sudah memuat HEAD Codex `a6804df`; tidak perlu merge ulang ke branch
integrasi, dan jangan mengubah main/Codex. Sumber status berikutnya:
[gerbang rilis V1](V1_RELEASE_GATE.md), [UAT privat](V1_STAGING_UAT.md),
[UAT provider](STAGING_PROVIDER_UAT.md) dan [profil production lokal](V1_PRODUCTION_BUILD.md).
Checkpoint `6b16e71` adalah bukti historis Access; bukan baseline untuk reset.

## Pekerjaan tersimpan

- V0.1 mencakup fondasi workspace, Worker, D1, autentikasi, otorisasi, dan PWA. Lihat [changelog](CHANGELOG.md) untuk perubahan per checkpoint.
- V0.2 tersimpan di `84b7a3e`. Agenda Executive dan PA, briefing dalam aplikasi, Google OAuth, sinkronisasi agenda dan Meet, serta rekonsiliasi perubahan Google tersedia sesuai cakupan yang tercatat di changelog.
- V0.3 menyimpan kontrak dan endpoint backend untuk daftar, penerbitan, dan penarikan undangan. Checkpoint ini mencakup aturan delegasi berdasarkan mandat aktif, batas waktu akses turunan, serta audit undangan.
- Panel Undangan Tim memakai daftar peran dan cakupan dari API. Pengundang dapat membuat tautan sekali pakai, menyalinnya, melihat status terbaru, serta mengonfirmasi penarikan undangan aktif. Tautan berada di memori halaman setelah terbit. Riwayat hanya memuat metadata.
- Pemberi mandat bisa memperpanjang mandat turunan langsung yang masih aktif sampai batas mandat induk. API mendeteksi perubahan tanggal dari sesi lain dan D1 menyimpan audit bersama perubahan.
- Pencabutan menutup satu cabang akses beserta undangan tertunda di cabang itu. Riwayat dan mandat independen, termasuk penugasan pengguna yang sama di event lain, tetap tersimpan dan berlaku sesuai masa penugasannya.
- Panel mandat mengizinkan pemberi mandat menawarkan jabatan turunan langsung ke email penerus. Saat penerus menerima tautan, D1 membuat mandat dengan cakupan dan tanggal akhir yang sama, mengalihkan mandat turunan aktif, mencabut mandat lama, serta mencatat hubungan keduanya di audit.
- Undangan dari jabatan lama yang masih menunggu berhenti berlaku setelah pengalihan. Perubahan tanggal akhir atau pencabutan mandat sebelum penerimaan menutup tawaran serah terima. Pengalihan jabatan pimpinan tetap mengikuti proses operator.
- Aktivasi, perpanjangan, serah terima, dan pencabutan mandat membuat notifikasi dalam transaksi audit D1 yang sama. Kotak masuk milik penerima memakai cursor dan menyimpan status baca lintas sesi. Saat mandat berakhir, server menyaring notifikasi yang masih menampilkan detail cakupannya.
- Direktori Team Office menampilkan anggota turunan langsung dengan email, peran, cakupan dan akhir mandat. Pemberi tugas memilih anggota dan tenggat yang berada dalam masa akses anggota.
- Penerima dapat memulai dan mengajukan tugas. Pemberi tugas dapat mengembalikan atau menyetujui hasil. Otorisasi mengevaluasi mandat yang dipilih, termasuk untuk pengguna dengan beberapa penugasan. Tugas dan riwayat versi tersimpan di D1.
- Kotak masuk terpadu menerima tugas baru, mulai dikerjakan, pengajuan pemeriksaan, pengembalian dan persetujuan dari audit tugas atomik. Penerima dapat menandai dibaca.
- Cron mengisi pengingat 24 jam dan keterlambatan untuk tugas terbuka, maksimal 50 masing-masing per eksekusi, idempoten per tugas/mandat. Pengingat tidak tampil lagi setelah pengajuan/persetujuan atau ketika mandat terkait berakhir. Detail tugas hanya terlihat setelah pemeriksaan hak akses terkini.
- Checklist tugas: pengelola langsung dapat menambah dan menghapus maksimal 20 item aktif saat tugas terbuka. Penerima mencentang atau membuka kembali item saat tugas dikerjakan. Progres n/m tersedia di kedua sisi, dan pengajuan ditolak server bila ada item belum selesai. Semua perubahan memakai version tugas yang sama, dicatat atomik di audit checklist, dan tidak menerbitkan notifikasi status baru. Item terhapus tetap tersimpan sebagai riwayat. Pengelola masih dapat membaca riwayat pada tugas anggota yang aksesnya dicabut, tetapi tidak dapat mengubahnya.
- Persetujuan administratif mandiri: pengaju aktif mengirim judul/rincian ke atasan langsung asli yang ditentukan server; tidak dapat memilih reviewer, menyetujui sendiri, atau mengajukan dari mandat pimpinan tanpa atasan. Pemeriksa menyetujui/menolak (alasan wajib untuk tolak), pengaju dapat menarik pengajuan yang tertunda. Keputusan final, dilindungi versi dan audit atomik. Kotak masuk terpadu menghasilkan notifikasi pengajuan, penarikan, persetujuan dan penolakan. Hubungan mandat diperiksa ulang; pengajuan tidak dialihkan saat serah terima, pengaju aktif masih dapat menarik permintaan lama dan membuat yang baru. Tidak ada eksekusi pembayaran, publikasi atau operasi modul lain.
- Komentar tugas tersedia sebagai thread append-only per tugas, dimuat saat dibuka dan dipaginasi 20 komentar. Penerima dan pengelola langsung membaca sesuai hak tugas; append baru hanya saat penugasan efektif dan tugas belum selesai. Server menetapkan pengarang dari mandat. UUID dan payload identik aman diulang, audit serta notifikasi untuk peserta lain atomik, tanpa menaikkan version tugas atau mengirim teks komentar di notifikasi. Riwayat dapat dibaca pengelola penerus yang berwenang atas tugas, tetapi notifikasi lama tidak dialihkan; pihak yang dicabut tidak memiliki akses. Belum ada edit/hapus komentar; lampiran tersedia terpisah pada tugas.
- Pengalihan tugas: pengelola langsung aktif dapat memindahkan tugas belum selesai ke anggota langsung yang berbeda identitas, jabatan dan workspace/event/divisi persis sama dengan mandat aktif. Tugas yang tertahan karena anggota kedaluwarsa/dicabut dapat dipulihkan oleh pengelola yang masih berwenang. Pilihan calon dipaginasi, tenggat baru wajib berada dalam masa mandat, alasan wajib, dan pengalihan meminta konfirmasi eksplisit. ID, checklist/progres, riwayat komentar dan lampiran tetap melekat pada tugas; status kembali ditugaskan, akses lama ditutup. Version/generasi naik satu; audit dan notifikasi penerima baru atomik, reminder deduplikasi per generasi dan komentar basi ditolak. Alasan tersimpan dalam audit internal, tidak masuk inbox. Tidak ada notifikasi detail bagi penerima lama.
- Lampiran privat per tugas memakai R2 simulator Cloudflare dan metadata D1. Penerima serta pengelola langsung aktif dapat unggah maksimal 10 file (5 MiB/file; PDF, PNG, JPEG, TXT dengan ekstensi dan signature/UTF-8 yang sesuai) pada tugas belum selesai. Unduhan paksa sebagai attachment memeriksa mandat, generasi terkini, ukuran dan SHA-256 sebelum audit dan pengembalian byte; tidak ada URL publik atau key storage pada API. UUID/payload identik idempoten, audit upload atomik dengan metadata, audit unduh mencatat generasi saat diakses. Riwayat ikut pengalihan (konfirmasi UI); penerima lama kehilangan hak akses server. Tugas selesai atau penerima dicabut hanya dapat dibaca sesuai hak historis. Lampiran append-only dan tidak memicu notifikasi; tidak ada scanner malware, penghapusan atau rekonsiliasi orphan otomatis. Binding dinonaktifkan untuk byte upload/download pada APP_MODE production.
- V0.4 menambah daftar program dan event administratif per workspace dengan pagination 20, UI PORA Office, nama/rincian program, nama/rincian event, lokasi teks, mulai/selesai UTC dari waktu perangkat, serta status direncanakan/berjalan/selesai/dibatalkan. Mandat owner/assistant workspace mengelola; event_lead/division_lead/member hanya melihat event mandat mereka dan label/status program terkait, tanpa rincian/daftar program. Bendahara/administrator ditolak. Program tidak bisa ditutup selama ada event terbuka; status akhir read-only, konfirmasi eksplisit di UI. Audit versi/status atomik; retry create identik hanya untuk versi awal dan aktor asal, perubahan memakai versi. Event baru mencatat scope IAM dengan ID dan nama sama melalui trigger D1; rename menyelaraskan nama scope. Scope lama tidak diadopsi, program event tidak bisa dipindahkan, dan penutupan event menjalankan siklus akses IAM yang dijelaskan di bawah.
- Panel Kepanitiaan menampilkan divisi dan penugasan efektif dengan jabatan, email akun dan akhir mandat. Owner/assistant serta ketua pelaksana melihat seluruh roster dalam event yang diizinkan. Ketua divisi melihat divisinya. Anggota hanya melihat penugasan dari mandat pilihannya. Cursor divisi dan roster terpisah, dan filter divisi mempersempit hasil. Struktur mencerminkan IAM yang sama mulai dari grant, perpanjangan, sampai berakhirnya akses.
- Owner/assistant dan ketua pelaksana dapat membuat serta mengganti nama divisi pada event/program terbuka. Mutasi memakai `access_divisions` yang sama, dengan versi optimistik dan audit atomik. Nama baru tampil di daftar panitia dan opsi undangan. ID scope dan hubungan mandat tetap sama.
- Panel Kepanitiaan menerbitkan undangan PA → ketua pelaksana → ketua divisi → anggota. Jabatan dan event diperiksa server dan memakai token, audit, penerimaan serta mandat IAM yang ada. Penugasan baru terlihat pada roster setelah penerima memakai tautan. Undangan Tim tetap menjadi tempat melihat dan menarik tautan.
- Finalisasi event menutup mandat event dan tautan tertunda secara atomik. Pimpinan/PA dengan mandat workspace aktif dapat melihat riwayat event final. Mandat independen di event lain tetap berlaku. Migrasi merekonsiliasi event final yang ada.
- MapLibre dimuat saat panel dibuka. Katalog, GeoJSON dan worker peta dibundel lokal. Event menyimpan ID lokasi sintetis dan UI menampilkan filter wilayah, layer batas/titik serta peta mini. Data event mengikuti cakupan PORA.
- Buku kas dan RAB organisasi/event memakai nominal integer, persetujuan berbeda subject, audit dan pemisahan workspace. Transaksi dapat direkonsiliasi dengan referensi manual. Ringkasan RAB menampilkan anggaran yang disetujui, pengeluaran yang disetujui, dan sisa per buku.
- Aturan Git mengabaikan file environment, kredensial OAuth, VAPID private key, token, kunci privat, dan database lokal.

- Register surat masuk/keluar, disposisi pimpinan ke mandat PA aktif, riwayat surat yang tetap terbaca setelah arsip, dan audit D1 tersedia. Surat disimpan sebagai teks administratif. Pengiriman eksternal, dokumen rahasia dan lampiran masih tertunda.

- LPJ naratif untuk event berstatus selesai mencatat hasil, evaluasi dan tindak lanjut. PA aktif menyusun draf dan dapat mengambil alih draf dari mandat PA yang tidak efektif. Pimpinan dengan identitas berbeda mengesahkan satu kali. D1 mengaudit versi, dan ringkasan program menghitung LPJ final. Lampiran LPJ PORA memakai arsip privat yang sama dengan pusat dokumen. PDF LPJ yang disahkan dapat diunduh langsung oleh pimpinan dan PA. Hanya PDF yang diunduh dengan mandat pimpinan membawa snapshot keuangan; setiap unduhan lolos pemeriksaan ulang dan dicatat di D1.

- Pusat Dokumen Sekretariat menyimpan dokumen teks dan template dengan versi append-only di D1. Pimpinan dapat membuat dokumen atau template rahasia dan memfinalisasi dokumen. PA bekerja pada arsip internal workspace. Dokumen dari template menyimpan salinan isi beserta versi sumber. PDF final dibuat sesuai permintaan, diperiksa izin kembali sebelum dikirim, dan dicatat di audit.

- Pengesahan LPJ PORA mencatat anggaran disetujui, arus kas tercatat, dan pengeluaran direkonsiliasi dari buku event yang sama, atomik di D1. Snapshot hanya dibaca pimpinan. Transaksi yang dilanjutkan setelah pengesahan tetap berada di Finance dan tidak mengubah snapshot. LPJ final dari sebelum migrasi tidak menerima angka historis buatan.

- Pengaju pengeluaran bisa menyimpan satu bukti PDF/JPEG/PNG maksimal 5 MiB pada pengeluaran tertunda atau disetujui. Pimpinan dan bendahara workspace yang aktif bisa membaca bukti. File disimpan melalui binding R2 privat yang sudah ada, dicek SHA-256 saat unduh, dan dicatat di D1. Upload ulang identik tidak menduplikasi bukti. Unggah dan unduh byte masih terbatas pada mode pengembangan.

- Penggantian biaya organisasi/event menggunakan satu pencatatan pengeluaran. Pimpinan, PA dan bendahara bisa mengajukan dan mengikuti status sendiri serta menyimpan bukti bila simulator file tersedia. Pemeriksa dengan identitas berbeda menyetujui dan mencatat pembayaran manual. Realisasi dan ekspor kas membaca klaim hanya setelah pembayaran, sesuai tanggal bayar.

- Lampiran arsip privat mendukung PDF, PNG, JPEG dan TXT hingga 5 MiB, maksimal delapan per dokumen atau LPJ. File versi draf tetap terlihat pada versi berikutnya. Dokumen final dan LPJ disahkan menolak unggahan baru. Unduhan memeriksa SHA-256, hak akses saat ini, dan menyimpan audit. Biner masih memakai binding R2 simulator pada mode pengembangan.

- Buku kas mempunyai kategori organisasi/event, pribadi, merchandise dan dana bantuan. Buku pribadi berupa jurnal manual untuk subjek pimpinan yang mencatat. Saldo, ekspor dan bukti pribadi mengikuti subjek tersebut. Buku merchandise dan bantuan masih administratif dan mengikuti persetujuan dari subjek lain.

## File, migrasi, dan verifikasi

- Modul `apps/api/src/finance`, panel Finance, kontrak Finance, serta migrasi `0024_finance_cash_ledger.sql` dan `0025_finance_budget_lines.sql`.
- V0.4 di `3bf5be3`: 65 Vitest, 28 Playwright, 23 migrasi lokal dan integritas SQLite lulus. Build MapLibre memakai chunk terpisah yang dimuat saat peta dibuka.
- V0.5: buku kas dan RAB tersimpan di `d98327a`. Modul `apps/api/src/secretariat`, panel dan kontrak sekretariat, serta migrasi `0026_secretariat_correspondence.sql` menambah register surat dan disposisi. Typecheck, lint dan build lulus. Vitest 67/67, Playwright Finance 2/2 dan Sekretariat 2/2 pada desktop dan emulasi mobile. D1 lokal mencapai 26 migrasi dengan pemeriksaan integritas dan foreign key yang bersih.

- LPJ: migrasi `0027_pora_event_reports.sql`, repository dan panel LPJ PORA. Vitest 68/68, Playwright PORA 2/2 (Chromium desktop dan emulasi ponsel), typecheck, lint dan build lulus. D1 lokal 27 migrasi, integritas bersih, nol pelanggaran foreign key.

- Ekspor CSV buku kas berdasarkan tanggal inklusif memuat transaksi disetujui atau direkonsiliasi. Scope dan akses aktif diperiksa pada D1, hasil dibatasi 1.000 baris, dan ekspor dicatat atomik. Migrasi `0028_finance_exports.sql` menambah indeks dan tabel audit. D1 lokal 28 migrasi dan pemeriksaan integritas bersih. Vitest 68/68, Playwright Finance 2/2 termasuk unduh CSV, typecheck, lint dan build lulus.

- Pusat Dokumen: `0029_secretariat_documents.sql` dan `0030_secretariat_document_exports.sql`. D1 lokal 30 migrasi, integritas SQLite dan foreign key bersih. Vitest 68/68, Playwright Sekretariat 2/2, typecheck, lint dan build lulus. Modul PDF hasil build menghasilkan dua halaman di Workerd lokal dan teks halaman akhir terbaca. Batas CPU pada akun Workers Free belum diuji di staging.

- Realisasi LPJ: `0031_pora_report_finance.sql`. D1 lokal 31 migrasi, integritas bersih, nol pelanggaran foreign key. Regresi Vitest 68/68, Playwright PORA 2/2, typecheck, lint dan build lulus.

- PDF LPJ: `0032_pora_report_exports.sql`; Vitest 68/68, Playwright PORA 2/2, typecheck, lint dan build lulus. D1 lokal 32 migrasi dengan integritas bersih dan tanpa pelanggaran foreign key.

- Bukti transaksi: `0033_finance_proofs.sql`; D1 lokal 33 migrasi, integritas bersih dan nol pelanggaran foreign key. Vitest 68/68, Playwright Finance 2/2, typecheck, lint dan build lulus.

- Penggantian biaya: `0034_finance_reimbursements.sql`. D1 lokal 34 migrasi, integritas dan foreign key bersih. Vitest terarah Finance/PORA 9/9 dan Playwright Finance 2/2. Typecheck, lint dan build lulus.

- RAB program/divisi dan ekspor: `0035_finance_budget_scopes.sql`. Program menampilkan anggaran program dan realisasi dari event terkait. Event mencakup baris divisi, dan anggaran divisi dibandingkan hanya dengan pengeluaran yang ditandai untuk divisi tersebut. CSV mengikuti cakupan yang dipilih dan diaudit. Vitest 68/68, Playwright Finance 2/2, typecheck, lint dan build lulus. D1 lokal 35 migrasi dengan integritas bersih.

- Lampiran dokumen/LPJ: `0036_archive_attachments.sql`. D1 lokal 36 migrasi, integritas bersih. Vitest terarah 9/9, Playwright PORA/Sekretariat 4/4, typecheck, lint dan build lulus.

- Verifikasi penutup V0.5: `0037_finance_separate_books.sql`. Regresi Vitest 68/68 dan Playwright 32/32 (Chromium desktop/emulasi ponsel), typecheck, lint dan build lulus. 37 migrasi D1 lokal, pemeriksaan integritas SQLite bersih, nol pelanggaran foreign key.

Staging Cloudflare/Access nyata masih tertunda. Data kas, anggaran dan bukti uji sintetis. Rekonsiliasi tetap menerima referensi manual. Bukti file opsional tersedia untuk pengeluaran di simulator. Buku pribadi, merchandise dan bantuan memiliki saldo, ekspor dan audit terpisah. GIS memakai katalog lokal, dengan pemetaan agenda di luar PORA serta subdivisi masih tertunda.

## Commit dan backup

Lampiran arsip di `a0c0706`, RAB program/divisi di `6adcd84`, penggantian biaya di `dcdac19`, PDF LPJ di `735aaa8` dan Pusat Dokumen di `c4ae555` terverifikasi di GitHub. Checkpoint akhir cakupan lokal V0.4 adalah `3bf5be3`, terverifikasi di GitHub. Register surat di `7693f08` terverifikasi di GitHub. LPJ di `76cec5c` terverifikasi di GitHub. Ekspor buku kas di `5ed45c8` terverifikasi di GitHub. Jalankan `git log -1 --oneline` untuk SHA checkpoint realisasi LPJ.

Pada sesi sebelumnya, backup lokal checkpoint `48d2f21` dicatat tersedia di direktori sibling `../ayn-office-backup/`. `ayn-office-source.zip` memuat snapshot source. `ayn-office-full.bundle` memuat branch `main` beserta riwayatnya dan dapat dipulihkan dengan `git clone ../ayn-office-backup/ayn-office-full.bundle`. `SHA256SUMS` memuat checksum kedua arsip.

## GitHub

Pemilik membuat repository privat [tilusolusindo-code/ayn-office](https://github.com/tilusolusindo-code/ayn-office) setelah kredensial integrasi menerima HTTP 403 saat membuat repository. Konektor kemudian mengonfirmasi visibilitas privat dan izin push. Checkpoint `48d2f21` berhasil dipush tanpa force. SHA lokal dan `refs/heads/main` di GitHub cocok saat diverifikasi dengan `git ls-remote`.

## Checkpoint migrasi penyimpanan

Baseline `11c8bca`. Backup di `../ayn-office-backup/pre-postgres-11c8bca/` berisi bundle, ZIP dan D1 simulator. Semua checksum terverifikasi. Latihan impor menyandingkan delapan tabel IAM melalui PostgreSQL lokal. Kode mencakup pilot sesi SQL, adapter Storage privat dan tes akses. Typecheck, lint dan build lulus. Vitest 73/73 dengan `--maxWorkers=2 --testTimeout=15000` dan Playwright 32/32 di Chromium desktop dan emulasi ponsel. Pada batas default 5 detik, satu tes integrasi PORA sempat timeout di simulator. [Audit, runbook dan syarat cutover](MIGRATION.md) mencatat detail.

Cloudflare pribadi terverifikasi. Pemilik mengonfirmasi koneksi Supabase Akun aditya sebagai akun pribadi. Proyek Supabase AYN Office saat ini tersedia sesuai checkpoint 3.

## Checkpoint 2 · Mutasi IAM PostgreSQL

Port lokal mencakup penerbitan undangan workspace, pencabutan undangan, penerimaan sekali pakai, perpanjangan, serah terima, pencabutan mandat, dan inbox akses. Latihan impor membandingkan sembilan tabel. Typecheck, lint, build, Vitest 74/74, dan Playwright 32/32 di desktop/emulasi ponsel lulus. Pada checkpoint 2 belum ada proyek Supabase khusus AYN Office.

## Checkpoint 3 · Supabase Free dan PORA

Proyek `ayn-office` (`nscbitmsewmixfcojaka`) aktif di Singapore. Empat migrasi PostgreSQL sudah diterapkan dan bucket privat terverifikasi. SQL smoke pada Supabase memeriksa audit penutupan event dan notifikasi, lalu melakukan rollback fixture. Worker belum beralih ke PostgreSQL. Cloudflare Access masih nonaktif. Typecheck, lint, build, Vitest 75/75 dan Playwright 32/32 di Chromium desktop/emulasi ponsel lulus pada checkpoint ini.

## Checkpoint 4 · Transport Worker dan paritas PORA

Klien Supavisor dan probe Workerd berada di `apps/api/src/postgres/client.ts` serta `tests/postgres/`. Pilot `apps/api/src/pora/postgres-events.ts` mencakup mutasi program/event dan daftar event. `apps/api/src/pora/postgres-committee.ts` mencakup divisi, daftar anggota, dan riwayat mandat. Skenario bersama membandingkan respons D1/PostgreSQL, retry, pagination, penolakan lintas workspace dan jumlah audit. Migrasi PostgreSQL terakhir tetap `0004_pora_events.sql`. Database Supabase tetap kosong untuk workspace, audit dan objek, dengan 15 tabel ber-RLS dan bucket privat 5 MiB.

Typecheck, lint dan build lulus. Paritas PORA 2/2, Vitest 86/86 (`--maxWorkers=2 --testTimeout=45000`) dan Playwright 32/32 (Chromium desktop/emulasi ponsel) lulus. Run paralel awal melewati batas 15 detik pada satu tes pengalihan tugas. Suite itu lulus 4/4 saat diulang dan regresi penuh berikutnya lulus.

Koneksi TCP ke kandidat pooler Singapore port 6543 ditolak dari sandbox. Workerd menghasilkan kegagalan koneksi menggunakan kredensial sintetis. Verifikasi PostgreSQL dari edge Cloudflare dan operasi Storage live masih tertunda. Cloudflare Access mengembalikan HTTP 403 `not_enabled`. D1/R2 aktif sebagai jalur aplikasi dan staging belum tersedia.

## Checkpoint 5 · Agenda dan penyimpanan OAuth Google

Pilot `apps/api/src/agenda/postgres-agenda.ts` mencakup daftar berpaginasi, briefing, konflik jadwal, serta mutasi dengan versi dan audit. Pilot `apps/api/src/google/postgres-oauth.ts` mencakup state sekali pakai terikat sesi, penyimpanan grant terenkripsi, pilihan kalender, dan klaim pencabutan dengan retry. Runtime aplikasi tetap menggunakan D1/R2. Sinkronisasi, impor perubahan Google, dan Cron masih memakai jalur D1.

Migrasi `0005_agenda.sql` dan `0006_google_oauth.sql` diterapkan ke proyek Supabase AYN Office di Singapore. `database/postgres/smoke-agenda.sql` lulus di sana dan mengembalikan fixture. Pemeriksaan ulang menemukan 20 tabel ber-RLS, nol workspace, agenda dan audit OAuth, serta akses schema privat ditolak untuk `anon` dan `authenticated`.

Typecheck, lint, build, dan Vitest 88/88 (`--maxWorkers=2 --testTimeout=45000`) lulus, termasuk dua uji paritas baru. Chromium desktop/emulasi terakhir lulus 32/32 pada `23015ba`; perubahan ini belum dipakai jalur browser.

## Checkpoint 6 · Antrean sinkronisasi agenda ke Google

Pilot `apps/api/src/sync/postgres-outbox.ts` mencakup status, penautan, klaim dengan `FOR UPDATE SKIP LOCKED`, pemeriksaan lease, retry, cooldown, Meet, dan pembatalan. `0007_agenda_google_outbox.sql` diterapkan ke proyek Supabase AYN Office dan menambahkan tabel antrean dan metadata tautan impor. Alur impor dan rekonsiliasi belum dipindah, dan runtime tetap memakai D1/R2.

Paritas dan regresi terfokus agenda/sinkronisasi lulus 7/7. Regresi penuh Vitest lulus 89/89 dengan `--maxWorkers=2 --testTimeout=45000`. Playwright agenda dan Google Calendar di Chromium desktop serta emulasi ponsel lulus 4/4 pada runtime D1. Typecheck, lint dan build lulus. `database/postgres/smoke-google-outbox.sql` lulus pada Supabase, termasuk klaim, trigger edit lokal, dan pembatalan. Pemeriksaan setelah rollback menunjukkan nol workspace, antrean, dan tautan impor, dengan 22 tabel ber-RLS. Uji klaim bersaing dari dua koneksi independen masih tertunda.

## Checkpoint 7 · Impor, rekonsiliasi dan konkurensi Google

Pilot PostgreSQL memindahkan pull cursor, kandidat impor, peninjauan perubahan, dan keputusan Google/lokal. Stage dan pembaruan cursor berjalan dalam satu transaksi. Penguncian baris pull mencegah konsumsi kandidat ganda. Keputusan rekonsiliasi mengunci agenda dan baris outbox lalu memeriksa ulang versi sebelum audit ditulis. Route dan Cron tetap pada D1/R2.

Migrasi `0008_google_reconciliation.sql` diterapkan ke Supabase AYN Office. `smoke-google-reconciliation.sql` lulus dan me-rollback fixture. Pemeriksaan akhir mencatat 26 tabel ber-RLS, bucket privat, dan nol workspace, keputusan Google serta objek Storage.

Regresi Vitest 90/90 dan typecheck, lint, build lulus. Setelah perbaikan binding JSON Postgres.js, tes terfokus lulus 11/11 dan suite PostgreSQL 17 native lulus 4/4 dengan dua koneksi fisik. Suite memverifikasi klaim outbox pada baris terpisah, impor satu kali, penolakan keputusan usang setelah perubahan bersaing, dan rollback atomik saat penulisan cursor gagal.

## Checkpoint 8 · Paritas lampiran dan pemisahan probe Worker

Adapter Supabase mengembalikan hasil kosong untuk respons `NoSuchKey` dengan status logis 404 di dalam HTTP 400, seperti R2 untuk objek hilang. Uji membandingkan byte dan metadata R2 Workerd dengan mock HTTP Supabase untuk lampiran tim, keuangan, dan arsip. Kegagalan otorisasi, respons rusak, dan bucket yang salah tetap menghasilkan kegagalan baca. Uji terfokus lulus 17/17. Percobaan regresi paralel berhenti karena crash V8 pada proses Vitest yang menjalankan PGlite. Regresi ulang serial lulus 92/92 dengan `--maxWorkers=1 --testTimeout=45000`.

Probe Workerd kini dapat menjalankan storage-only atau PostgreSQL-only sesuai secret yang tersedia. Uji konfigurasi DSN tidak sah pada Workerd memberi respons terstruktur HTTP 502 tanpa membuka koneksi. Pengujian baca via publishable key di proyek AYN Office tidak dapat membaca metadata bucket privat, dan endpoint unduhan merespons `NoSuchKey` untuk path sintetis yang tidak ada. Uji tulis/baca/hapus terautentikasi masih menunggu Worker Secret Storage. Probe TCP tanpa kredensial menemukan alamat database langsung tidak terjangkau dan pooler Singapore menolak koneksi. Cloudflare Access masih mengembalikan HTTP 403 `not_enabled`. Belum ada cutover ataupun staging.

## Checkpoint 9 · Hyperdrive dan probe staging privat

Worker terpisah ayn-office-runtime-probe dibangun tanpa rute publik, URL preview, atau binding pada D1/R2 aplikasi. Probe hanya menerima POST same-origin dengan assertion Cloudflare Access yang valid. Binding Hyperdrive dan secret Storage modern disiapkan tanpa nilai rahasia di Git. Uji Workerd lokal dengan Hyperdrive simulator, PostgreSQL 17 ber-TLS verify-full dan Storage HTTP sintetis menghasilkan HTTP 200 untuk kedua probe. Permintaan anonim dan lintas origin ditolak. Tes terfokus lulus 16/16. Regresi serial lulus 94/94; typecheck, lint dan build aplikasi lulus. Bundle Worker diagnostik lulus dan manifest memuat binding secret tanpa nilai, tanpa rute, URL preview, maupun binding D1/R2.

Cloudflare mengonfirmasi nol konfigurasi Hyperdrive, Access belum diaktifkan (403), dan daftar langganan tidak dapat diakses tanpa Billing Read. Hyperdrive tersedia pada Workers Free secara produk, sedangkan paket akun harus dikonfirmasi di dashboard. Tidak ada resource cloud yang dibuat pada checkpoint ini. E2E cloud tertunda sampai role PostgreSQL/Hyperdrive, secret Storage, dan Access siap. Detail dan rollback ada di [Deployment](DEPLOYMENT.md). Runtime tetap D1/R2.

## Checkpoint 10 · Provisioning probe cloud tertutup

Konektor Cloudflare mengonfirmasi akun pribadi, organisasi Access aktif, dan kebijakan aplikasi yang hanya mengizinkan email pemilik. Informasi dashboard pengguna menunjukkan batas Workers 100.000 request per hari dan Cloudflare One 50 pengguna. API langganan tetap menolak pembacaan karena izin Billing Read belum diberikan. Tidak ada perubahan paket atau langganan.

- Aplikasi Access `AYN Office Runtime Probe` dibuat untuk hostname probe, dengan kebijakan Allow satu email dan tanpa kebijakan bypass. ID aplikasi `4b7a723b-49a1-40fb-97c8-9ab0bd4150df`. Konektor membaca ulang hostname dan kebijakan tersebut.
- Role `ayn_runtime_probe` dibuat pada Supabase pribadi `nscbitmsewmixfcojaka`, dengan batas lima koneksi, tanpa keanggotaan role lain, tanpa izin schema privat dan tanpa BYPASSRLS. Login berakhir pada 26 Desember 2026 pukul 04.40 UTC. Kredensial dibuat sementara dalam PostgreSQL dan diteruskan ke konfigurasi Hyperdrive melalui field write-only, tanpa ditulis ke Git atau laporan.
- Hyperdrive `62a2c0b759734c7c8bb42d648a3f8228` berhasil dibuat dengan origin Direct connection proyek AYN Office, TLS `require` menggunakan WebPKI bawaan Cloudflare, cache nonaktif, dan batas lima koneksi. Verifikasi origin di tahap pembuatan konfigurasi tidak mencakup eksekusi probe dari Worker.
- Worker `ayn-office-runtime-probe` aktif pada versi `dded7314-c0dd-4362-aba5-66523efd9548` dengan deployment tertutup `0fb36eee-b45a-4964-b306-c8706b253483`. API mengonfirmasi `workers.dev=false`, preview nonaktif, binding Hyperdrive tersedia, dan belum ada Secret. POST anonim ke hostname mengembalikan HTTP 404. Bundle Worker, uji terfokus serial 16/16, typecheck, dan lint lulus. Worker aplikasi dan D1/R2 tetap pada jalur sebelumnya.

Tindakan manual pertama hanya memasang `SUPABASE_STORAGE_SECRET_KEY` dari Supabase AYN Office ke Worker diagnostik melalui dashboard. Konektor Supabase menyediakan publishable key, tanpa operasi pembuatan secret key. Setelah pengguna mengonfirmasi pemasangan, verifikasi nama binding melalui API. Perlindungan Access dan hasil HTTPS anonim harus diverifikasi sebelum menjalankan probe dari sesi terautentikasi. Jangan membuka URL preview. Tidak ada fixture Storage atau workspace yang tersisa saat pemeriksaan.

## Checkpoint 11 · PostgreSQL lulus dari edge dan diagnosis Storage

Secret `SUPABASE_STORAGE_SECRET_KEY` terpasang sebagai `secret_text`, diverifikasi melalui nama binding saja. Probe Cron dari Worker Cloudflare mencatat `postgres: verified` dan `storage: failed`. Koneksi Hyperdrive ke Supabase, parameter SQL, TLS, role terbatas, sesi transaksi tetap, dan rollback savepoint lulus. Bucket masih privat dan kosong saat diperiksa. `workers.dev` dan preview tetap nonaktif. Kebijakan Access masih membatasi satu email pemilik.

Probe sekarang melaporkan tahap dan status HTTP Storage tanpa isi respons, header atau nilai credential. Build Worker, Vitest terfokus 18/18, typecheck, serta lint lulus. Versi diagnostik sementara `0094475e-6759-4cb4-b47f-dc96afe6a7a7` dibatasi oleh jendela Cron, dengan versi rollback yang menyimpan Secret `abf2413f-01ce-4153-a735-e43cf9821e9e`. Ambil hasil diagnostik dan verifikasi schedule kosong, rollback serta cleanup Storage sebelum menutup checkpoint cloud. Runtime aplikasi tetap D1/R2.

## Checkpoint 12 · Perbaikan transport Storage di Workerd

Uji edge berikutnya mencatat PostgreSQL lulus dan kegagalan Storage `UPLOAD` tanpa status HTTP. Workerd lokal mereproduksi penyebabnya: mode fetch `redirect: error` memerlukan flag kompatibilitas. Adapter memakai `redirect: manual`, mengembalikan kegagalan pada 3xx, dan tidak mengikuti redirect. Uji mock outbound Workerd menghasilkan HTTP 307 dengan tepat satu permintaan. Test suite terfokus 20/20, typecheck, lint, dan build Worker lulus.

Percobaan sebelum perbaikan telah dibersihkan. Cron kosong, observability sementara dimatikan, artefak uji tidak tersisa, dan secret masih terpasang pada versi rollback. Versi retest edge `b0bd35bc-f64e-4991-b92a-824e407a1e88` mencatat HTTP 200 dengan `postgres: verified` dan `storage: verified`. Probe menguji koneksi PostgreSQL melalui Hyperdrive, parameter, TLS, sesi transaksi dan savepoint, serta unggah, baca ulang dan hapus objek sintetis Supabase Storage. Bucket kembali kosong, tetap privat, dan workspace tetap kosong pada verifikasi API Supabase.

Baseline tertutup saat ini adalah versi `67f99b38-c84c-41c4-85e3-d4901c8366d6`, deployment `fc2ded55-d958-48de-bb1a-db4236c217b0`, memakai bundle yang lulus tanpa binding jendela Cron. Cloudflare mengonfirmasi jadwal kosong, logging diagnostik nonaktif, secret Storage tetap ada, `workers.dev` dan preview nonaktif, serta kebijakan Access hanya satu email pemilik. POST anonim mengembalikan HTTP 404. Uji Cron membuktikan jalur data dari edge. Login dan routing HTTP melalui Access belum diuji pada hostname karena rute tetap tertutup. Aplikasi utama tetap memakai D1/R2.

## Checkpoint 13 · Runtime aplikasi staging IAM dan agenda

Branch `migration/supabase-postgres-storage` melanjutkan `07fe21e`. Worker `ayn-office-postgres-staging` menjalankan penerimaan undangan, sesi, scope, inbox IAM, agenda, dan briefing dengan repository PostgreSQL. Access diverifikasi sebelum menerima request atau membuat klien. Binding D1/R2, mode production, dan rute modul yang belum dipindah diblokir. Tidak ada perubahan pada `main` atau `feat/cms-private-editorial`.

Migrasi `database/postgres/0009_staging_iam_agenda_role.sql` menyiapkan role grup NOLOGIN dengan RLS dan grant khusus cakupan ini. Uji HTTP lokal memakai database sintetis dengan role tersebut, mencakup sesi, scope, CSRF, audit, dan isolasi workspace. Regresi serial lulus 99/99, typecheck, lint, build aplikasi dan build Worker staging lulus. Staging terintegrasi membutuhkan Hyperdrive dan AUD khusus. Login Access live dan alur browser staging belum diuji pada checkpoint kode ini.

## Checkpoint 14 · Worker staging tertutup dan runtime Google Calendar

- Checkpoint IAM dan agenda `076ab51` terverifikasi pada branch migrasi. Migrasi `0009` dan `0010_staging_google_role.sql` diterapkan di Supabase pribadi `nscbitmsewmixfcojaka`. Role `ayn_app_staging` memiliki maksimal lima koneksi, tanpa BYPASSRLS, tanpa baca tabel Storage atau audit Google, dan masa login hingga 26 Desember 2026 pukul 12.42 UTC. Smoke SQL Supabase dengan role staging berhasil menulis dan mengubah agenda, membuat dua audit, lalu rollback fixture dan grant sesi pengujian.
- Hyperdrive khusus aplikasi `150d76123c9341019f239602b89a05c0` memakai koneksi langsung TLS dan cache nonaktif. Access aplikasi `47723fbc-7f3d-4d1a-be21-3b5d8dcf880e` punya satu kebijakan Allow untuk pemilik. Worker API `ayn-office-postgres-staging` terpasang pada versi `883da47e-0ba3-47e5-97a3-9ef60b4eeb1e`, deployment `263a207f-f39a-4769-8feb-432db711aa4b`. Versi rollback tertutup `aeb29fd5-cc18-4b7d-b361-d0a699c2485b`. Hostname dan preview nonaktif, tanpa domain kustom atau Cron. GET health anonim mengembalikan 404.
- Rute Google OAuth, sinkronisasi per agenda, impor, dan rekonsiliasi memakai repository PostgreSQL. HTTP sintetis menguji OAuth satu kali, percobaan lintas workspace, permintaan Meet, impor idempotent, perubahan sumber, keputusan berulang dan pencabutan. Transport Google menolak respons redirect tanpa mengikuti lokasi. Regresi serial 100/100, Playwright desktop dan mobile lokal 32/32, typecheck, lint, build kantor dan build staging lulus. Playwright memakai runtime D1/R2 lokal. Login HTTP Access live, secret provider Google, dan aset UI staging belum disiapkan.
- Worker diagnostik terpisah sudah membuktikan transport PostgreSQL dan Supabase Storage dari edge pada checkpoint 12. Metadata dan otorisasi lampiran PostgreSQL serta secret Storage untuk Worker aplikasi masih tertunda. Tidak ada cutover atau perubahan pada branch Dot.

## Checkpoint 15 · Delegasi dan siklus mandat PostgreSQL staging

Endpoint delegasi memakai PostgreSQL untuk scope, daftar paginasi undangan/mandat, penerbitan, pencabutan, perpanjangan, dan serah terima. Migrasi `0011_staging_delegation_role.sql` diterapkan di Supabase AYN Office. Grant tambahan mencakup metadata penutupan PORA yang dibutuhkan trigger audit. Uji HTTP dengan role staging memeriksa undangan ganda, replay undangan, token tersembunyi dari daftar, versi mandat kedaluwarsa, transfer, penolakan scope asing, dan pencabutan akses.

Regresi serial 100/100, uji terfokus 5/5, Playwright akses desktop dan mobile lokal 6/6, konkurensi PostgreSQL 17 native 4/4, typecheck, lint, build kantor dan build staging lulus. Worker staging tertutup aktif pada versi `6f25d0ca-4b8f-4eb9-95a2-69239c500427`, deployment `dcf68d28-a51f-4818-9d65-334abb4374e5`, dengan rollback ke `883da47e-0ba3-47e5-97a3-9ef60b4eeb1e`. Cloudflare mengonfirmasi hostname dan preview tetap nonaktif. Gunakan cluster native lokal baru untuk regresi berikutnya karena role PostgreSQL bersifat lintas database dalam satu cluster.

## Checkpoint 16 · Lampiran tugas PostgreSQL dan Supabase Storage

Checkpoint delegasi `d9a59c3` terverifikasi di GitHub. API staging memakai PostgreSQL untuk daftar, metadata dan audit lampiran tugas, serta adapter Supabase untuk byte file. Rute HTTP, validasi multipart, CSRF, scope mandat, generation penugasan, dan format unduhan dipakai bersama dengan jalur D1/R2. PostgreSQL mengunci tugas saat commit metadata atau audit unduhan. Uji native dua koneksi membuktikan batas 10 lampiran dan penolakan unduhan pada perubahan generation. File dan metadata punya percobaan ulang idempotent dan objek yang kepemilikan commit-nya tidak pasti dipertahankan untuk rekonsiliasi.

Migrasi `0012_team_task_attachments.sql` dan `0013_staging_attachments_role.sql` terpasang di Supabase AYN Office. Smoke SQL role staging menguji penguncian tugas, metadata, audit unggahan/unduhan, dan rollback fixture. Bucket `ayn-office-private` terverifikasi privat dan kosong. Regresi serial 100/100, uji terfokus lampiran dan adapter 11/11, konkurensi native 6/6, typecheck, lint, build kantor dan build staging lulus. Uji HTTP menggunakan Storage sintetis dan mencakup replay, data rusak, serta penolakan akses lintas workspace sebelum memanggil Storage. Playwright penuh 32/32 berasal dari checkpoint 14 dan regresi browser akses 6/6 dari checkpoint 15.

Worker API staging tertutup memakai versi `7201e510-5105-45d4-ab28-3969d4bd250b`, deployment `08f48745-55a6-43d3-b6d5-7af71c5f9b97`, dengan rollback ke `6f25d0ca-4b8f-4eb9-95a2-69239c500427`. Hyperdrive, project ref dan pilihan provider aktif. Secret yang lama hanya terikat pada Worker diagnostik. Pasang `SUPABASE_STORAGE_SECRET_KEY` sebagai Secret langsung pada Worker `ayn-office-postgres-staging`, lalu verifikasi nama binding dan lakukan smoke edge tertutup. Konektor tidak menyediakan operasi membuat atau memindahkan key Supabase. Upload/download staging mengembalikan 503 saat secret absen. Jalur kantor tetap D1/R2. Alur PostgreSQL tugas inti dan UI staging masih perlu dihubungkan.

Persiapan integrasi Dot dilakukan lewat perbandingan GitHub baca-saja dengan titik bersama `11c8bca`. Titik temu yang perlu diperiksa setelah persetujuan integrasi adalah komposisi rute dan jadwal (`apps/api/src/index.ts` dan `env.ts`), kontrak bersama, lockfile, serta urutan skema. Branch Dot membawa migrasi D1 `0038`–`0044` untuk CMS, commerce, demo dan push yang memerlukan port PostgreSQL tersendiri. Worker publik tetap membaca snapshot dengan kontrak terpisah dari database privat. Kedua branch dipertahankan terpisah.

## Checkpoint 17 · Tugas inti dan checklist PostgreSQL

Audit Dot [`9fd4a92`](https://github.com/tilusolusindo-code/ayn-office/blob/9fd4a92e873ccaf415fc48cc71a2b9d51c829ad8/docs/V08_INTEGRATION_READINESS.md) telah dibaca dari GitHub. Audit menempatkan UAT sintetis setelah kesiapan Access sebagai P0 dan menetapkan paritas per modul, satu origin, serta latihan pemulihan sebagai gerbang cutover. Snapshot audit `c0fa117` mendahului port delegasi dan lampiran. Branch Dot tetap terpisah. Gerbang aset/PWA, Google live, Push, CMS/commerce, keuangan, LPJ dan restore tetap terbuka.

Runtime staging lokal kini memakai PostgreSQL untuk daftar anggota, daftar tugas berpaginasi, pembuatan idempotent, transisi, checklist, dan inbox aktivitas tugas. Transisi dan checklist memeriksa mandat serta versi di bawah lock tugas. PostgreSQL mencatat audit dan notifikasi satu transaksi. Migrasi repo `0014_team_core.sql` dan `0015_staging_team_core_role.sql` belum diterapkan di Supabase pada checkpoint ini. Komentar, reassignment, dan reminder Cron masih di jalur D1. Rute API kantor tetap memakai D1/R2.

Uji terfokus 23/23, regresi serial 100/100, PostgreSQL native 7/7, typecheck, lint serta build Office dan staging lulus. Hanya regresi lokal dijalankan untuk submilestone tugas ini. Smoke lampiran edge sedang dijadwalkan pada Worker staging tertutup dengan versi sementara `2b3454c4-bb1e-4c3c-a9cf-dc0bc9375928` dan target rollback yang menyimpan Secret `fe8cbc34-5f09-4f9b-a13e-5065988faccf`. Cron pada 19 Desember 2026 pukul 13.24 UTC, berakhir 13.26 UTC. Setelah uji, kosongkan schedule, pulihkan deployment dan observability, serta bersihkan fixture identitas `edge-storage-owner` dan `edge-storage-outsider` serta task `b77daf20-11ab-4f76-8190-6cba3156a7bb`.

## Checkpoint 18 · Komentar, pemindahan dan pengingat tugas

Checkpoint tugas inti `6fd0e3a` terverifikasi di GitHub. Komposisi staging memakai PostgreSQL untuk komentar berpaginasi dan idempotent, pemindahan antaranggota dalam scope sama, notifikasi penerima, serta pengingat tugas internal. Setelah pemindahan, penerima lama kehilangan akses dan notifikasi yang melekat pada generation sebelumnya tidak tampil. Penerima baru dapat membaca riwayat dan harus menggunakan generation terkini untuk mutasi. Pengingat dibatasi per kategori, memakai masa berlaku mandat, dan memiliki deduplikasi saat dua invokasi bersaing. Trigger Cron aplikasi belum aktif di staging.

Migrasi repo `0016_team_collaboration.sql` dan `0017_staging_team_collaboration_role.sql` diuji dengan role staging dan data sintetis. Uji terfokus 6/6, regresi serial 100/100, PostgreSQL native 8/8, Playwright lokal IAM/pemindahan desktop dan mobile 8/8, typecheck, lint, serta build Office dan staging lulus. API persetujuan Team Office merupakan modul terpisah dan masih memakai D1.

## Checkpoint 19 · PORA administratif dan kepanitiaan PostgreSQL

Checkpoint kolaborasi `d8c3385` terverifikasi di GitHub. Staging lokal menjalankan rute program, event dengan katalog GIS sintetis, kepanitiaan, undangan dan penutupan event memakai PostgreSQL. Daftar program menghitung LPJ final melalui kunci workspace dan event. Migrasi `0018_pora_report_metadata.sql` menyediakan metadata serta audit LPJ, dan `0019_staging_pora_role.sql` memberi role staging akses hanya pada tiga kolom yang dibutuhkan untuk agregat LPJ. Mutasi dan PDF LPJ masih di Worker kantor D1 sampai snapshot keuangan PostgreSQL siap.

Uji terfokus 12/12, regresi serial 100/100, PostgreSQL native 8/8, Playwright PORA desktop dan mobile D1/R2 2/2, typecheck, lint, serta kedua build lulus. Pengujian memakai ID program dan event identik di dua workspace dan memverifikasi penutupan, hitungan LPJ, serta isi LPJ tetap terisolasi. Percobaan Cron Storage pertama mencatat event 49 detik setelah slot yang dipatok sehingga guard menolaknya. Jadwal awal sudah dikosongkan dan versi baseline dipulihkan sebelum retest. Retest memakai guard jendela waktu dan pengunci pada versi `f951c503-42b1-4103-8f9b-5215c34833e0`, dengan deadline 13.42 UTC dan kedua URL tetap nonaktif.

## Checkpoint 20 · Persetujuan administratif PostgreSQL

Checkpoint PORA `85f6cc1` terverifikasi di GitHub. Persetujuan administratif staging memakai PostgreSQL untuk pengajuan, replay idempotent, keputusan reviewer atau penarikan pengaju, daftar berpaginasi, audit, dan inbox. Kunci workspace menyelaraskan keputusan dengan perubahan mandat. Uji khusus memastikan pengaju tidak bisa menyetujui permintaannya, reviewer lintas workspace tidak bisa mengaksesnya, dan dua keputusan bersaing menulis satu audit keputusan. Migrasi repo `0020_administrative_approvals.sql` dan `0021_staging_approvals_role.sql` mempertahankan RLS dan hak kerja role staging.

Uji HTTP terfokus 20/20, regresi serial 101/101, PostgreSQL native 9/9, typecheck, lint dan build kedua Worker lulus. Migrasi belum diterapkan pada proyek cloud saat checkpoint ini karena retest Storage tertutup sedang berlangsung. Uji edge telah membuktikan penolakan sesi anonim, AUD salah, origin asing dan workspace asing, serta unggahan sah HTTP 201. Rangkaian terhenti pada replay akibat SQLSTATE `58000` setelah berganti koneksi dalam satu invokasi Cron. Objek uji dibersihkan, dengan metadata sintetis dipertahankan sampai reset percobaan. Retest berikutnya memakai satu koneksi dalam probe dan tetap menjalankan repository aplikasi asli.

## Checkpoint 21 · Bukti Storage edge, rollback Worker dan gerbang RLS

Checkpoint persetujuan `c8b9463` terverifikasi di GitHub. Retest menggunakan satu koneksi per rangkaian sintetis dan jendela Cron terbatas. Cron tercatat berjalan. PostgreSQL Supabase mencatat satu metadata dengan audit `uploaded` dan `downloaded` pada fixture, dan bucket privat AYN Office kembali berisi nol objek. Kontrol anonim, AUD salah, origin asing dan lintas workspace terbukti pada retest edge sebelumnya. Rollback paksa transaksi metadata dan pembersihan objek kompensasi dibuktikan pada tes HTTP lokal. Log edge yang dihimpun terpisah belum membuktikan langkah rollback paksa transaksi, jadi statusnya tetap terpisah dari rollback deployment.

Cloudflare memulihkan versi `fe8cbc34-5f09-4f9b-a13e-5065988faccf` melalui deployment `6f0d3508-955b-4e6f-9cf3-d9c612ce4e42`. Pemeriksaan versi aktif memastikan Secret tetap ada, variabel probe absen dan observability nonaktif. Cron kosong, hostname dan preview nonaktif, dan GET anonim 404. Pembersihan SQL permanen fixture dibatalkan oleh konektor. Dua workspace sintetis, satu metadata dan audit tetap tersimpan untuk pemeriksaan. Pemeriksaan akhir mengonfirmasi nol mandat aktif, nol sesi aktif, dan nol objek Storage. Tidak ada workspace selain dua fixture pada pemeriksaan Supabase.

[SQL lengkap latihan pembersihan](../tests/postgres/rehearse-staging-storage-cleanup.sql) memeriksa nama dua workspace sintetis dan kondisi bucket sebelum menyentuh baris fixture. Seluruh operasi berada dalam transaksi yang berakhir dengan `ROLLBACK`. Latihan lokal membuktikan dua workspace, satu sesi, satu tugas, satu lampiran dan satu baris audit tetap utuh sesudah rollback. SQL latihan ini tidak dijalankan pada proyek Supabase.

Migrasi skema cloud yang diterapkan adalah `0014_team_core.sql`, `0016_team_collaboration.sql`, `0018_pora_report_metadata.sql`, dan `0020_administrative_approvals.sql`. Auto-review menolak `0015_staging_team_core_role.sql` karena kebijakan write memakai `USING/WITH CHECK true` dan bergantung pada filter workspace Worker. Jangan menerapkan `0015`, `0017`, `0019`, atau `0021` sebelum RLS yang membatasi workspace dan tindakan fixture diterapkan serta diuji. Pemeriksaan cloud memastikan role `ayn_app_staging` tidak bisa menulis transfer atau persetujuan baru, dan tidak bisa membaca isi LPJ. Worker aktif tetap pada komposisi pra-Team/PORA. Source, build dan tes modul PostgreSQL tersedia lokal dengan konfigurasi role simulasi.

Uji edge guard dan staging lokal setelah perubahan terakhir lulus 3/3 serta typecheck dan lint lulus. Regresi terakhir 101/101, PostgreSQL native 9/9, Playwright Team/IAM 8/8 dan PORA 2/2 pada simulator D1/R2.

## Checkpoint 22 · RLS workspace dan mandat

Baseline D1/R2 dibekukan sebagai rollback. Modul staging sekarang membawa subjek Access, sesi, dan mandat ke transaksi PostgreSQL. PostgreSQL memverifikasi digest token sesi, masa aktif sesi, dan mandat. Scope lokal hilang saat commit atau rollback. Team Office, lampiran, PORA, dan persetujuan memakai kebijakan berdasarkan scope, grant kolom, serta trigger audit tanpa grant tulis langsung ke tabel audit. Kompensasi bucket mempertahankan objek ketika pergantian mandat membuat hasil commit tidak dapat dibuktikan.

Baseline Supabase menerima migrasi skema hingga `0020` saja. `0015`, `0017`, `0019`, dan `0021` disimpan dalam `database/postgres/held-superseded` dan digantikan oleh `0022`–`0025`. Aktivasi cloud memerlukan persetujuan konektor atas empat migrasi kebijakan baru dan verifikasi role setelah apply. Tidak perlu Secret baru atau perubahan paket untuk konfigurasi staging yang ada. Cron produksi dan URLs tetap tertutup. Asumsi batas keamanan adalah Worker dan kredensial database IAM tetap dipercaya. Uji SQL membuktikan penolakan baris di luar konteks yang sah.

Regresi serial 101/101, PostgreSQL native 10/10, typecheck, lint, build Office dan build staging lulus. Uji native memakai role staging, satu identitas dengan dua mandat, dan query tanpa filter workspace. Uji menolak token berupa digest sesi, tulis lintas workspace dan penulisan audit langsung, serta memastikan scope hilang usai commit dan rollback.

`d762cdf` terverifikasi di GitHub. Supabase menerapkan `0022`–`0025` dalam satu transaksi sebagai `ayn_0022_0025_staging_request_scoped_roles`. Verifikasi cloud menemukan 17 kebijakan scoped, dua pembatas baca PORA, role tanpa BYPASSRLS, dan penolakan grant audit langsung serta isi LPJ. Worker staging aktif pada versi `a174ba03-a13b-403a-aafd-57855c3682b3` (deployment `2069f877-dd16-4bb1-82fb-77cf1e5e331e`) dengan Secret Storage diwariskan. Hostname, preview dan Cron tetap nonaktif. GET anonim mengembalikan 404. UAT Access terautentikasi belum dijalankan. Rollback aplikasi tetap D1/R2.

## Checkpoint 23 · Buku kas, RAB dan snapshot LPJ

PostgreSQL staging menangani buku kas, RAB, pengesahan LPJ, snapshot realisasi dan ekspor CSV/PDF. RLS memeriksa workspace dan mandat. Pengaju dan penyetuju memakai identitas berbeda. Snapshot terkunci saat pengesahan dan laporan pengguna selain pimpinan tidak memuat angka keuangan. Uji lokal membuktikan replay, isolasi dengan ID event identik, rekonsiliasi sesudah pengesahan, serta audit ekspor.

Supabase staging menerapkan `0026`–`0028` secara atomik sebagai `ayn_0026_0028_finance_and_pora_snapshot`. Pemeriksaan menemukan sembilan kebijakan keuangan terkait, grant tulis terbatas, nol baris kas/RAB/snapshot dan penolakan grant untuk memutasi snapshot atau menulis audit keputusan secara langsung. Worker staging berada pada versi `eae13e86-557e-4f56-809c-50e50deb743b` (deployment `89f1b011-87e5-4f99-b76e-daa6bf5cdd1e`). Versi rollback Worker `a174ba03-a13b-403a-aafd-57855c3682b3`. Secret Storage diwariskan. Hostname dan preview nonaktif, Cron kosong, GET anonim 404, dan UAT Access masih tertunda. D1/R2 tetap baseline rollback.

Uji staging HTTP lokal 2/2, regresi serial 101/101, PostgreSQL native 10/10, Playwright desktop dan mobile Finance/PORA pada baseline rollback 4/4, typecheck, lint dan kedua build lulus.

## Checkpoint 24 · Reimbursement dan bukti transaksi privat

Pengajuan dan pembayaran reimbursement memakai PostgreSQL. RLS membatasi PA ke klaim miliknya, dan buku kas mencatat realisasi setelah pembayaran direkonsiliasi. Bukti memakai Supabase Storage privat dengan validasi file, pengecekan digest, audit unduhan, dan kompensasi jika transaksi metadata gagal. Uji HTTP lokal membuktikan replay, penolakan lintas workspace sebelum akses bucket, rollback metadata beserta pembersihan objek, dan snapshot LPJ yang tetap utuh setelah pembayaran.

Supabase menerapkan `0029`–`0030` sebagai `ayn_0029_0030_reimbursements_and_proofs`. Verifikasi menemukan lima kebijakan scoped, bucket privat, nol bukti, dan role staging tanpa grant untuk mengubah atau menghapus bukti. Worker staging aktif pada versi `f58864c7-cbe1-4534-800b-b6d9dae9cf61` (deployment `bef22c8d-7a58-4663-9717-7c4f7e5fe1b0`). Versi rollback Worker `eae13e86-557e-4f56-809c-50e50deb743b`. Hostname dan preview nonaktif, Cron kosong. Aplikasi Access berisi satu kebijakan Allow berbasis email. UAT terautentikasi dan verifikasi MFA masih tertunda. Baseline D1/R2 tetap tersedia.

Uji terfokus PostgreSQL staging 2/2 dan baseline Finance 1/1, PostgreSQL native 10/10, typecheck, lint serta kedua build lulus.

## V0.9 · Latihan paritas lampiran privat

Branch finalisasi terpisah dibangun dari checkpoint Codex `a6804df` tanpa merge. Pemeriksa lokal membandingkan identitas dan metadata lampiran Team serta bukti Finance antara dua snapshot, lalu memverifikasi ukuran dan SHA-256 byte pada masing-masing sisi. Data yang hilang, orphan, berubah, duplikat dan snapshot kosong tidak dianggap lulus. Semua 11 tes sintetis lulus dengan `node --test tests/postgres/private-asset-parity.test.mjs`. Belum dijalankan terhadap staging. Lihat [prosedur latihan](../database/postgres/PRIVATE_ASSET_REHEARSAL.md).

## V0.9 · Register surat PostgreSQL

Register surat, disposisi PA dan pengarsipan dipindahkan ke runtime staging PostgreSQL melalui `0031_secretariat_letters.sql`. Kontrak HTTP dipakai bersama jalur D1 yang tetap menjadi rollback. SQL membatasi akses ke workspace dan mandat pimpinan/PA aktif, menyimpan audit atomik, serta tidak memberi role staging akses tulis langsung ke audit. Dokumen, versi, arsip privat, dan lampiran Sekretariat tetap belum dipindahkan pada checkpoint ini.

Uji HTTP PostgreSQL 2/2 dan regresi D1 Sekretariat 1/1 lulus. Cakupan meliputi replay, konflik versi, disposisi, pengarsipan, origin asing, isolasi lintas workspace, dan histori audit. Pemeriksa paritas 11/11, typecheck, lint, build Office dan build Worker staging dengan binding sintetis lulus. Migrasi hanya dijalankan di PostgreSQL lokal sintetis; Supabase, Worker cloud, `main`, dan branch Codex tidak diubah.

## V0.9 · Versi dokumen dan ekspor PDF PostgreSQL

Migrasi `0032_secretariat_documents.sql` dan runtime staging lokal kini menangani dokumen/template append-only, salinan versi template yang dipilih, perubahan draf, finalisasi oleh pimpinan, sejarah versi, dan ekspor PDF dengan pencatatan audit sesudah pemeriksaan ulang akses. Kebijakan RLS membatasi workspace dan dokumen rahasia; role staging tidak dapat mengubah versi lama atau membaca tabel audit ekspor. Lampiran biner Sekretariat dan LPJ belum dipindahkan.

Uji HTTP PostgreSQL lokal 2/2, regresi D1 Sekretariat 1/1, typecheck, lint, build Office dan build Worker staging lulus. Uji memverifikasi versi template, replay, larangan menyalin versi rahasia, finalisasi PA ditolak, dokumen final read-only, akses lintas workspace ditolak, dan PDF dengan satu audit. Tidak ada klaim uji staging live atau deployment.

## V0.9 · Lampiran arsip privat Sekretariat dan LPJ

`0033_archive_attachments.sql` menambahkan metadata dan audit akses berbasis RLS. Worker staging lokal memeriksa mandate aktif, workspace, versi dan status dokumen/LPJ sebelum memanggil adapter Supabase Storage. Lampiran versi draf tetap bisa dibaca pada versi final yang berwenang, tetapi versi final menolak unggahan baru. Unduhan memeriksa ukuran dan SHA-256, lalu memeriksa ulang akses saat menulis audit. Unggah ulang yang sama idempoten. Jika transaksi metadata gagal dan ketiadaan referensi dapat dibuktikan, byte baru dibersihkan; jika hasil commit atau cakupan tidak dapat dipastikan, objek dipertahankan untuk rekonsiliasi.

Uji HTTP PostgreSQL 2/2, regresi D1 Sekretariat dan PORA 9/9, pemeriksa paritas 12/12, typecheck, lint dan build Office/Worker staging lulus. Uji memakai Storage sintetis dan membuktikan rollback objek tanpa sisa, penolakan lintas workspace sebelum Storage, penolakan byte rusak, serta akses versi final. Pemeriksa paritas kini memasukkan kedua jenis arsip dan menolak perbedaan versi. Supabase dan Worker live tidak diubah. Latihan impor penuh dan rollback staging belum dijalankan.

## V0.9 · Kandidat rilis gabungan tanpa merge

CMS V0.6, commerce sintetis, demo lokal V0.7, dan Office/PWA V0.8 dibawa dari checkpoint `e91be1f` sebagai perubahan biasa pada branch finalisasi. Office D1/R2 tetap kompatibel dan entrypoint staging PostgreSQL tetap independen. Modul yang belum memakai PostgreSQL tidak beralih diam-diam ke D1: entrypoint staging masih menolak rute yang belum dipindahkan. Worker web publik tetap terisolasi tanpa binding penyimpanan privat.

Uji terarah Vitest 13/13, Playwright 20/20 pada Chromium desktop dan emulasi mobile, typecheck, lint, serta build Office, PostgreSQL staging dan web demo publik lulus. Budget gzip awal 101.039 byte JS dan 4.915 byte CSS; kode workspace dimuat terpisah. Pengujian browser memakai runtime D1/R2 lokal dengan fixture sintetis, bukan staging atau perangkat nyata.

## V0.9 · CMS editorial PostgreSQL

Port `0034_cms_editorial.sql` menambahkan histori revisi append-only, status pengajuan dan keputusan, plus audit ekspor sintetis. RLS memisahkan workspace, SQL membatasi transisi sesuai mandat dan penulis asal, dan owner berbeda identitas menyetujui revisi. Snapshot memakai allowlist yang sama, hanya tersedia bila `ENABLE_DEMO` dipilih secara eksplisit di mode development; persetujuan tidak memublikasikan situs, dan versi lama atau stale tetap ditolak. Jalur D1 memakai kontrak route yang sama.

Uji terarah 3/3 lulus pada runtime PostgreSQL sintetis dan baseline CMS D1, termasuk revisi, replay, slug konflik, persetujuan diri ditolak, lintas workspace, audit ekspor, dan export gate. Typecheck, lint, dan build staging dengan binding sintetis lulus. Tidak ada apply migrasi maupun deployment di cloud.

## V0.9 · Perdagangan demo PostgreSQL

`0035_commerce_demo.sql` menyediakan gift card, pesanan, dan pemakaian kredit sintetis. Endpoint hanya tersedia pada mode development dengan `ENABLE_DEMO=true`. RLS membatasi workspace dan penerbitan gift card untuk pimpinan; role staging tidak dapat mengubah saldo langsung. PostgreSQL memvalidasi item dan total dari katalog demo, lalu mendebit saldo dengan satu update bersyarat setelah insert pesanan baru. Retry tidak mendebit ulang; pesanan dan debit rollback bersama. Tidak ada pembayaran, uang, voucher asli, atau integrasi eksternal.

Uji HTTP terarah 3/3 (PostgreSQL dan baseline D1), typecheck, lint, dan build PostgreSQL staging lulus. Uji terfokus PostgreSQL 17.12 dengan dua koneksi independen membuktikan transaksi kedua benar-benar menunggu kunci saldo, mendapat konflik setelah transaksi pertama commit, lalu replay saldo tetap 10 dari 50 kredit. Rollback paksa tidak meninggalkan pesanan dan saldo tetap 50. Harness native menerima Unix socket privat atau `AYN_TEST_PG_HOST=127.0.0.1` khusus klaster uji terisolasi. Tidak ada apply SQL ke cloud atau deployment. Saat latihan impor commerce, terbitkan saldo awal dahulu, muat pesanan sintetis, lalu cocokkan saldo dengan kredit awal dikurangi total pesanan valid per gift.

## V0.9 · Antrean Push PostgreSQL

`0036_push_queue.sql` dan Worker staging lokal menyimpan preferensi, perangkat per sesi, langganan browser dan antrean PostgreSQL. Pemroses menggunakan binding `AYN_PUSH_HYPERDRIVE` terpisah, role `ayn_staging_push_runner` tanpa login/BYPASSRLS, klaim terbatas `SKIP LOCKED`, retry berbatas, jam tenang, dan pemeriksaan eligibility sebelum pengiriman serta sebelum membuka notifikasi. Role HTTP tidak dapat membaca antrean maupun kunci langganan. Browser transport tetap opt-in; konfigurasi build staging hanya menyiapkan simulasi dan tidak mengaktifkan provider atau Cron.

Uji HTTP dan regresi D1 terkait 5/5, typecheck, lint, dan build staging lulus. Satu uji PostgreSQL 17.12 dengan dua koneksi membuktikan satu klaim saat dua worker bersaing, jam tenang, pencabutan sesi, dan pembatasan role. Penerimaan 202 hanya fixture lokal. Tidak ada pengiriman perangkat nyata, apply SQL cloud, atau deployment.

## V0.9 · Latihan impor dan rollback sintetis

`node database/postgres/rehearse-v09.mjs` membangun D1/SQLite fixture baru dan target PostgreSQL lokal terisolasi, lalu membandingkan semua kolom pada 13 tabel dalam cakupan dan ukuran/SHA-256 tiga objek privat (Team, Finance, dokumen Sekretariat). Saldo gift setelah impor cocok: 50 dikurangi 40 menjadi 10 kredit. Kegagalan paksa membatalkan semua baris target dan membersihkan salinan objek; percobaan kedua berhasil tanpa mengubah sumber. Sesi lama, token Google, perangkat Push, langganan dan antrean tidak dipindahkan; diperlukan login dan opt-in baru.

Gerbang ini merupakan latihan terarah, bukan bukti paritas seluruh data: histori audit lama, lampiran LPJ, data Google/Cron, dan variasi status Finance belum direkonsiliasi. Trigger `guard_finance_proof_upload` menolak impor metadata tanpa scope yang sah; fixture hanya menguji reimbursement tertunda dengan sesi sintetis temporer target. Bukti lama pada entri sudah direkonsiliasi memerlukan jalur impor historis yang diaudit terpisah, tanpa membuka izin runtime. Jangan menerapkan skenario ini ke data nyata atau cutover.

## V0.9 · Pemeriksaan staging privat

Build Office same-origin kini tersedia dengan `AYN_OFFICE_TARGET=postgres-staging pnpm build`; Worker memeriksa Access sebelum menyajikan aset. Build staging UI+API, API-only, baseline Office, budget aset, typecheck, lint dan uji gating aset lokal lulus. Konfigurasi tetap menutup workers.dev, preview dan Cron. [Laporan staging](STAGING_V09_READINESS.md) memisahkan bukti lokal dari pemeriksaan cloud hanya baca.

**Staging cloud belum siap UAT:** deployment masih pada versi sebelumnya, Supabase sampai `0030`, domain Worker/Cron belum aktif, binding runner belum tersedia. Login Cloudflare Access/MFA pada kandidat, Google nyata, dan pengiriman Push perangkat belum dapat dibuktikan. Tidak ada penerapan cloud pada checkpoint ini.

## V0.9 · Kandidat staging terpasang, gerbang MFA tertahan

Kandidat `3256302` dibangun dan dideploy hanya ke Worker privat `ayn-office-postgres-staging`, versi `3d82e5a4-a52d-4089-b684-16fd5a84042e`, deployment `7a46fa60-3521-4097-829a-bab200bcab12` pada 100%. Versi rollback `f58864c7-cbe1-4534-800b-b6d9dae9cf61`. Worker mewarisi Secret Storage versi lama tanpa membaca nilainya, memakai `ASSETS`, Hyperdrive API ke Supabase dan Hyperdrive Push terpisah tanpa cache. Rute workers.dev dan preview tetap nonaktif, Cron kosong, dan permintaan anonim health mengembalikan 404 selama tertutup. Ini bukan verifikasi login atau runtime melalui edge.

Supabase Free AYN Office menerapkan `0031–0036` dalam satu transaksi. Empat belas tabel baru memiliki RLS, runner hanya anggota role pemroses dan bukan role API, bucket `ayn-office-private` privat dengan nol objek. Tidak ada data bisnis asli, konfigurasi production, perubahan Rekhastha, merge, atau layanan berbayar yang diaktifkan.

Aplikasi Access staging sudah hanya mengizinkan satu pemilik. Independent MFA di organisasi Cloudflare belum dikonfigurasi; tidak diubah karena izin terbatas pada staging. Gerbang bersama ini memerlukan pemilik mengizinkan authenticator TOTP tanpa memberlakukan MFA ke seluruh aplikasi. Baru setelah itu set MFA wajib pada aplikasi staging, buktikan login, UI/API dari akun yang diizinkan, dan lakukan smoke PostgreSQL/Storage memakai data sintetis. Jangan buka URL sebelum kebijakan staging diperiksa ulang. [Laporan staging](STAGING_V09_READINESS.md) mencatat langkah dan batasan.

## V0.9 · URL staging privat dibuka untuk UAT

TOTP diaktifkan organisasi oleh pemilik tanpa penerapan global. Cloudflare Access mewajibkan TOTP hanya pada `AYN Office PostgreSQL Staging` setiap login Access, tanpa mengubah AUD dan dengan satu kebijakan Allow khusus pemilik. URL [staging privat](https://ayn-office-postgres-staging.adityaluthfifatih.workers.dev/) aktif; preview nonaktif dan Cron kosong. Permintaan anonim ke `/`, `/api/v1/health`, `/manifest.webmanifest`, dan `/sw.js` menerima redirect 302 ke Cloudflare Access, bukan aset atau respons API.

Workspace `AYN Office UAT Synthetic` dan satu undangan owner terikat alamat Access yang sudah diizinkan disiapkan untuk UAT. Token hanya disimpan sebagai hash di Supabase dan dikirim ke pemilik secara privat, tidak di GitHub. Undangan berlaku 24 jam, mandat uji berlaku sampai 26 Desember 2026 sekitar 22.28 WIB. Tidak ada klaim login/TOTP pengguna, UI/API terautentikasi, atau byte Storage/Push live sudah lulus. Deployment staging tetap `7a46fa60`, tidak ada deployment production, perubahan layanan berbayar, atau merge.

## V0.9 · Pemulihan pendaftaran MFA staging

Login UAT terhenti karena organisasi belum memiliki Access App Launcher. App Launcher diaktifkan dengan satu kebijakan Allow yang terikat identitas pemilik dan IdP Cloudflare yang sudah ada. Kebijakan Access staging, audience dan TOTP wajib tidak berubah. Link `/AddMfaDevice` kini mencapai halaman App Launcher tanpa pesan belum diaktifkan. Jika masuk ke beranda, pemilik dapat memilih Account → MFA devices → Add an MFA device. Verifikasi setelah pendaftaran, redirect terautentikasi, dan dashboard menunggu sesi pemilik. Tidak ada deployment ulang atau perubahan database.

## V0.9 · Layar masuk mobile disederhanakan

Layar sebelum login memakai kartu ringkas dengan satu tombol `Masuk` atau `Terima undangan` yang terlihat tanpa gulir di 320 px. Bantuan untuk pengguna tanpa mandat dapat dibuka bila diperlukan. Pemeriksa koneksi hanya terlihat sebelum login bila ada gangguan; panduan pemasangan tersedia setelah masuk, dengan listener browser dipasang sejak halaman awal agar prompt tidak hilang. Konten dashboard, alur otorisasi, Worker backend dan database tidak diubah.

Playwright 24/24 pada Chromium desktop dan emulasi HP, termasuk penerimaan undangan sintetis, percobaan ulang koneksi, fokus keyboard, CMS, dan prompt PWA. Typecheck, lint terarah, build staging dan budget aset awal lulus (101.326 byte JS gzip, 5.295 byte CSS gzip). Bukan uji browser perangkat nyata setelah deploy.

Kandidat tampilan ini (`3e4814e`) dideploy 100% ke staging privat, versi `236245d3-c753-459d-8617-022bbeaffc4c`, deployment `86188d80-172a-4df1-a491-2b0f856fc29b`. Rollback: `3d82e5a4-a52d-4089-b684-16fd5a84042e`. Kebijakan satu pemilik, TOTP, staging URL, database, preview nonaktif, dan Cron kosong dipertahankan. Tidak ada perubahan production, `main`, atau branch Codex.

## V0.9 · Dashboard mobile beranda dan modul terpisah

Ruang kerja menampilkan Harian, Operasional, dan Pengelolaan. Membuka satu modul menyembunyikan modul lain, tanpa membuang draf atau state di halaman. Navigasi keyboard, browser Back, dan tautan dari notifikasi tetap didukung; fragmen Push tidak mengubah halaman sebelum lolos pemeriksaan yang sudah ada. Akun dan pemasangan dipindahkan ke panel ringkas. Tidak ada perubahan otorisasi server, data, atau skema.

Playwright desktop/emulasi HP: 23/24 pada run pertama; satu tes Push desktop sempat gagal karena berpindah halaman sebelum tag ditolak, diperbaiki dan tes Push 2/2 lulus saat diulang. Build staging, typecheck, lint terarah, dan budget gzip awal (101.146 byte JS, 5.974 byte CSS) lulus. Tampilan 375 px diperiksa dengan fixture sintetis lokal.

Dashboard `5646701` dideploy 100% ke staging privat sebagai versi `d14e56ff-28f2-4a8b-9006-fa79a3e58938` (deployment `15df3201-ec91-4f12-af1a-4aa752463f32`). Rollback ke `236245d3-c753-459d-8617-022bbeaffc4c`. Access/MFA satu pemilik, preview tertutup, Cron kosong, serta database tetap sama. UAT setelah login pada versi ini menunggu pengguna.

## Pekerjaan berikutnya

1. Lengkapi paritas histori dan status yang belum tercakup sebelum cutover; latihan impor terarah dengan fixture sintetis sudah lulus. Pertahankan D1/R2 sebagai rollback.
2. Pemilik membuka URL privat, menyelesaikan Access + TOTP, lalu menerima undangan workspace sintetis. Jalankan UAT terautentikasi sebelum mengaktifkan Cron; rollback Worker dan penutupan hostname tetap tersedia.
3. Sebelum menyatakan V1 siap rilis, buktikan UAT Cloudflare Access dan MFA dalam staging tertutup; verifikasi Google OAuth/Calendar, PWA dan Web Push di Android/iPhone sungguhan. Tidak ada cutover atau deployment production tanpa izin pemilik.


## V1 · Integrasi Modern Office Native dan latihan UAT

Cabang V1 memindahkan ringkasan ke API, menambahkan navigasi HP/sidebar,
tema terang/gelap dan WebP Adiyoga Nusjirwan asli. PNG launcher menggunakan
artwork yang sama pada kanvas ikon; file WebP sumber tidak diubah. Kalender,
formulir, izin server, dan alur domain tetap memakai kontrak modul yang ada.
Peta Agenda memakai katalog geografis sintetis yang sama dengan PORA; tidak
ada geocoding eksternal, rute nyata, atau perubahan skema GIS.

Jalur Google Cron PostgreSQL memakai antrean lama dengan batas empat job,
dengan opt-in eksplisit. Push tetap memakai runner terpisah; aktifkan provider
hanya untuk UAT yang disepakati. Build production tanpa rute memakai mode
production dan PostgreSQL, tanpa demo, Storage, Google, Push, atau Cron.
Tidak ada deployment production. Cakupan attachment/pengiriman production
dan identitas uji merupakan gerbang terbuka, bukan fitur lulus.

Latihan histori hanya data sintetis: 24 tabel dan empat objek. Scope baru
mencakup bukti penggantian biaya yang direkonsiliasi, lampiran LPJ, snapshot
kas dan audit terpilih. Seed UAT tidak menyentuh identitas atau konfigurasi;
di staging, latihan transaksi rollback mengembalikan nol agenda fixture.
Lihat gerbang rilis untuk cek yang masih harus dibuktikan di perangkat fisik,
setelah login, dan sebelum cutover resmi.

### Bukti regresi kandidat UAT

- Regresi otomatis: Vitest 120 skenario terverifikasi (116 lulus pada run
  gabungan; empat timeout 5 detik lulus saat hanya tiga berkas yang tertunda
  dijalankan ulang dengan batas 30 detik). PostgreSQL 17.12 lokal 12/12,
  termasuk konkurensi dan rollback. Unit fixture/paritas lampiran 15/15.
- Regresi browser desktop dan emulasi ponsel: 48/50 pada run menyeluruh.
  Dua pengujian desktop menunggu kontrol yang kini berada di modul lain;
  fixture diarahkan ke modul yang tepat dan kedua pengujian ulang lulus.
  Skenario Google Calendar pada kedua profil memakai provider tiruan.
- Seed sintetis staging dijalankan setelah uji transaksi rollback tanpa row
  tersisa. Setelah commit, dua agenda dan dua event PORA fixture terkonfirmasi
  pada workspace sintetis. Tidak dibuat akun, mandat, kredensial, atau objek
  Storage; bagian lintas peran memerlukan identitas uji kedua.

### Deployment kandidat UAT V1 · 19 Desember 2026 WIB

- [Staging privat](https://ayn-office-postgres-staging.adityaluthfifatih.workers.dev/)
  aktif pada commit `6284e88391b7efa683ea019ae1cbda2bbe95d80b`, versi Worker
  `cfb3a44a-fce8-415a-bb69-dd21e039bc46` (100%), deployment
  `ca9d31d9-2554-4418-be1b-cb2974f45019`. Versi rollback:
  `d14e56ff-28f2-4a8b-9006-fa79a3e58938`; perpindahan rollback belum dijalankan.
- Kebijakan tetap satu pemilik dan TOTP wajib, URL preview nonaktif dan
  Cron kosong. Root, health API, manifest, service worker dan gambar logo
  asli masing-masing mengarah ke Access (302) tanpa sesi. Worker memakai
  PostgreSQL dan Supabase Storage privat seperti baseline, dengan Hyperdrive
  Push terpisah dan provider sungguhan nonaktif.
- Build staging dan anggaran frontend lulus: JS awal 101.396 byte gzip
  dan CSS awal 5.613 byte gzip; dashboard dan MapLibre tetap dimuat
  terpisah. Pemeriksaan checklist mode gelap lulus setelah penyesuaian warna.
- Staging tersedia untuk UAT pemilik menggunakan Access dan MFA yang sudah
  ada. Login pada kandidat ini, Storage autentik, skenario lintas identitas,
  provider nyata dan PWA pada perangkat fisik belum diverifikasi. Jangan
  menandai siap production. Lihat [gerbang V1](V1_RELEASE_GATE.md).

### Uji rollback cloud dan baseline Storage · 19 Desember 2026 WIB

- Hanya Worker staging: portal Cloudflare mengonfirmasi pindah 100% ke versi
  `d14e56ff-28f2-4a8b-9006-fa79a3e58938` pada deployment
  `8af3913b-c4c2-4804-8b35-e531d8e6e9d9`, lalu mengembalikan versi UAT
  `cfb3a44a-fce8-415a-bb69-dd21e039bc46` 100% pada
  `5e1e0729-28b2-4dad-a74f-37013c539326`. Tidak ada simulasi rollback
  database, perubahan kebijakan Access, URL preview, atau Cron. GET health
  anonim setelah dipulihkan tetap 302 ke Access tim.
- Pemeriksaan Supabase staging hanya metadata: satu bucket
  `ayn-office-private` terkonfirmasi tidak publik, RLS tabel objek aktif,
  nol objek, dan nol lampiran pada dokumen UAT yang dipilih sebelum tes.
  Tidak ada isi berkas yang dibaca. Ini bukan verifikasi upload/download
  cloud setelah MFA.
- Langkah yang benar-benar membutuhkan pemilik dikonsolidasikan di
  [satu checklist UAT](V1_OWNER_UAT.md). Berkas fixture teks 55 byte tulen
  untuk tes dapat diunduh dari percakapan. Google, Web Push dan Cron belum
  diaktifkan. Tidak ada merge atau deployment production.

### Kontrol unggah dan rekonsiliasi tambahan (lokal)

- Inventaris histori sekarang menguji 32 tabel dan lima objek; dua LPJ
  lintas event menjaga saldo historis saat biaya lain direkonsiliasi
  belakangan. Audit/komentar/notifikasi Team Office dicocokkan dengan
  trigger target. Empat uji guard timeline lulus. Masih tersisa 26 tabel
  histori PostgreSQL; tidak ada replay data sungguhan.
- Adapter penerimaan lampiran production menolak penulisan tanpa reservasi
  dan verdict pemindaian yang cocok dengan byte. Cleanup inline tidak
  boleh menghapus byte saat hasil komit belum pasti. Lima uji adapter
  serta typecheck dan lint terarah lulus. Proposal kuota/provenance lulus
  dua uji PGlite dan uji native PostgreSQL dengan 20 koneksi per skenario;
  tidak ada migrasi/ACL live. Scanner nyata, ACL runtime, rekonsiliasi,
  retensi dan kontrol unduh masih gerbang sebelum membuka production.
- [Query bukti Storage UAT](../tests/postgres/staging-v1-storage-evidence.sql)
  diuji baca-saja di staging. Nilai awal untuk file fixture: nol metadata
  aplikasi, nol objek privat terkait dan nol audit unduh. Ini bukan
  kegagalan Storage; uji byte setelah login masih menunggu pemilik.


### V1 · Jalur kerja Codex dan gerbang backend lokal

- Baseline Codex frontend `feat/v1-premium-ui` dipisahkan pada `1d6386c`.
  Dot melanjutkan kandidat backend tanpa perubahan UI, API publik, autentikasi,
  konfigurasi Cloudflare/Supabase, migrasi live, merge, atau deployment.
- Latihan histori lokal lulus untuk 33 tabel dan 5 objek sintetis; 25 tabel
  masih pending. Dua transfer Team Office melewati tiga generasi, termasuk
  kembali ke PA awal. Audit, komentar dan status baca tetap sama; notifikasi
  lama tidak muncul dalam kotak masuk aktif. Tiga tes perencana replay lulus.
- Adapter unduh production dan proposal SQL pembuktian referensi lulus lima
  tes unit, satu uji PGlite memakai migrasi aplikasi, serta typecheck terarah.
  Lima tes adapter unggah terkait juga lulus. Jalur unduh tetap tidak terpasang;
  scanner, kebijakan retensi, audit atomik, dan grant runtime belum aktif.
- Setelah persetujuan tampilan Codex, integrasikan hasilnya hanya ke kandidat
  terlebih dahulu, lalu jalankan regresi final. Ikuti [gerbang V1](V1_RELEASE_GATE.md)
  dan [checklist pemilik](V1_OWNER_UAT.md) untuk item yang belum bisa ditutup.

### V1 · Riwayat persetujuan, rollback skema, dan pembaruan PWA

- Latihan histori lokal meningkat menjadi 36 tabel, lima objek cocok dan
  22 tabel tertunda. Tiga tabel persetujuan mencakup persetujuan, penolakan,
  penarikan, audit keputusan dan enam notifikasi dengan dua status sudah
  dibaca. Tes perencana persetujuan 3/3 dan transfer 3/3 lulus.
- Uji PGlite rollback skema 1/1 lulus: operasi lama sesudah 0031–0036 tetap
  berfungsi, transaksi gagal dan auditnya dibatalkan, perubahan yang sudah
  dikomit tetap ada, dan peran runner terpisah. Ini bukan pemulihan cloud.
- Chromium 1/1 lulus untuk pembaruan service worker dan pencegahan data
  privat offline. Tidak ada perubahan runtime/browser UI. Android dan
  iPhone fisik, Google Calendar dan Push nyata, serta byte Storage staging
  tetap menunggu langkah pada checklist UAT. Tidak ada deploy atau perubahan cloud.

### V1 · Lokasi Agenda, riwayat anggaran, dan uji scanner offline

- [Kontrak GIS Agenda](GIS_AGENDA_CATALOG.md): ID titik katalog opsional
  persisten, terscope workspace, divalidasi sumber katalog, dan konsisten
  pada retry. Tidak ada koordinat/alamat yang dikirim ke penyedia eksternal
  oleh fitur ini. SQLite/PGlite 2/2 lulus, termasuk perubahan titik yang
  tidak mengirim ulang agenda Google. PostgreSQL 0037 dan D1 lokal 0045
  belum diterapkan live; tidak ada perubahan frontend. Codex memakai ID
  eksplisit, bukan menebak dari nama lokasi.
- Latihan histori dengan skema baru memverifikasi 39 tabel, 5 objek, dan
  rollback; 19 tabel masih tertunda. Persetujuan anggaran setelah
  finalisasi tetap tercatat tanpa mengubah snapshot LPJ sebelumnya.
  Dua tes fokus pencocokan audit anggaran lulus.
- Scanner offline ClamAV native 1.4.6 membedakan canary sintetis dan teks
  bersih, gagal tertutup pada hasil meragukan. Dua tes lulus. Belum ada
  scanner privat yang beroperasi di cloud; tidak memakai Containers berbayar.
  Proses unduh/unggah production, audit atomik dan retensi belum diaktifkan.

### V1 · Lease provider dan histori penutupan PORA

- Push PostgreSQL menolak memulai pengiriman dengan sisa lease ≤10 detik
  atau sudah habis; klaim yang tidak dikirim dikembalikan tanpa menambah
  hitungan percobaan. Satu regresi PGlite lulus dengan peran runner terbatas.
- Google memeriksa sisa lease sebelum mutasi (PG dan D1), memakai deadline
  transport 7 detik. Satu regresi PGlite lulus: 503 setelah provider tiruan
  menerima event direkonsiliasi tanpa mengirim create kedua. Bukti ini tidak
  menggantikan UAT Google, Push, atau pembuktian exactly-once live.
- Histori penutupan event, Agenda, dan CMS naik menjadi 46 tabel, lima objek, rollback lulus.
  Dua mandat event dan satu undangan dicabut; mandat event saudara tetap
  aktif. Audit semantik sama, tanpa menyalin ID fisik audit atau token.
  Masih ada 12 tabel yang belum direkonsiliasi. Agenda membandingkan
  revisi hingga dibatalkan; CMS membandingkan enam revisi, persetujuan
  dan ekspor tanpa publikasi.
- ClamAV native juga menolak ZIP terenkripsi sintetis. Jalur scanner cloud
  dan konfigurasi staging/production tetap tidak berubah.

### V1 · Inventaris histori lanjutan dan kesiapan lingkungan

- Latihan lokal memverifikasi 48 tabel dan lima objek byte/digest, dengan
  rollback. Audit unggah/unduh Team dipertahankan pada generasi asal; dua
  notifikasi pencabutan IAM dipetakan ke audit baru tanpa kehilangan status
  baca. Sepuluh tabel tersisa: enam Google, dua checklist Team, dua surat.
  Mutasi surat/checklist memakai jam DB; jangan mengganti waktu historis
  dengan jam replay atau menonaktifkan trigger demi paritas semu.
- Satu pembacaan deployment mengonfirmasi staging tetap pada versi
  `cfb3a44a-fce8-415a-bb69-dd21e039bc46`. Nama Worker production dari
  profil build belum ditemukan pada akun AYN; tidak ada provisioning.
  Lihat [runbook cutover/rollback](V1_RELEASE_RUNBOOK.md).
- Persetujuan desain Codex dan UAT perangkat/akun pemilik tetap gerbang
  produksi. Jangan memindahkan branch UI atau menguji dengan data nyata.
- Lint terarah lulus pada 27 file kode/tes yang berubah; uji browser
  PWA 1/1 dan ClamAV 2/2 juga lulus setelah penyesuaian import test.

### V1 · UAT Android fisik dan manifest privat

- Pemilik melaporkan login, unggah dan unduh berkas sintetis dapat dibuka.
  Query baca-saja menemukan satu lampiran dengan nama varian `(1)`,
  satu metadata cocok SHA-256 dan ukuran 55 byte, satu objek pada bucket
  privat, dan satu audit unduh. Tidak ada penulisan database dari Dot.
  Salinan hasil unduhan belum dikirim untuk pemeriksaan byte independen.
- Chrome Android hanya menawarkan pintasan; instalasi PWA fisik belum lulus.
  Link manifest memakai `crossorigin="use-credentials"` agar Chrome
  menyertakan sesi Access saat mengambil manifest privat. Scope, start URL,
  service worker, ikon asli, kebijakan Cloudflare dan MFA tidak diubah.
- Chromium dengan cookie sintetis mereproduksi kegagalan versi lama dan
  lulus setelah patch: manifest, scope, ikon 192/512, dan registrasi service
  worker terbaca, sedangkan seluruh rute fixture anonim tetap ditolak.
  Bukti lokal bukan pemasangan WebAPK Android atau Safari iPhone.

### Deployment hotfix manifest · staging saja

Staging saat UAT ternyata sudah beralih ke pratinjau visual Codex
`eaa5e69` (versi `61a315d6-4a21-4505-a808-164f4f87077e`);
jangan menimpanya dengan build lama. Hotfix HTML dibangun dari basis visual
itu, pada branch terpisah `fix/staging-pwa-auth`, commit `40d484b8cda027e241530ebf92c4161fb7cdb44a`.
Perbandingan build menunjukkan satu-satunya perubahan byte adalah
`assets/index.html`. JS Worker, tema, manifest, ikon dan service worker
identik dengan build baseline visual. Tes Chromium pada artefak sumber
visual lulus 1/1 (tidak membuktikan WebAPK fisik).

Aktif 100% pada Worker version `0a148d94-0dd1-4cde-906b-c2cab733f70a`
dan deployment `7b10d254-3cf1-4c36-9034-175dd7a643c5`. Access
satu pemilik dan TOTP tetap, preview dan Cron tetap nonaktif. Aset kembali
melalui pemeriksaan Worker sebelum disajikan; tidak membuka aset publik.
Tidak ada migrasi, perubahan database, perubahan branch Codex, atau production.
Versi rollback untuk hotfix ini adalah `61a315d6-4a21-4505-a808-164f4f87077e`.
Uji ulang perangkat menggunakan [checklist UAT](V1_OWNER_UAT.md); hasil
Chrome fisik belum lulus sampai pemasangan sungguhan terkonfirmasi.

### UAT Android fisik lulus · 20 Desember 2026 WIB

Pemilik mengonfirmasi instalasi PWA pada staging setelah hotfix, bukan
pintasan. Ikon layar utama membuka aplikasi standalone tanpa bilah alamat
Chrome. Ini menutup pemasangan Android untuk kandidat staging tersebut,
bukan iPhone, Push perangkat, atau regresi final kandidat terintegrasi.
Storage Android sudah lulus dan tidak diuji ulang. Tidak ada deployment.

### V1 · Lanjutan kontrol Storage dan pelestarian histori

- Proposal tinjauan objek yatim lulus PGlite 1/1: tiga domain referensi
  melindungi objek, RLS parsial menolak hasil tidak lengkap, dan prosedur
  tidak menghapus/mengubah objek. Tidak ada uji ulang Storage staging.
- Jalur arsip sintetis melindungi waktu dan versi audit surat/checklist
  (2/2) serta menyaring enam relasi Google tanpa token/provider/sync replay
  (2/2). Bukan migrasi operasional: 48 tabel teruji dan 10 masih terbuka.
- [Rencana integrasi visual](V1_VISUAL_INTEGRATION.md) mencatat cabang Codex
  yang benar, konflik manifest/dokumen dan sambungan GIS. Belum ada edit
  desain, persetujuan visual, merge, atau deployment.

### V1 · Replay histori lanjutan, scanner privat, dan preflight provider

- Uji terpisah dengan migrasi SQLite dan PostgreSQL asli memverifikasi empat
  tabel Sekretariat/checklist dengan baris, timestamp dan digest cocok.
  PGlite dan PostgreSQL native 17.12 lulus; aktor yang tidak berhak dan
  digest yang diubah ditolak; rollback menghapus fixture. Tidak mengubah
  trigger/grant runtime, bukan importir umum, dan inventaris utama tetap 48.
- Dry-run enam relasi histori Google terhadap PostgreSQL lokal lulus 3/3.
  Keputusan dan audit dipertahankan sebagai bukti pasif, asosiasi lama
  tidak dibuka kembali, dan sembilan tabel runtime Google tetap kosong.
  Rekonsiliasi nyata/deduplikasi kalender lama hanya setelah otorisasi data
  dan consent. Tidak menyalin token atau memulai ulang antrean.
- [Scanner privat](PRIVATE_SCANNER_SIDECAR.md) dan transport Worker diuji
  4/4 dengan clamd native serta 2/2 untuk transport; typecheck terarah lulus.
  Belum ada host aktif Rp0 terverifikasi, binding atau rollout cloud.
- [Preflight provider](STAGING_PROVIDER_PREFLIGHT.md) lulus 3/3; memeriksa
  callback tepat, Access/TOTP, secret berdasarkan nama saja, Cron kosong,
  dan runner Push terpisah. Google/Push belum aktif. Tidak mengulang
  UAT Android/Storage, tidak mengubah UI Codex atau deployment mana pun.

### UAT PWA iPhone fisik lulus · 20 Desember 2026 WIB

Pemilik mengonfirmasi login, pemasangan PWA dan peluncuran standalone.
Android dan iPhone fisik masing-masing lulus pada jendela staging hotfix;
pembacaan deployment tidak menemukan perubahan versi (`40d484b`,
Worker `0a148d94-0dd1-4cde-906b-c2cab733f70a`, 100%).
Tidak ada pengulangan Storage atau deployment. Ini tidak mencakup Push
browser nyata, Google OAuth, persetujuan desain, atau regresi versi final.

### V1 · Jendela Web Push staging dibatasi

Guard runner dan transport mensyaratkan batas awal/akhir UTC, origin staging
kanonis, dan durasi maksimum 60 menit. Transport memeriksa lagi sesaat
sebelum mengirim dan membatasi TTL/deadline permintaan. Uji dua suite fokus
7/7 dan preflight metadata 3/3 lulus; simulasi tanpa jaringan dipertahankan.
Pembacaan konfigurasi staging hanya memeriksa nama binding: Google/Web Push
masih mati, secret provider belum dipasang, runner terpisah dan Cron kosong.
Hasil PWA Android/iPhone fisik tidak berarti Push sudah lulus pada perangkat.
Tidak ada perubahan cloud atau production dari checkpoint ini.
Typecheck terarah untuk modul runtime dan tes yang berubah juga lulus.

### V1 · Runbook release dan checklist gabungan

- [Opsi scanner Rp0](SCANNER_HOSTING_RP0.md) diperiksa: host Linux yang
  telah tersedia adalah pilihan utama; OCI A1 hanya kandidat bersyarat.
  Worker Free kekurangan RAM dan Containers memerlukan paket berbayar.
  Preflight host baca-saja lulus 2/2 tes baru, tanpa provisioning.
- [Operator Google/Push](V1_PROVIDER_OPERATOR_RUNBOOK.md) mencatat urutan
  consent, jendela maksimal satu jam, perbedaan cutoff Google/Push, dan
  tutup Cron + rollback tanpa membaca nilai secret. Belum ada aktivasi.
- [Preflight cutover histori](V1_HISTORY_CUTOVER_PREFLIGHT.md) lulus 5/5
  tes baru; membandingkan metadata sumber/restore/shadow dengan watermark
  dan digest. Bukan bukti cloud, izin migrasi, atau penulisan data nyata.
- [Dry run integrasi](V1_VISUAL_INTEGRATION.md) menemukan konflik
  `apps/office/index.html`; belum ada merge atau perubahan UI.
- [Runbook rilis](V1_RELEASE_RUNBOOK.md) dan [satu checklist pemilik](V1_OWNER_UAT.md)
  menyatukan keputusan terbuka. PWA Android/iPhone dan Storage tetap
  lulus pada staging yang diuji; tidak diulang. Tidak ada deployment.

## Finalisasi UI untuk tinjauan pemilik

Cabang `feat/v1-ui-finalization` mengintegrasikan basis backend Dot
`5354563` dengan sumber UI Codex terakhir yang dapat diverifikasi,
`da7b7d9` pada `feat/v1-premium-ui`. Laporan pekerjaan Codex sesudah
checkpoint itu menyebut tab detail Tugas dan penanda agenda sedang/akan
berlangsung, tetapi turn berhenti karena batas penggunaan. Patch lokal
dan hasil pengecekan logo akhir tidak tersedia untuk diverifikasi.
Preview ini tidak menganggap pekerjaan lokal tersebut sudah terintegrasi.

- Pertahankan struktur vertical slice Beranda, Agenda WIB, Tugas, sheet
  mobile, sidebar desktop, tema terang/gelap, dan logo sumber yang sudah
  digunakan Codex. Ejaan pada label aksesibilitas: Adiyoga Nusyirwan.
- Terapkan token dan permukaan modul yang sama pada persetujuan, PORA,
  GIS, kas/anggaran, penggantian biaya, sekretariat/dokumen, CMS/demo,
  undangan, notifikasi, dan preferensi. Tidak mengganti alur bisnis,
  aturan mandat, atau autentikasi.
- Konflik HTML mengambil tema preview Codex, tetapi tetap meminta
  manifest privat dengan `crossorigin="use-credentials"`. Titik
  Agenda memakai `locationId` eksplisit; teks venue tetap bebas dan
  tidak dapat menghidupkan kembali titik yang sengaja dilepas.
- Build, typecheck, lint terfokus dan budget lulus. JS/CSS awal gzip:
  102.633 / 6.157 byte. Aturan workspace dimuat bersama modul privat.
  Build staging sempat gagal pada import Node ESM pembatas Push lama;
  sufiks eksplisit memperbaiki resolusi tanpa mengubah perilaku.
- Browser: 18/20 pada run pertama, kemudian dua tes injeksi kegagalan
  modul lulus setelah matcher juga mengenali nama asset build. Dua ujian
  modul internal dengan penantian data peta lulus pada desktop/mobile.
  Google hanya provider tiruan. Uji PWA manifest privat Chromium lulus;
  instalasi pada perangkat fisik tetap bukti staging sebelumnya.
- [Preview aktual dan cara reproduksi](V1_UI_PREVIEW.md) menggunakan
  data sintetis. Belum mengganti staging, belum merge ke main, dan
  belum ada deployment production. Tunggu persetujuan desain/versi
  dan persetujuan production yang eksplisit setelah gerbang lain lulus.

## 2026-12-25 — Gateway lampiran pasif dipasang di staging (kode f853b12)
- Migrasi 0056 dan 0057 diterapkan ke staging (`ayn_0056_passive_archive_gateway`, `ayn_0057_passive_archive_hold_reseal`). Izin runtime diperiksa: fungsi gateway EXECUTE hanya untuk `ayn_staging_iam_agenda` (scope helper tidak), tabel `passive_archive_*` RLS aktif tanpa SELECT untuk runtime/anon/authenticated. PASS.
- Saklar per-request: binding `ENABLE_PASSIVE_ARCHIVE_GATEWAY=true` (build env `AYN_STAGING_PASSIVE_GATEWAY`). Hanya profil development; penjaga rute kini menerima https hanya bila binding aktif dan APP_MODE=development. Production tidak pernah memasang gateway. Tes: `tests/unit/passive-gateway-staging-switch.test.ts`. Unit penuh 156 lulus (satu kali gagal acak pada run pertama, run ulang bersih; berkas gagal tidak sempat diidentifikasi).
- Lampiran TXT lama (tabel `archive_attachments`) tidak muncul di daftar gateway; data uji saja, tidak ada data nyata.
- Belum dibuktikan di staging: unggah, pratinjau, legal hold, reseal lewat HP. Operator drill, IAM operator, dan verifikasi backup Storage masih kurang, jadi V1-29 tidak dinaikkan. Skor 61/85, production NO-GO.
- Worker staging v8 `c0d67530-37fb-4fda-90d4-7f58ca476b8b` (sumber f853b12), 13 binding terverifikasi, deployment `8a60d654-46da-4cb6-b918-eb2cd3c6f3bd` 100% (25 Des 2026 sore). Rollback: `951b0bf1`. Uji HP gateway: NOT TESTED sampai pemilik mencoba.

## 2026-12-25 — UAT gateway lampiran pasif di staging (Worker c0d67530, Android)
- PASS (bukti HP + database): unggah TXT lalu karantina dan tersegel; pratinjau; unduh; legal hold pasang dan lepas; foto non-TXT ditolak di UI. Audit gateway: quarantined, sealed, preview, hold, preview, release, hold, download.
- NOT TESTED: TXT > 64 KiB, reseal (tombol hanya muncul saat salinan rusak), iPhone, operator drill, IAM operator, verifikasi backup Storage.
- File uji masih berstatus legal hold. Lampiran TXT lama (tabel lama) tidak tampil di gateway. V1-29 tidak dinaikkan; skor 61/85, production NO-GO.
- 2026-12-25: verifikasi cadangan Storage (dokumentasi Supabase): cadangan DB tidak mencakup objek Storage dan paket Free tanpa cadangan harian. Rekonsiliasi SQL baca-saja bucket vs tabel gateway cocok (2 objek, 1 baris). Risiko cadangan Storage tetap terbuka; V1-29 tidak dinaikkan. 61/85, production NO-GO.

## 2026-12-25 — Rotasi kunci secret Supabase (staging)
- Kunci Storage baru dipasang sebagai secret Worker lewat `wrangler versions secret put` (versi `6945d47c-4b6f-40cb-9806-548894724d6b`, kode identik dengan v8, 13 binding terverifikasi), deployment `edb1168f-7376-4677-8d82-ff11093e77f8` 100%.
- Bukti: pratinjau (baca Storage) dan penulisan karantina (tulis Storage) berhasil dengan kunci baru pada 17.58-17.59 WIB; audit dan objek bucket cocok. Penulisan sealed dengan kunci baru belum terlihat langsung (unggahan uji diblokir `unsafe_text` sebelum segel; gateway berfungsi sesuai kebijakan).
- Kedua kunci lama dilaporkan dihapus oleh pemilik (18.01 WIB). Pernyataan pemilik; saya tidak dapat melihat daftar kunci dari sini. Rollback ke `c0d67530` tidak lagi aman karena membawa kunci lama (sudah tidak berlaku).
- Syarat rotasi untuk data nyata/production terpenuhi pada staging; production tetap NO-GO. Skor 61/85.

## 2026-12-25 — UAT iPhone V1-24 dan perbaikan kolom tanggal iOS
- iPhone (terang dan gelap): pemilih tanggal dan waktu, cincin fokus dan keyboard, lingkaran hari ini, area aman bar bawah: PASS. Temuan: kolom Mulai/Selesai di formulir Agenda baru melebar dan terpotong di tepi kanan (Safari iOS). Perbaikan CSS `0cfc139` (Worker `1f194c80-6867-4f3e-a47c-26395eace43f`, deployment `ad77aa9a-cd20-4815-98ad-d51fd80fea01`): sejajar di kedua tema pada iPhone. Catatan kecil: teks tanggal rata atas, belum di tengah vertikal dalam kolom.
- Belum: bar navigasi sistem Android pada tema terang dan gelap (catatan 20 Des: merah terang), jadi V1-24 tetap parsial. Skor 61/85, production NO-GO.

## 2026-12-25 malam — V1-24 ditutup
- Android Chrome (tab browser) terang dan gelap, 22.37 WIB: bar navigasi sistem hitam, bukan merah, tidak menutupi bottom nav. Digabung dengan UAT iPhone (terang/gelap) dan perbaikan kolom tanggal iOS, V1-24 menjadi Selesai. Skor 61,5/85 (72%). Belum diuji: PWA terpasang di layar utama (Android). Production NO-GO.

## 2026-12-26 — Tahap 1 kebersihan bukti
- Penyebab tes gagal acak: `postgres-mandate-role-change` membaca notifikasi dengan `ORDER BY id` (uuid acak); diperbaiki menjadi `ORDER BY kind` (kesalahan tes, bukan aplikasi). Terjadi 3 dari 3 run penuh sebelum perbaikan.
- Setelah perbaikan, pada ujung integrasi `9bf4b1b6` + perbaikan tes: unit penuh 159 berkas lulus, 504 tes lulus (6 berkas, 13 tes dilewati); e2e penuh Chromium desktop dan seluler berurutan: 182 lulus, 24 dilewati, 0 gagal (satu run bersih, 8,6 menit); `qa:ui-budget` lulus.
- NOT TESTED: pemeriksaan 401 dari luar jaringan (menunggu pemilik), e2e terhadap staging. V1-26 tetap parsial. 61,5/85, production NO-GO.

## 2026-12-26 — Tahap 1 (lanjutan) dan Tahap 2
- Cek dari luar: pemilik membuka alamat staging dari sesi tanpa login; halaman Cloudflare Access ("Log in to AYN Office PostgreSQL Staging") muncul. PASS untuk akses anonim ditahan di tepi Access (bukti foto pemilik, 26 Des 09.55 WIB). Bukan uji 401 dari Worker; Access menolak sebelum Worker. V1-26 tetap parsial (e2e terhadap staging belum).
- Tahap 2: alat ekspor luar-situs dan verifikasi ekspor ditambahkan (`export-passive-storage.mjs`) dengan tes; paket latihan untuk pemilik dikirim. Menunggu hasil pemilik. 61,5/85, production NO-GO.
- 2026-12-26 10.45: latihan operator di Windows tidak mengeluarkan output: pemeriksaan "dijalankan langsung" memakai `file://${argv[1]}` yang gagal untuk jalur `C:\...`. Diperbaiki dengan `pathToFileURL` pada `reconcile-passive-storage.mjs` dan `export-passive-storage.mjs`; tes Node 33/33 dan eslint lulus di Linux. Verifikasi di Windows menunggu pemilik menjalankan ulang. Tes unit tidak menangkap bug ini karena hanya jalan di Linux.
- 2026-12-26 10.50: skrip berjalan di Windows. Percobaan pertama: `reconcile` gagal "Storage list failed", `export` melaporkan 2 `missing` padahal objek ada (dilihat via SQL). Penyebab dugaan: kunci tidak berlaku untuk proyek ini (kunci dari proyek lain atau yang salah); alat menyamakan HTTP 400 dengan "hilang". Alat diperbaiki agar menampilkan kode HTTP dan hanya menganggap hilang bila 404 atau isi 400 menyebut not found/NoSuchKey.

## 2026-12-29 — QC-0: amandemen Quick Count, halaman contoh, manajemen canvasing (CV-0)

- **Branch:** `feat/gis-quick-count-trial-20261229`, dasar `3ddf16e` (head PR #75 + perbaikan tes). PR #73 ditutup pemilik pada 28 Des 21.15 WIB; PR #75 adalah jalur aktif. Belum ada PR untuk branch ini.
- **Keputusan PO (29 Des 06.29 WIB):** GIS melayani masa kampanye dan Quick Count. Lingkup, gerbang QC-0..QC-5, embargo server-side, dan aturan waktu hukum: `docs/GIS_QUICK_COUNT_SCOPE_AMENDMENT_2026-12-29.md`. Teks putusan MK dan Pasal 449 belum dibaca dari sumber primer.
- **Canvasing:** `docs/GIS_CANVASSING_MANAGEMENT_DESIGN_2026-12-29.md` dan aturan murni `apps/office/src/gis-canvassing.ts` (11 tes). Unit agregat per RW, tanpa data pribadi. Tidak ada migrasi, rute, atau flag.
- **Halaman contoh:** `apps/office/gis-uji/index.html`, dibangun mandiri dengan `vite.gis-uji.config.ts` (`pnpm exec vite build -c vite.gis-uji.config.ts` dari `apps/office`, keluaran `dist/gis-uji`). Salin isi `dist/gis-uji` ke folder aset paket upload agar tayang di `/gis-uji/index.html`; tanpa menyalin, halaman tidak ada. Leaflet dibundel dari npm; tidak ada skrip luar. Data sintetis; `dapil.json` tanpa sumber.
- **Perbaikan:** indeks "kesiapan operasional" tidak lagi mencampur suara elektoral; tab "Capaian Elektoral" dihapus dari mode kampanye.
- **Bukti:** typecheck, lint, vitest penuh, dan uji Chromium manual (ubah status RW, tolak lompatan, mundur wajib catatan, bertahan setelah muat ulang).
- **Belum:** deploy kandidat PR #75 ke staging; paket upload baru; persetujuan PO untuk CV-1/CV-2; verifikasi primer hukum Quick Count sebelum QC-5.

## 2026-12-29 — CV-1/CV-2 usulan canvasing (belum diterapkan)

- Kontrak Zod `packages/contracts/src/gis-canvassing.ts` + tes kontrak.
- Usulan SQL `database/postgres/proposals/campaign_canvassing_v1_PROPOSAL.sql` dan rollback (tidak bernomor, tidak ada runner yang memuat).
- Bukti: `tests/postgres/campaign-canvassing-proposal-run.sh` pada PostgreSQL 17.12 sementara, eksekutor non-superuser, 32 pemeriksaan lulus; rollback menolak saat ada event.
- Tidak ada yang diterapkan ke Supabase/Cloudflare/produksi. Skor 61,5/85 dan production NO-GO tidak berubah.

## 2026-12-30 — Status staging dan UI/UX (catatan kerja, tanpa perubahan kode)

- **Staging (Worker `ayn-office-postgres-staging`), diperbarui 30 Des 17.40 WIB:** versi aktif #64 `fc18fb98` ("gis fullscreen", dipasang pemilik 07.04 UTC). Sebelumnya #63 `5bb664d0` (bundle baru dari PR #75 `0558f54`, diunggah 06.16 UTC dan dipromosikan lewat dashboard 06.17 UTC oleh pemilik, sebelum pemeriksaan saya). Binding 14 dan identik (hash) pada #58, #62, #63, #64; nilai Access/Hyperdrive tidak berubah.
- **Koreksi:** temuan sebelumnya ("modul Worker identik pada #59–#62") **keliru**. Endpoint isi skrip (`content/v2?version=`) mengabaikan parameter versi dan selalu mengembalikan skrip aktif, jadi tidak dapat membandingkan versi. Pembanding yang sah: `etag` skrip pada detail versi (`/versions/{id}` -> `resources.script.etag`). Hasil: #58 = #59 (`1041bf53`), lalu #60 = #61 = #62 = #63 = #64 (`30b77f34`). Skrip aktif saat ini berhash sama dengan build lokal PR #75 (`82A714C8…`, 1.334.934 byte). Belum diketahui apakah #60–#62 memang sudah berisi rute Registry; yang pasti #63/#64 berisi build PR #75 yang diverifikasi.
- #64 ("gis fullscreen") berisi perubahan front-end dari pemilik yang belum saya lihat di repo; perlu di-commit ke branch agar dapat ditinjau.
- **UI/UX:** PR #77 (tema merah marun, charcoal) ditinjau: 506 tes lulus, build bawaan berhasil, kontras teks redup tema terang 4,46 diperbaiki ke 5,18 (PR #78, merged ke branch #77). Typecheck dan lint memiliki galat lama di branch dasar G09 (tidak terkait). Belum ada QA visual di browser. Mockup rancangan ada di kanvas desain (arah B gelap dan arah A terang).
- **Dataset batas wilayah:** belum ada sumber dan izin pakai; lihat `GIS_BOUNDARY_PACKAGE_INTAKE_2026-12-30.md` (tiga celah untuk keputusan PO). Peta Jakarta tetap tampilan rujukan, bukan resmi.
- Tidak ada yang diterapkan ke Supabase atau produksi. Skor 61,5/85, production NO-GO.
