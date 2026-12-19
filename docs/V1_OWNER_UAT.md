# Satu checklist UAT pemilik · V1

Gunakan [staging privat](https://ayn-office-postgres-staging.adityaluthfifatih.workers.dev/)
dan workspace sintetis. Jangan kirim sandi, OTP, secret, QR, atau isi kalender
pribadi. Gunakan identitas pemilik yang sudah terdaftar untuk langkah pada
bagian pertama. Tidak perlu mengatur ulang Cloudflare Access, menerima ulang undangan,
atau menjalankan migrasi. Jangan setujui production lewat checklist ini.

## Bisa dicoba sekarang

- [ ] **Masuk dengan TOTP.** Pastikan halaman membuka Ringkasan kantor,
      logo asli, Agenda, dan menu. Uji tema terang/gelap bila tersedia.
      Buka lokasi katalog pada agenda sintetis dan filter status/wilayah PORA.
      Setelah kandidat Codex diperbarui, cek lagi titik Agenda yang dipilih
      secara eksplisit dan pembaruan aplikasi dari ikon Home Screen.
- [ ] **Storage dengan browser terautentikasi.** Simpan lampiran
      `AYN-Office-UAT-Storage.txt` dari percakapan ini. Di staging, buka
      **Sekretariat → Buka pusat dokumen → Buka [UAT] Notula koordinasi →
      Buka lampiran arsip**, unggah file sekali, lalu unduh. Pastikan file
      hasil unduhan bisa dibuka dan kalimatnya sama. Beri tahu bila unduhan
      gagal atau nama berubah. Saya akan membandingkan bukti digest/ukuran
      dan audit upload/download pada dokumen sintetis itu. Jangan unggah
      dokumen lain atau hapus objek lewat dashboard.
- [ ] **PWA terpasang.** Di Chrome Android, pilih **Instal aplikasi**.
      Jika menu **Tambahkan ke layar utama** hanya menawarkan **Buat pintasan**,
      catat sebagai belum lulus. Di Safari iPhone, gunakan **Bagikan →
      Tambahkan ke Layar Utama**. Buka ikon dari Home Screen dan pastikan
      Beranda terbuka setelah Access/MFA. Catat perangkat yang tidak tersedia
      atau tidak berhasil; hasil emulator tidak dihitung sebagai perangkat nyata.

## Satu jendela uji provider setelah konfigurasi siap

- [ ] **Identitas uji.** Tentukan email Google khusus data sintetis yang boleh
      diizinkan pada staging saja. Google mensyaratkan email terverifikasi
      sama dengan identitas Access. Identitas PA/pemeriksa kedua diperlukan
      bila mau membuktikan persetujuan lintas peran; pemilik sendiri tidak
      boleh menjadi dua pihak. Jangan tambahkan akun sampai izin spesifik
      diberikan. Bila klien OAuth staging sudah ada, beri tahu tanpa
      mengirim kredensial; rahasia hanya lewat dashboard Worker.
- [ ] **Google.** Setelah saya konfirmasi provider staging siap, masuk lewat
      identitas uji, berikan consent sendiri, dan pilih kalender kosong
      khusus uji. Sinkronkan satu agenda bersama sintetis, buka hasilnya
      di kalender, lalu uji perubahan dan pembatalan. Uji Meet bila akun
      mendukung, lalu cabut koneksi. Jangan sinkronkan kalender kerja.
- [ ] **Push.** Setelah saya konfirmasi transport dan jendela Cron siap,
      buka kedua PWA. Di **Menu → Pengaturan notifikasi**, aktifkan perangkat,
      pilih izin Push browser, nyalakan **Agenda lokal** dan simpan.
      Buat agenda sintetis baru **tanpa tautan Google**, minimal 20 menit
      mendatang dan sesudah opt-in. Kunci kedua layar: periksa satu notifikasi
      generik per perangkat dan tautan menuju tujuan yang diizinkan. Cabut izin
      di satu perangkat, ulangi dengan agenda baru, pastikan hanya perangkat
      yang masih aktif menerima. Beri tahu saya setelah selesai agar Cron uji
      dinonaktifkan dan hasilnya direkonsiliasi.
- [ ] **Mandat dan persetujuan lintas peran.** Pada jendela uji yang sama,
      gunakan dua identitas sintetis yang sudah diizinkan: PA mengajukan
      persetujuan, pimpinan meninjau, lalu pastikan identitas yang mandatnya
      dicabut kehilangan akses. Tidak perlu mengubah hak pemilik atau
      memberikan akses publik.

Balas sekali dengan: **login/tampilan — Storage — Android — iPhone —
email akun uji**. Sertakan file sintetis hasil unduhan dari staging bila berhasil,
bukan dokumen lain. Untuk provider, tunggu konfirmasi sebelum mencoba Google
atau Push. Jangan kirim tangkapan layar yang memuat OTP atau kredensial.

## Bukti yang diverifikasi tanpa akses akun pengguna

File uji: 55 byte, SHA-256 `c99212ff4816212d65d8815f608b6d73d51bb1cbecf2055ef4ba4d7ce294127f`.
Gunakan [query verifikasi baca-saja](../tests/postgres/staging-v1-storage-evidence.sql).
Periksa metadata dan jumlah audit hanya untuk workspace `ayn-v09-uat`, jenis
`document`, ID target `1d7c0000-3cfe-4ba7-a9cd-000000000031` dan nama
fixture ini. Catat kecocokan checksum/ukuran dan bukti audit, bukan isi file,
metadata identitas, kunci objek, token atau cookie.

## Hasil Android fisik · 20 Desember 2026 WIB

Login dan unggah/unduh lulus menurut pemilik. Bukti staging: satu lampiran
sintetis dengan variasi nama `(1)`, checksum/ukuran cocok, satu objek privat,
dan satu audit unduh. Uji byte terhadap salinan unduhan belum dilakukan.
Instalasi PWA belum lulus: Chrome hanya menawarkan pintasan. Hotfix manifest staging sudah aktif. Tutup tab lama, buka ulang URL staging di
Chrome normal dan uji **Instal aplikasi**
dan buka aplikasi dari ikon; pastikan tampil standalone tanpa bilah alamat.
Tidak perlu mengulang unggahan atau menghapus cookie Access.
