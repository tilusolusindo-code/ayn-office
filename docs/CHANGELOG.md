# Changelog


## V1.0 · Persiapan kandidat UAT (belum production)

- Dashboard Modern Office Native memakai API, dengan logo asli, tema terang/gelap, kalender ringkas, navigasi bawah dan sidebar desktop.
- MapLibre yang sudah ada menampilkan lokasi katalog Agenda dan filter status PORA; alamat bebas tidak meninggalkan aplikasi.
- PostgreSQL menyiapkan scheduler Google dan opsi provider Push staging yang tetap nonaktif secara default.
- Fixture UAT tidak membuat akun/mandat. Latihan histori sintetis ditambah hingga 24 tabel dan empat objek.
- Profil build production lokal tidak mempunyai rute, demo, atau provider aktif. [Lihat gerbang rilis dan rollback](V1_RELEASE_GATE.md).

## Migrasi PostgreSQL dan Storage · bukti edge dan gerbang RLS

- Menyimpan runner Cron tertutup, guard penjadwalan dan pengujian rollback lampiran. Upload serta download sintetis tercatat dari edge dan Worker dipulihkan dengan Secret terjaga.
- Menerapkan skema Team Office, PORA dan persetujuan pada Supabase pribadi. Aktivasi role staging modul baru tertahan sampai kebijakan RLS berlingkup workspace diuji.

## Migrasi PostgreSQL dan Storage · persetujuan administratif staging

- Memindahkan persetujuan administratif, audit, dan inbox reviewer ke PostgreSQL. Keputusan mengunci workspace untuk menyelaraskan penugasan dan perubahan reviewer.

## Migrasi PostgreSQL dan Storage · PORA administratif staging

- Menghubungkan program, event, GIS sintetis, panitia dan penutupan ke PostgreSQL. Daftar program membaca jumlah LPJ final dengan kunci workspace dan event.

## Migrasi PostgreSQL dan Storage · kolaborasi tugas staging

- Memindahkan komentar, pemindahan penugasan, notifikasi penerima, dan pengingat internal tugas ke PostgreSQL. Notice dan akses file mengikuti generation penugasan aktif.

## Migrasi PostgreSQL dan Storage · tugas inti staging

- Memindahkan anggota, tugas, transisi, checklist, dan inbox aktivitas tugas ke PostgreSQL staging. Checklist dan transisi memakai versi tugas yang sama dengan lock PostgreSQL saat melakukan perubahan.

## Migrasi PostgreSQL dan Storage · lampiran staging

- Menghubungkan metadata dan audit lampiran tugas ke PostgreSQL serta byte file ke bucket privat Supabase melalui rute bersama. PostgreSQL menyelaraskan kuota, percobaan ulang, dan generation penugasan dengan penguncian tugas.

## Migrasi PostgreSQL dan Storage · delegasi staging

- Menghubungkan daftar scope, mandat dan undangan serta siklus penerbitan, perpanjangan, serah terima dan pencabutan ke PostgreSQL staging dengan audit dan isolasi IAM yang sudah ada.

## Migrasi PostgreSQL dan Storage · staging Google Calendar

- Menghubungkan rute OAuth Google, impor, rekonsiliasi dan sinkronisasi per agenda ke PostgreSQL dalam Worker staging. Cron kantor dan runtime utamanya tetap pada D1/R2.
- Memasang Hyperdrive aplikasi dengan role terbatas serta aplikasi Access khusus satu pemilik. Worker staging dipasang dalam kondisi hostname dan preview nonaktif.

## Migrasi PostgreSQL dan Storage · runtime staging IAM dan agenda

- Menambahkan Worker API staging terpisah untuk penerimaan undangan, sesi Access, inbox IAM, agenda, dan briefing melalui PostgreSQL. Rute yang belum dipindah mengembalikan 503 setelah pemeriksaan Access.
- Menambahkan role staging terbatas dengan RLS, grant per tabel dan kolom, serta uji integrasi HTTP dengan data sintetis. Runtime D1/R2 tetap tersedia untuk rollback.

