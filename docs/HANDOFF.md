# Development Handoff

## Milestone aktif

V0.8 · mobile, aksesibilitas, instalasi PWA dan performa frontend selesai dalam cakupan lokal. Staging autentikasi dan penerimaan push perangkat nyata belum terverifikasi.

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

## CMS V0.6 · checkpoint editorial

- Panel CMS Website memakai sesi dan mandat yang sudah ada. PA membuat draf teks dan mengajukan untuk peninjauan; Pimpinan dapat menyetujui atau mengembalikan dengan alasan. Hanya pembuat dapat merevisi dan mengajukan ulang. Versi optimistik, histori append-only dengan mandat aktor, slug unik per workspace, dan pemeriksaan scope server. Draf disetujui tetap privat.
- `0038_cms_draft_revisions.sql`, kontrak `packages/contracts/src/cms.ts`, modul `apps/api/src/cms`, dan panel `apps/office/src/cms-panel.tsx`. Tidak ada preview/deployment production, penulisan layanan live, atau integrasi public-web pada checkpoint ini.
- Verifikasi 19 Des 2026: Vitest 69/69, regresi Playwright 34/34 termasuk CMS 2/2 (desktop dan emulasi ponsel dengan Chromium lokal), typecheck, lint, dan build lulus. `pnpm db:migrate:local` menerapkan 38 migrasi; cek SQLite terisolasi menunjukkan integritas OK dan nol pelanggaran foreign key.
- Jalur koordinasi: branch `feat/cms-private-editorial` berbasis main D1/R2; jangan mencampur dengan `migration/supabase-postgres-storage`. Checkpoint migrasi [07fe21e](https://github.com/tilusolusindo-code/ayn-office/commit/07fe21e760923553bc92d432e82e168b8cbfa9f9) dan log edge memverifikasi probe tertutup Hyperdrive/Postgres dan operasi Storage sintetis. Probe lolos, tetapi UAT aplikasi melalui Access belum berjalan dan bukan cutover aplikasi.

## CMS V0.6 · checkpoint snapshot demo terisolasi

- Endpoint Pimpinan untuk unduh JSON versi terakhir disetujui hanya aktif di development dan demo. Ekspor mencatat mandat dan versi melalui `0039_cms_snapshot_exports.sql`; tidak memindahkan data. Snapshot terdiri dari empat field yang diizinkan, tanpa workspace, mandat, catatan revisi, atau metadata internal.
- Operator mengimpor/mencabut snapshot sintetis melalui CLI lokal pada [Public Web](../apps/public-web/README.md). Worker yang terpisah tidak mempunyai binding database atau akses ke API privat, gagal tertutup di hostname selain loopback, dan menyajikan teks yang sudah di-escape dengan kebijakan tanpa skrip. Smoke Worker lokal: import → HTTP 200, remove → 404. Regresi 71/71 Vitest, 34/34 Playwright; typecheck, lint, dan build Office/Public Web lulus. SQLite: 39 migrasi, integritas OK, nol pelanggaran foreign key. Tidak ada deployment, pembukaan rute, atau data pengguna asli.

## V0.6 · checkpoint perdagangan sintetis

- Pimpinan menerbitkan gift card 25/50/100 kredit simulasi. Pimpinan/PA dapat mengisi keranjang dengan katalog sintetis, dan menyimpan pesanan dengan atau tanpa gift card. Server mematok harga. Pemakaian kartu harus menutup seluruh total; saldo bersaing dijaga trigger D1. ID permintaan yang sama aman dicoba ulang dengan isi identik.
- Panel ada di CMS hanya jika demo aktif; API gagal tertutup dalam mode production atau non-demo. Scope workspace dan mandat diperiksa setiap permintaan. Tidak ada gateway, transaksi komersial, data asli, perubahan Rekhastha, atau perubahan branch migrasi.
- `0040_commerce_simulation.sql`, modul `apps/api/src/commerce-demo`, kontrak `packages/contracts/src/commerce-demo.ts`, serta panel `apps/office/src/commerce-demo.tsx`. Ledger demo tidak terhubung ke Finance atau Public Web. Regresi lokal 72/72 Vitest dan 34/34 Playwright (desktop/emulasi ponsel). Typecheck, lint, dan build kedua Worker lulus. Sebanyak 40 migrasi D1 lokal terverifikasi dan cek SQLite independen menemukan nol pelanggaran foreign key.

## V0.7 · pengelola demo dan latihan pemulihan

- Perintah `pnpm demo:local plan|seed|status|backup|restore|clean|rehearse` memakai storage simulator terpisah dan batch tunggal yang asalnya tercatat. Tidak ada akses ke D1/R2 produksi, kredensial, atau undangan nyata. Rujukan operator: [Demo Data](DEMO_DATA.md).
- Latihan melintasi dua simulator terpisah, membandingkan snapshot yang dipulihkan, kemudian memastikan cleanup. Cek terarah D1/R2 2/2, regresi Vitest 74/74, typecheck, lint, build, dan perintah `pnpm demo:local rehearse` lulus. Penolakan konflik dan data yang telah berubah sengaja melindungi state operator.
- Backup dan pemulihan hanya berlaku untuk resep tetap sintetis. Tidak ada klaim bahwa backup aplikasi biasa atau public snapshot sudah didukung.

## V0.7 · Web Push, agenda dan briefing

- Perangkat per sesi, preferensi kategori, jam tenang, deduplikasi dan lease D1, retry, pencabutan, serta batas Cron. Agenda asli AYN diingatkan 15 menit sebelum mulai; agenda Google tidak diduplikasi. Briefing harian menggunakan offset perangkat. Payload hanya tag buram; klik diperiksa pada sesi/perangkat dan akses terbaru.
- `0042_push_simulation.sql`, `0043_push_browser_subscriptions.sql`, `0044_push_agenda_categories.sql`. Adaptor Web Push memakai dependensi terpatok; off secara default dengan aktivasi development terpisah. Tidak ada key, koneksi provider nyata, deployment, aktivitas Rekhastha, atau perubahan branch migrasi.
- Lihat [panduan notifikasi](PWA_NOTIFICATIONS_CALENDAR.md#status-implementasi-v07) dan [audit keamanan](SECURITY.md#audit-cakupan-v07). Regresi lokal: 79/79 Vitest, 36/36 Playwright, typecheck, lint, build Office/Public Web, dan 44 migrasi D1 (integritas OK, nol pelanggaran FK). Hasil audit dependensi produksi: 0 advisory yang dilaporkan. Uji staging dan lock-screen Android/iPhone tetap terbuka; hasil fixture 202 bukan pengiriman perangkat.

## V0.8 · mobile, PWA dan stabilitas

- Navigasi cepat berdasarkan panel yang benar-benar tersedia, skip link, perpindahan fokus, reflow 320–768 px, target sentuh 44 px pada kontrol utama, input 16 px pada mobile dan safe area PWA. Ketika chunk workspace gagal, kontrol sesi tetap tersedia dan pengguna dapat memuat ulang bagian workspace.
- Aset panel privat dipisah dan baru dimuat setelah sesi valid. Ukuran JavaScript awal sekitar 101 KB gzip, turun dari 133,5 KB gzip pada V0.7. Ini ukuran aset build, bukan pengukuran waktu muat jaringan. `pnpm qa:ui-budget` memeriksa anggaran awal dan memverifikasi bahwa chunk privat bukan aset awal.
- Pasang PWA hanya setelah aksi pengguna; status terpasang menunggu konfirmasi browser, penolakan/error memberi panduan manual, mode standalone tidak meminta pemasangan ulang. Tidak ada cache konten privat atau izin OS otomatis. Uji perangkat Android/iPhone asli masih tertunda.
- Pengambilan data modul dibatasi waktu, membatalkan request lama dan tidak menyajikan hasil endpoint/mandat sebelumnya saat pengguna berpindah. Tidak ada penambahan D1/R2, migrasi skema atau perubahan kontrak API pada V0.8.

### Penutupan QA dan audit kesiapan integrasi

- Regresi selesai lintas percobaan: Vitest 73/79 di full run + 6/6 timeout lulus pada pengulangan serial; Playwright 42/46 di full run + 4/4 timeout lulus pada pengulangan serial. Uji terarah V0.8 16/16; budget build, typecheck, lint, dan build lulus. Ini bukan satu full run tanpa timeout.
- Pemeriksaan lanjutan 19 Desember 2026: checkpoint `9fd4a92` sudah mencatat hasil untuk seluruh kasus regresi lokal V0.8. Tidak ada kasus regresi lokal yang masih tertunda dalam catatan, sehingga tidak ada pengujian yang dijalankan ulang. Checkout dari sesi sebelumnya tidak tersedia di komputer cloud saat diperiksa; perubahan lokal yang belum di-commit tidak dapat diverifikasi. Uji staging Cloudflare Access dan perangkat nyata tetap di luar cakupan pemeriksaan ini.
- [Audit integrasi V0.8](V08_INTEGRATION_READINESS.md) membandingkan UI `33a31f8` dengan migrasi Codex `c0fa117`: rute IAM, Agenda dan Google dengan fixture PostgreSQL tersedia dalam cakupan staging, tetapi login Access/browser live, konfigurasi Google dan aset UI staging, Cron, Storage aplikasi serta migrasi modul lain belum membuktikan paritas. Tidak ada perubahan backend, merge, atau deployment dalam penutupan audit.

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

## Pekerjaan berikutnya

1. Berikutnya V0.9: ikuti urutan dan gerbang pada [audit integrasi](V08_INTEGRATION_READINESS.md). Mulai dari staging sintetis IAM/Agenda, validasi Google dan Web Push pada perangkat nyata setelah ada kesiapan dan izin; jangan cutover sebelum seluruh paritas dan recovery dibuktikan. Branch migrasi tetap terpisah.
2. Sebelum penggunaan data nyata atau staging/production, periksa izin serta kebijakan dan biaya penyimpanan, akses dan retensi.
