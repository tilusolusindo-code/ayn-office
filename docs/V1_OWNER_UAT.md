# Satu checklist tindakan pemilik · AYN Office V1

[Staging privat](https://ayn-office-postgres-staging.adityaluthfifatih.workers.dev/)
memakai Access dan TOTP. Checkpoint `2fb2af5` disetujui untuk staging saja dan sudah menjadi sumber rilis staging. Checklist ini **bukan persetujuan production**.
Jangan kirim sandi, OTP, token, QR, nilai secret, dump, atau data asli.

## Sudah lulus, tidak perlu diulang

- [x] Akses/login staging pada perangkat fisik.
- [x] Android membuka Beranda setelah perbaikan unduhan di staging; pemilik mengonfirmasi logo mode gelap sudah sesuai. Ini bukan persetujuan desain lainnya.
- [x] Storage terautentikasi: unggah/unduh 55 byte sintetis, ukuran/checksum
      metadata cocok, satu objek di bucket privat dan satu audit unduh.
      Nama varian `(1)` tidak mengubah bukti metadata.
- [x] Instalasi dan pembukaan PWA standalone asli pada Android dan iPhone,
      pada staging hotfix `40d484b8`, bukan pintasan.
- Jika build final menyentuh alur di atas, saya akan menunjuk hanya cek
  yang terdampak. Jangan menghapus sesi atau mengulang Zero Trust.

## Satu balasan persiapan (jawab yang sudah tersedia)

1. **UAT desain di HP:** masuk ke staging sebagai pemilik, buka Beranda, Agenda, Tugas, Keuangan, Sekretariat, Persetujuan, dan Peta Wilayah. Pastikan halaman tidak mengunduh file dan logo gelap tetap sesuai. Beri hasil atau sebutkan bagian untuk revisi. Persetujuan arah staging bukan persetujuan desain final atau production.
2. **Google / peran uji:** sebutkan alamat akun Google sintetis yang boleh
   diberi akses staging sementara, dan apakah ada klien OAuth staging
   terpisah. Identitas Google terverifikasi harus sama dengan Access dan
   kalender khusus uji harus kosong. Jika pengujian persetujuan memakai
   identitas PA lain, sebutkan identitas itu hanya jika memang diizinkan.
   Pemilik tidak menjadi kedua sisi transaksi. Jangan kirim kredensial.
3. **Jendela UAT:** beri satu waktu WIB maksimal 60 menit saat Android dan
   iPhone bisa dipakai. Push bisa dijadwalkan terpisah bila akun Google
   belum siap; saya akan mengonfirmasi kapan kedua transport siap diuji.
4. **Scanner:** jika sudah ada host Linux terisolasi yang biasa menyala
   tanpa biaya hosting baru, sebutkan opsi tersebut dan perkiraan RAM.
   Jika tidak ada, cukup tulis “belum ada”; jangan daftar layanan atau
   upgrade paket untuk checklist ini. [Pilihan Rp0](SCANNER_HOSTING_RP0.md)
   dan prasyarat host sudah diperiksa.
5. **Histori:** sebelum cutover, konfirmasi apakah ada histori nyata yang
   harus dipindah, atau workspace target dapat dipastikan kosong. Sebutkan
   daftar lingkup/workspace, bukan isi data. Saya tidak akan menganggap
   kosong atau menjalankan backup/import nyata atas dasar checklist ini.

## Saat staging provider dinyatakan siap

- [ ] **Google Calendar:** beri consent pada akun sintetis, pilih kalender
      kosong uji, dan sinkronkan satu agenda bersama sintetis. Ubah waktu,
      konfirmasi event diperbarui tanpa duplikat, uji Meet bila didukung,
      batalkan acara lalu putuskan koneksi. Jangan memilih kalender pribadi.
- [ ] **Push pada dua perangkat:** buka PWA yang sudah terpasang. Izinkan
      notifikasi dan aktifkan **Agenda lokal**. Buat agenda sintetis baru
      tanpa tautan Google, minimal 20 menit ke depan. Kunci kedua layar;
      catat satu notifikasi per perangkat, isi generik, dan hasil ketuk.
      Cabut izin salah satu perangkat, lalu uji agenda baru untuk memastikan
      hanya perangkat aktif menerima. Tidak perlu reinstall atau mengulang Storage.
- [ ] **Lintas peran, bila dua identitas sudah disetujui:** PA membuat
      pengajuan sintetis, pemilik meninjau, lalu uji akses dicabut.
- Balas sekaligus dengan **hasil Google | Push Android/iPhone | lintas
  peran | kendala**. Saya menutup Cron/jendela uji dan memeriksa bukti.
  Tangkapan layar opsional, tanpa token, OTP atau isi kalender pribadi.

Detail teknis tidak perlu dikerjakan dari checklist ini. Lihat
[runbook operator provider](V1_PROVIDER_OPERATOR_RUNBOOK.md) dan
[gerbang rilis](V1_RELEASE_GATE.md) untuk prasyarat dan titik berhenti.

## Referensi bukti Storage

Fixture yang sudah diuji: SHA-256
`c99212ff4816212d65d8815f608b6d73d51bb1cbecf2055ef4ba4d7ce294127f`.
[Query operator baca-saja](../tests/postgres/staging-v1-storage-evidence.sql)
dibatasi ke dokumen uji. Bukti laporan pengguna dan audit sudah ada; tidak
ada uji ulang atau pemeriksaan salinan file di perangkat secara independen.