## Migrasi PostgreSQL dan Storage · checkpoint 12

- Memperbaiki kompatibilitas Workerd untuk unggahan Storage dengan redirect manual yang tetap gagal tertutup pada 3xx.
- Menambahkan kategori transport yang disaring ke probe agar error jaringan, redirect, TLS, DNS dan timeout dapat dibedakan tanpa mengekspos detail respons. Probe Cloudflare lulus untuk PostgreSQL dan Storage, lalu Worker kembali ke konfigurasi tertutup tanpa Cron.

## Migrasi PostgreSQL dan Storage · checkpoint 11

- Menjalankan probe edge dari Cron sementara tanpa membuka hostname. PostgreSQL lewat Hyperdrive lulus pada uji edge awal.
- Menambahkan kode tahap dan status HTTP Storage yang tidak mencatat kredensial atau isi respons.

## Migrasi PostgreSQL dan Storage · checkpoint 10

- Menyiapkan Access satu pengguna, role diagnostik PostgreSQL yang dibatasi, Hyperdrive tanpa cache, dan deployment Worker probe tertutup pada akun Cloudflare pribadi.
- API memverifikasi binding dan rute nonaktif. Secret Storage harus dipasang melalui dashboard sebelum uji edge. Runtime D1/R2 tidak beralih.

## Migrasi PostgreSQL dan Storage · checkpoint 9

- Menambahkan transport Hyperdrive pada probe Worker privat dan dukungan secret Storage modern tanpa menyertakan nilainya dalam build.
- Uji lokal memverifikasi PostgreSQL ber-TLS, Storage sintetis, rollback savepoint, dan pemblokiran akses anonim. Konfigurasi staging dibangun tanpa rute publik, dan runtime aplikasi tetap D1/R2.

## Migrasi PostgreSQL dan Storage · checkpoint 8

- Menyelaraskan hasil baca objek hilang Supabase dengan R2 dan memverifikasi round-trip byte dengan simulator R2 serta mock HTTP.
- Probe Workerd PostgreSQL dan Storage bisa dijalankan sendiri-sendiri. Konfirmasi koneksi terautentikasi tetap menunggu lingkungan Worker dan secret staging.

## Migrasi PostgreSQL dan Storage · checkpoint 7

- Port impor dan rekonsiliasi Google meliputi stage atomik, cursor, kandidat, keputusan Google/lokal dan audit agenda. PostgreSQL 17 native memverifikasi empat skenario dengan dua sesi.
- Skema rekonsiliasi diterapkan pada Supabase AYN Office. SQL smoke lulus dengan rollback fixture. Runtime dan Cron masih memakai D1/R2.

## Migrasi PostgreSQL dan Storage · checkpoint 6

- Pilot PostgreSQL menambahkan antrean keluar Google Calendar dengan klaim baris, pemeriksaan lease, percobaan ulang, dan audit perubahan agenda yang sudah tersedia. Edit yang hanya mengubah catatan atau lokasi tidak mengantrekan patch Google.
- Skema antrean dan metadata tautan impor diterapkan pada Supabase AYN Office. SQL smoke lulus dengan rollback fixture. Cron dan route aplikasi masih memakai D1.

## Migrasi PostgreSQL dan Storage · checkpoint 5

- Agenda dan briefing mencakup port PostgreSQL untuk daftar, pencarian konflik, dan mutasi ber-audit. Port penyimpanan OAuth Google mencakup state, grant, pilihan kalender, dan pencabutan.
- Dua migrasi diterapkan di Supabase AYN Office. Uji paritas D1 dan PostgreSQL serta SQL smoke dengan rollback fixture lulus. Integrasi Worker dan sinkronisasi Google tetap pada tahap migrasi.

## Migrasi PostgreSQL dan Storage · checkpoint 4

