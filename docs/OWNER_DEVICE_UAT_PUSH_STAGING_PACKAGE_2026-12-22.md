# Paket tindakan pemilik: UAT perangkat, Web Push, kesiapan staging · 22 Desember 2026

Ringkasan urutan dan batas. Rincian teknis tetap di dokumen yang ditautkan; paket ini tidak mengubah kebijakan apa pun. **Tidak ada langkah di sini yang sudah dijalankan.** Semua status tetap NOT TESTED sampai pemilik melaporkan hasilnya. Skor 61/85 tidak berubah; production **NO-GO**.

## Urutan yang disarankan

1. **UAT perangkat fisik** (paling cepat, tanpa perubahan staging).
2. **Kesiapan staging** (hanya setelah izin tertulis pemilik, lihat gerbang di bawah).
3. **Web Push nyata** (butuh build staging yang memuat flag Push dan jendela maksimum 60 menit).

## 1. UAT perangkat fisik (Android dan iPhone)

Dasar: [UAT fisik 20 Desember](V1_V3_PHYSICAL_UAT_2026-12-20.md). Jangan mengulang instalasi PWA, Storage, dan Analytics Android yang sudah lulus.

Sebelum mulai: buka **Profil dan pengaturan, Keamanan dan bantuan**, catat kode label build. Tanpa kode itu, hasil tidak bisa dikaitkan ke build.

| Perangkat | Cek | Catat |
| --- | --- | --- |
| Android | Warna bar navigasi OS di Chrome biasa dan di PWA terpasang (tema terang dan gelap); indikator kalender Desember filter Ruang kerja (hari dengan agenda aktif, hari kosong, agenda yang berakhir 00.00 WIB bila ada) | lulus/gagal, tangkapan layar tanpa data pribadi |
| iPhone | Dua field tanggal laporan dan tenggat; fokus saat navigasi dan keyboard; posisi ikon tambah; baris persetujuan panjang; ketebalan teks dengan pengaturan aksesibilitas pribadi tetap dihormati | lulus/gagal, tangkapan layar tanpa data pribadi |
| Keduanya | Simpan tugas dan beri keputusan persetujuan sekali (belum pernah diuji ulang) | lulus/gagal |
| Keduanya (lampiran) | Unggah TXT sintetis di dokumen Sekretariat dan di laporan PORA bila gateway aktif di build; owner mencoba hold dan reseal | lulus/gagal |

Jangan menyalin isi dokumen, token, email lengkap, atau data kalender ke chat. Kirim hanya: label build, perangkat/OS, per baris lulus atau gagal.

## 2. Kesiapan staging (gerbang izin)

Dasar: [persiapan promosi staging](STAGING_PROMOTION_HANDOFF.md) dan [rilis PR #1 0048](STAGING_PR1_0048_RELEASE.md). Promosi mengubah staging, jadi **tidak boleh dijalankan tanpa izin tertulis pemilik untuk langkah itu**. Prasyarat yang harus ada lebih dulu:

- Bukti backup dan restore aktual untuk tabel dan objek Storage staging (bukan fixture), tanpa dump atau kredensial di GitHub.
- SHA kandidat cocok dengan byte sumber, urutan migrasi sesuai dokumen rilis, dan versi Worker rollback dipin ke versi yang **sedang** menerima trafik.
- Access milik pemilik plus TOTP tetap aktif; preview, Cron dan provider live tetap nonaktif; biaya tetap Rp0; project Rekhastha tidak disentuh.
- Gateway pasif ayn-passive-text-v1 memakai Storage khusus AYN (`ayn-office-private-storage`), bukan project staging. Migrasi gateway masih berupa proposal (`database/postgres/proposals/`) dan bukan bagian ledger migrasi; memasukkannya ke ledger adalah keputusan terpisah.

Jika salah satu prasyarat belum ada, status staging tetap HOLD.

## 3. Web Push nyata

Dasar: [runbook operator](V1_PROVIDER_OPERATOR_RUNBOOK.md), bagian Push. Prasyarat: dua PWA terpasang (Android dan iPhone), pemilik berizin, secret VAPID hanya di penyedia, jendela WIB maksimum 60 menit, build staging dengan `AYN_STAGING_WEB_PUSH=true` dan batas waktu jendela.

Ringkas: opt-in di kedua perangkat (Menu, Pengaturan notifikasi simulasi, izinkan push, centang Agenda lokal, simpan), buat agenda sintetis tanpa ikatan Google sekitar +20 menit, kunci layar, catat satu notifikasi generik per perangkat dan tidak ada duplikat. Lalu nonaktifkan satu perangkat, buat agenda kedua, pastikan hanya perangkat yang masih terdaftar menerima. Jika sempat, uji jam tenang. Tutup jendela dan nonaktifkan Cron. HTTP 2xx bukan bukti tampilan layar kunci.

## Bukti yang dikirim kembali

Label build, waktu tick UTC, OS, skenario dan hasil, serta status generik. Jangan kirim isi file, token, endpoint Push, kredensial, cookie, atau PII.

## Keputusan pemilik, 22 Desember 2026 16.42 WIB

Pemasangan staging **DITUNDA** (Jalur B). Backup logis staging sudah diambil (65 tabel, 66 baris, sesi dikecualikan, SHA-256 `7676b052b9a5d0462cdb9cc7b749e37af58bfdeaccd8ccd1056f6bed43fb8ffd`); berkas disimpan pemilik, tidak di GitHub. Backup objek Storage staging (1 objek, 55 byte) dan latihan restore belum ada. Staging tetap pada Worker `37eb32ba` (build `3e206fe`, 23 migrasi), sementara repo sudah sampai 0048. Web Push nyata ikut ditunda karena butuh build staging baru. UAT HP berlanjut pada build yang ada. **Skor tidak berubah** (61/85); production **NO-GO**.
