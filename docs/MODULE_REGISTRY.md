# Module Registry

Registry server di `packages/core/src/index.ts` mendefinisikan ID untuk delapan kategori navigasi. Executive, Personal Assistant, Team Office, PORA Office, dan System Management berstatus fondasi. Registry belum merender menu privat.

Registry akan menjadi sumber metadata modul. Enablement server dan izin per pengguna diperiksa sebelum pendaftaran atau pemanggilan fitur yang dilindungi. Label navigasi tidak menentukan izin.

## Kapabilitas wajib V1

`requiredForV1` pada registry menyatakan persyaratan rilis. Kesiapan runtime ditentukan oleh implementasi, konfigurasi dan hasil pengujian masing-masing.

| Kapabilitas | Modul pemilik | Milestone implementasi | Status |
| --- | --- | --- | --- |
| `installable-pwa` | System Management | V0.1 fondasi dan V0.8 penyempurnaan | Manifest, ikon, service worker dan UI pemasangan tersedia lokal |
| `google-calendar` | Personal Assistant | V0.2 setelah IAM dan agenda | Dijadwalkan |
| `web-push` | System Management | V0.3 sumber kejadian dan V0.7 pengiriman | Sumber kejadian akses, tugas, dan persetujuan administratif serta kotak masuk tersedia lokal. Pengiriman Web Push dijadwalkan. |

Executive menyediakan briefing. Team Office, IAM dan engine persetujuan menerbitkan kejadian domain. Modul sumber memiliki otorisasi untuk target deep link. System Management memiliki preferensi, subscription per perangkat, pengiriman, audit dan pencabutan subscription. [Rincian integrasi](PWA_NOTIFICATIONS_CALENDAR.md)

Fondasi System Management mencakup identitas, penerimaan undangan, sesi dan evaluasi cakupan dengan D1. V0.3 menambah panel Undangan Tim untuk penerbitan, riwayat, dan penarikan undangan berdasarkan mandat aktif serta perpanjangan, pencabutan, dan serah terima mandat turunan langsung. Kotak masuk menampilkan perubahan akses dengan status baca lintas perangkat dan pemeriksaan mandat di server.

Team Office menampilkan direktori turunan langsung dan penugasan berdasarkan mandat aktif, dengan tenggat, pemeriksaan hasil, dan audit versi. Notifikasi tugas dan pengingat tenggat tersedia di kotak masuk yang sama dengan notifikasi akses. Checklist per tugas dengan kemajuan, audit versi dan validasi pengajuan tersedia lokal. Komentar tugas append-only dengan daftar berhalaman, audit dan notifikasi peserta lain tersedia lokal. Pengalihan penugasan berotorisasi dengan pilihan penerima, audit, generasi notifikasi dan penguncian penerima lama tersedia lokal. Lampiran tugas privat tersedia lokal menggunakan R2 simulator, batas file, metadata D1 dan audit upload/download. Penggunaan nyata belum diaktifkan.

Persetujuan administratif tersedia sebagai modul mandiri lokal: satu tingkat atasan langsung, keputusan final, audit, notifikasi, dan pemisahan mandat. Integrasi approval dengan program, keuangan, sekretariat serta CMS menunggu modul sumber dan izin masing-masing; keputusan umum tidak mengeksekusi tindakan domain.

Executive dan Personal Assistant berstatus fondasi untuk agenda bersama, agenda pribadi pimpinan, tampilan harian/mingguan/bulanan dan audit jadwal. Status wajib Google Calendar tetap dijadwalkan pada V0.2 setelah fondasi agenda.

Google Calendar sekarang mempunyai alur OAuth, pemilihan kalender milik akun dan pencabutan yang dapat diuji lokal dengan provider sintetis. Status V1 masih menunggu sinkronisasi agenda, Google Meet dan verifikasi akun Google pada staging.

Checkpoint lanjutan V0.2 menambah outbox sinkronisasi agenda ke Google, Meet, dan briefing dalam aplikasi. Impor dan rekonsiliasi dua arah serta verifikasi staging masih dijadwalkan.

Impor Google kini tersedia sebagai pratinjau bertahap dan salinan agenda bersama dengan persetujuan. Pembatalan dan perubahan pada Google memperbarui pratinjau. Rekonsiliasi otomatis dua arah terhadap record lokal yang sudah disalin masih terjadwal.

Personal Assistant kini dapat meninjau perubahan atau pembatalan Google terhadap agenda tertaut dan salinan impor. Tinjauan memakai cursor yang sudah ada serta keputusan eksplisit versi Google atau AYN. Uji Google nyata, penarikan otomatis dan kasus event seharian serta berulang masih terbuka.


PORA Office V0.4 memiliki fondasi program dan event administratif lokal, terintegrasi dengan cakupan IAM dan audit versi. Panel kepanitiaan menampilkan divisi dan mandat efektif sesuai jabatan pengguna. Pengelola yang berwenang dapat membuat dan mengganti nama divisi serta menerbitkan undangan jabatan berjenjang pada event terbuka. Siklus akses historis, GIS, adapter persetujuan dan pengaitan agenda mengikuti checkpoint selanjutnya.

Website Management memiliki panel CMS privat: siklus PA → peninjauan Pimpinan → persetujuan atau revisi. Ekspor snapshot dan Worker demo terisolasi tersedia di lokal; publikasi live serta commerce demo tetap tertunda.

Perdagangan demo V0.6 tersedia secara lokal di CMS: katalog sintetis, keranjang, penerbitan gift card, saldo serta pesanan simulasi. Terpisah dari Finance dan dari Worker Public Web; tidak ada integrasi pembayaran.