- Pilot PostgreSQL mencakup pembuatan dan perubahan program/event PORA serta daftar event berpaginasi. Pilot kepanitiaan mencakup divisi, anggota aktif, dan riwayat setelah penutupan. Regresi membandingkan hasil dengan D1, termasuk percobaan ulang, isolasi workspace, audit, dan penolakan saat penutupan.
- Menambahkan klien Supavisor dengan TLS dan transaksi, serta probe Workerd terisolasi untuk PostgreSQL dan operasi bucket privat. Runtime aplikasi masih menggunakan D1/R2. Akses TCP dari sandbox ke pooler dan aktivasi Cloudflare Access masih menghambat verifikasi cloud.

## Migrasi PostgreSQL dan Storage · checkpoint 3

- Proyek Supabase Free khusus AYN Office dibuat di Singapore, dengan empat migrasi dan bucket privat. Pilot PORA mencakup undangan event/divisi dan penutupan dengan audit atomik. SQL smoke di cloud lulus dengan rollback fixture. Runtime masih D1/R2.

## Migrasi PostgreSQL dan Storage · checkpoint 2

- Pilot mutasi IAM menambahkan undangan workspace, serah terima, pencabutan dan notifikasi akses dengan audit atomik. Latihan impor memverifikasi sembilan tabel. Worker masih memakai D1/R2.

## Migrasi PostgreSQL dan Storage · checkpoint 1

- Audit D1/R2, backup sumber dan D1, skema awal IAM PostgreSQL, latihan impor IAM, repository sesi pilot dan adapter Storage privat opt-in. Validasi cloud menunggu proyek AYN Office tersendiri. Runtime masih memakai D1/R2 secara bawaan.

## V0.5 · Pemisahan buku kas

- Buku organisasi/event, jurnal pribadi pimpinan, merchandise, dan dana bantuan memiliki saldo serta ekspor yang terpisah. Bukti pribadi hanya tersedia bagi subjek pimpinan yang mencatat.

## V0.5 · Lampiran dokumen dan LPJ

- Dokumen dan LPJ menyimpan file pendukung privat sesuai versi. Setelah finalisasi, file tetap dapat dibaca oleh mandat yang berwenang. Unggahan baru terkunci dan unduhan diaudit.

## V0.5 · RAB program dan divisi

- RAB dapat disusun dan ditinjau untuk organisasi, program, event, atau divisi. Pengeluaran event dapat ditandai untuk divisi. CSV mengikuti lingkup yang dipilih dan tercatat di audit.

## V0.5 · Penggantian biaya

- Pengaju membuat klaim dan memantau statusnya. Pemeriksa dengan identitas berbeda menyetujui dan mencatat tanggal pembayaran manual. Klaim dihitung satu kali saat pembayaran dan memakai tanggal bayar pada ekspor kas.

## V0.5 · Bukti transaksi privat

- Pengaju menyimpan bukti pengeluaran pada penyimpanan privat. Pimpinan dan bendahara yang berwenang dapat mengunduh setelah file diperiksa integritasnya. Referensi rekonsiliasi tetap dapat dipakai.

## V0.5 · PDF LPJ PORA

- LPJ final dapat diunduh sebagai PDF. Pimpinan menerima snapshot keuangan jika tersedia, sedangkan PDF PA memuat narasi. File dibuat sesuai permintaan dan unduhan diaudit.

## V0.5 · Realisasi anggaran LPJ

- Pengesahan LPJ merekam angka anggaran dan buku kas event pada transaksi D1 yang sama. Hanya pimpinan yang dapat membaca snapshot. Arsip yang disahkan sebelum migrasi mempertahankan keadaan semula.

## V0.5 · Dokumen, template dan PDF privat

- Dokumen teks dan template punya riwayat versi. Dokumen dari template menyimpan versi sumber dan salinan isi. Pimpinan dapat mengunci dokumen sebagai final. Ekspor PDF final memeriksa izin dan menyimpan audit.

## V0.5 · Ekspor CSV buku kas

- Pimpinan dan bendahara mengunduh transaksi yang disetujui atau direkonsiliasi per buku dan rentang tanggal. Unduhan terotorisasi, diaudit dan melindungi teks dari formula spreadsheet.

## V0.5 · LPJ event naratif

- PA membuat draf hasil, evaluasi dan tindak lanjut event selesai. Pimpinan dengan identitas berbeda mengesahkan. Ringkasan program menghitung LPJ final.
- Vitest 68/68, Playwright PORA 2/2, typecheck, lint, build dan 27 migrasi D1 lokal lulus.

## V0.5 · Register surat dan disposisi

- Pimpinan dan PA dapat mencatat surat masuk/keluar. Pimpinan mendisposisikan surat masuk kepada PA aktif. Arsip mempertahankan instruksi terakhir dan audit.
- Vitest 67/67, Playwright sekretariat 2/2, typecheck, lint, build dan 26 migrasi D1 lokal lulus.

## V0.5 · Buku kas dan RAB organisasi/event

- Pimpinan dan bendahara dapat mengajukan transaksi, memutuskan pengajuan orang lain, mencatat referensi rekonsiliasi dan membaca saldo per buku kas. RAB memakai kuantitas dan rupiah bulat serta menampilkan anggaran disetujui, realisasi pengeluaran dan sisa per buku.
- Audit ditulis saat pengajuan dan setiap perubahan status. Persetujuan dan rekonsiliasi memeriksa identitas pengaju serta versi di D1.

## V0.4 · Penutupan akses, riwayat dan peta sintetis PORA

- Status event final mencabut mandat event dan tautan tertunda pada transaksi yang sama. Pimpinan dan PA dapat membaca riwayat penugasan final sesuai workspace.
- Event dapat menyimpan lokasi katalog sintetis. Peta MapLibre lokal menampilkan batas wilayah, filter, titik lokasi dan peta mini tanpa layanan basemap eksternal.

## V0.4 · Undangan jabatan kepanitiaan

- PA, ketua pelaksana dan ketua divisi dapat mengundang jabatan turunan langsung dari event PORA. Tautan dan penerimaan memakai IAM yang sama. Roster menampilkan mandat setelah penerima yang sah memakai tautan.
- Server mematok event dan jabatan, memeriksa divisi dan batas masa mandat, serta menolak undangan penugasan baru pada event/program final.

## V0.4 · Pengelolaan divisi kepanitiaan

- Pimpinan, PA dan ketua pelaksana dapat membuat dan mengganti nama divisi IAM langsung dari event terbuka. ID divisi tetap sama sehingga penugasan yang sudah ada mengikuti nama baru.
- Server menerapkan versi optimistik, membatasi perubahan berdasarkan mandat dan status event/program, serta menyimpan audit nama secara atomik.

## V0.4 · Struktur kepanitiaan event

- Panel PORA menampilkan divisi dan panitia aktif, termasuk jabatan, cakupan dan akhir mandat. Sumbernya adalah divisi serta mandat IAM yang sudah tersedia.
- API membatasi roster sesuai mandat pilihan dan membagi daftar divisi serta anggota ke halaman terpisah. Mandat kedaluwarsa atau dicabut langsung kehilangan akses pada pembacaan berikutnya.

## V0.4 · Fondasi program PORA dan event administratif

- Model workspace-scoped, pagination, UI program/event, lokasi teks, interval waktu UTC, status administratif final, audit per versi dan optimistik. Program tidak dapat ditutup selama event terbuka.
- Event baru otomatis membuat scope IAM yang sama; rename menyelaraskan nama. Mandat event/divisi membaca event terkait saja; owner/assistant workspace mengelola. Cakupan lama tidak diadopsi otomatis; penutupan tidak mencabut mandat. Kepanitiaan/GIS masih berikutnya.

## V0.3 · Lampiran privat Team Office

- Metadata D1, blob R2 simulator, panel upload dan unduh paksa berdasarkan mandat dan generasi. Batas 10 file/tugas, 5 MiB/file, PDF/PNG/JPEG/TXT; SHA-256, audit upload dan download, retry identik dan kuota atomik.
- Riwayat file mengikuti pengalihan eksplisit; old recipient kehilangan akses server. Tugas selesai read-only. Production byte access tidak diaktifkan; tidak ada bucket nyata atau deployment.

## V0.3 · Pengalihan penugasan Team Office

- Pengelola langsung dapat mengalihkan tugas belum selesai ke anggota aktif berbeda identitas dengan jabatan dan cakupan yang persis sama, menggunakan tenggat serta alasan baru. Riwayat checklist/komentar dipertahankan; status kembali ditugaskan dan akses penerima lama ditutup.
- Audit dan notifikasi penerima baru atomik; generasi penugasan mengunci komentar basi, mencegah notifikasi lama hidup kembali, dan membuat reminder idempoten dalam setiap generasi baru. Migrasi mempertahankan data notifikasi historis.

## V0.3 · Komentar tugas Team Office

- Thread per tugas dengan teks append-only, pagination, identitas penulis berdasarkan mandat, dan riwayat baca setelah tugas selesai. Atasan/penerima aktif dapat berkomentar sebelum persetujuan tugas final.
- Append idempoten menghasilkan audit dan notifikasi atomik tanpa mengubah version tugas; kotak masuk hanya menampilkan metadata tugas. Akses mengikuti hubungan tugas, notifikasi tidak dialihkan saat serah terima.

## V0.3 · Persetujuan administratif

- Pengguna berwenang dapat mengajukan permintaan kepada atasan langsung yang ditetapkan server. Pemeriksa menyetujui/menolak, pengaju menarik permintaan tertunda. Keputusan memakai versi dan bersifat final; penolakan wajib alasan.
- Audit atomik D1 menghasilkan empat kejadian notifikasi, dengan pasangan mandat asli diperiksa pada pembacaan dan perubahan. Serah terima/pencabutan tidak memindahkan pengajuan. Belum ada efek keuangan, publikasi atau tindakan lintas modul.

## V0.3 · Checklist tugas Team Office

- Pengelola langsung mengatur hingga 20 item aktif, penerima mencentang atau membuka kembali item saat mengerjakan tugas, dan progres terlihat pada kedua sisi.
- Pengajuan dengan item terbuka ditolak API. Mutasi checklist memakai versi tugas, otorisasi D1 serta audit atomik tanpa menambah notifikasi transisi. Penghapusan mempertahankan riwayat.

## V0.3 · Notifikasi tugas dan tenggat

- Kotak masuk terpadu menampilkan tugas baru, mulai dikerjakan, pengajuan, pengembalian, persetujuan, pengingat 24 jam dan keterlambatan. Kejadian perubahan mengikuti audit atomik; pengingat Cron dibatasi dan idempoten.
- Detail tugas dan status baca hanya tersedia selama mandat terkait masih aktif dan hubungan penugasan tetap sah. Tidak ada pengiriman eksternal pada checkpoint ini.

## V0.3 · Direktori dan penugasan Team Office

- Direktori menampilkan anggota langsung yang aktif. Penugasan tersimpan bersama tenggat, mandat penerima, status, dan audit perubahan.
- Penerima dapat mulai bekerja dan mengajukan pemeriksaan. Pengelola dapat mengembalikan atau menyetujui pekerjaan. API memeriksa mandat dan versi pada setiap perubahan status.

## V0.3 · Notifikasi perubahan akses

- Kotak masuk menampilkan aktivasi, perpanjangan, serah terima, dan pencabutan mandat yang bisa dilihat penerima. Status baca disimpan di D1 dan berlaku lintas sesi.
- Saat mandat berakhir, notifikasi dengan detail cakupannya berhenti terlihat. Pemberitahuan pencabutan hanya tersedia untuk penerima dengan mandat lain di workspace yang sama dan hanya berisi keterangan umum.

## V0.3 · Serah terima jabatan

- Pemberi mandat aktif dapat mengundang penerus untuk jabatan turunan langsung melalui tautan yang terikat pada email. Mandat lama berakhir saat penerus menerima undangan.
- Serah terima mempertahankan cakupan, masa berlaku, serta mandat turunan aktif dan mencatat hubungan mandat lama dan baru dalam audit.

## V0.3 · Perpanjangan dan pencabutan mandat

- Pemberi mandat dapat meninjau mandat turunan langsung yang aktif, memperpanjangnya dalam batas tanggal induk, atau mencabutnya dengan konfirmasi.
- Audit D1 menyimpan tanggal sebelum dan sesudah perpanjangan. Pencabutan menghentikan akses cabang dan penukaran undangan tertunda dengan riwayat tersimpan.

## V0.3 · Undangan berjenjang

- Panel Undangan Tim memilih cakupan dari mandat yang berlaku, membuat tautan sekali pakai, menampilkan status, dan menarik undangan yang belum dipakai.
- D1 menyimpan hash tautan dan audit penerbitan, penerimaan, serta penarikan. UI menampilkan tautan sesaat setelah penerbitan untuk dibagikan langsung kepada penerima.

## V0.1 · Checkpoint pertama

- Monorepo pnpm dan konfigurasi Cloudflare CLI untuk Worker dengan Static Assets.
- Halaman status React dan API health Hono dengan kontrak versi satu.
- Validasi environment, module registry, pemeriksaan statis dan pengujian awal.

## V0.1 · Fondasi PWA

- Tambahkan manifest, ikon Android dan Apple, service worker tanpa cache konten, serta bantuan pemasangan.
- Tetapkan PWA, Web Push dan Google Calendar sebagai syarat rilis aktif V1. Jadwalkan OAuth dan sinkronisasi pada V0.2 serta pengiriman Web Push pada V0.7.

## V0.1 · Fondasi identitas dan akses

- Tambahkan migrasi D1, verifikasi JWT Access, undangan terikat email, sesi aplikasi dan audit.
- Evaluasi rantai mandat per workspace, event dan divisi berdasarkan peran, cakupan, masa berlaku dan status pencabutan.
- Tambahkan UI penerimaan undangan, pembukaan sesi dan daftar cakupan aktif.

## V0.2 · Agenda Executive dan Personal Assistant

- Tambahkan agenda D1 dengan daftar harian, mingguan dan bulanan, pembuatan, perubahan jadwal, pembatalan, deteksi benturan serta audit.
- Pisahkan agenda bersama dan pribadi. Terapkan izin pada statement D1, cursor daftar dan versi untuk menghindari penimpaan perubahan rekan.

## V0.2 · Koneksi Google Calendar

- Tambahkan OAuth Google dengan PKCE, state sekali pakai, pencocokan email, dan penyimpanan refresh token terenkripsi.
- Pimpinan dan PA dapat memilih kalender miliknya lalu mencabut grant. Operasi eksternal diuji dengan provider sintetis.

## V0.2 · Agenda ke Google, Meet dan briefing

- Tambahkan sinkronisasi agenda bersama yang disetujui ke kalender pilihan, dengan antrean versi D1, retry, pembatalan, Cron dan proteksi perubahan eksternal.
- Tambahkan opsi Google Meet pada penerbitan agenda serta briefing harian yang menghormati izin workspace dan agenda pribadi.

## V0.2 · Impor Google dan penghematan kuota

- Tambahkan pratinjau privat melalui incremental sync, cursor yang dapat dilanjutkan dan reset bertahap setelah 410. Salinan agenda bersama memerlukan persetujuan dan aman diulang.
- Terapkan cooldown Google lintas pull dan pengiriman, pakai ulang access token per batch Cron, dan hindari permintaan Google ketika perubahan agenda hanya menyentuh informasi lokal.

## V0.2 · Tinjauan perubahan Google

- Tampilkan perubahan atau pembatalan Google berdampingan dengan agenda AYN yang telah ditautkan atau disalin.
- Periksa revisi Google dan versi AYN sebelum keputusan, simpan audit, tahan pengiriman saat konflik, serta tandai versi Google yang diterima tanpa memantulkan perubahan ke Google.
