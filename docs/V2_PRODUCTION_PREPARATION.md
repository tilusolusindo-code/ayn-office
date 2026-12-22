# AYN Office V2 · lembar kesiapan production (offline)

Status dokumen: **persiapan, belum ada keputusan go-live**. Ini melengkapi [profil build production](V1_PRODUCTION_BUILD.md), [gerbang rilis](V1_RELEASE_GATE.md), dan [gerbang lampiran](V1_PRODUCTION_ATTACHMENT_GATE.md), bukan menggantikannya. Jangan memakai checkout, mock, atau kelulusan build sebagai bukti deployment production. Pertahankan rute privat staging untuk UAT; persetujuan desain bukan izin aktivasi production.

## Matriks bukti konfigurasi

Isi status **belum tersedia**, **terverifikasi**, atau **gagal**. Catat tanggal, pemeriksa, dan lokasi bukti privat; jangan menyimpan nilai Worker Secret, token, atau kredensial ke GitHub/chat. Jangan menyalin variabel staging ke profil production.

| Kebutuhan | Verifikasi tanpa perubahan (jika target sudah ada) | Bukti yang disimpan |
| --- | --- | --- |
| Akun Cloudflare/Worker | Cocokkan akun dengan pemilik dan Worker persis `ayn-office-postgres-production`. Jangan menganggap Worker produksi Rekhastha, worker staging, atau 404 sebagai rollback. | Status Worker dan nama target. |
| Hostname privat | Sepakati satu HTTPS hostname production. `productionOrigin` menolak wildcard, port, path, dan domain publik preview. Cocokkan hostname dengan Access app yang dimaksud. | Konfirmasi origin persetujuan dan status rute; jangan membuka rute untuk mengambil bukti. |
| Cloudflare Access | App production harus memiliki audience yang berbeda dari staging, kebijakan tertutup, dan MFA. `ACCESS_TEAM_DOMAIN` saja bukan bukti kebijakan. Audit tindakan default-deny, keanggotaan, dan isolasi pada kandidat yang sudah diotorisasi. | Referensi aplikasi/policy, bukti UAT per mandat, dan bukti yang hanya mencatat status bila autentikasi gagal. |
| PostgreSQL | Cocokkan tujuan Hyperdrive dan role runtime dengan proyek/database production yang disepakati; ID yang berbeda saja bukan bukti database berbeda. Role, izin minimum, backup, dan restore rehearsal harus dibuktikan. | Pemetaan resource dalam kanal privat, status backup, bukti restore pada target terisolasi. |
| Kendali publikasi | Konfigurasi awal memiliki `workersDev:false`, `previewUrls:false`, dan aset `runWorkerFirst:true`; jangan buat jadwal, rute, atau binding provider demi mengambil bukti. | Diff yang memperlihatkan konfigurasi, status deployment/rute/Cron dari API baca saja setelah resource tersedia. |
| Versi pemulihan | Bila belum ada Worker production, tidak ada versi production yang dapat di-pin. Tentukan fallback pertama secara eksplisit. Rollback Worker staging bukan rollback data, schema, objek Storage, atau sistem eksternal. | Versi sebelumnya, strategi pertama tanpa versi production, cut-off penulisan, dan titik rekonsiliasi yang disetujui. |

### Build lokal: kontrak input, bukan kredensial

Lihat perintah dengan nilai sintetis di [V1_PRODUCTION_BUILD.md](V1_PRODUCTION_BUILD.md). Gunakan `AYN_OFFICE_TARGET=postgres-production`, `AYN_PRODUCTION_ACCOUNT_ID`, `AYN_PRODUCTION_HYPERDRIVE_ID`, `AYN_PRODUCTION_ACCESS_TEAM_DOMAIN`, `AYN_PRODUCTION_ACCESS_AUDIENCE`, dan `AYN_PRODUCTION_ORIGIN`. Input salah harus gagal, bukan fallback D1/R2. Catat target, SHA build, hash artefak, hasil pengujian, dan apakah resource cloud belum ada. Hasil build sintetis hanya membuktikan jalur perakitan, bukan konfigurasi target maupun akses cloud.

## Sakelar produksi yang tetap tertutup

- `APP_MODE=production`; `ENABLE_DEMO=false`. Flag simulator Push, transport browser, dan Google staging tetap absen/false. Jangan pasang runner Push pada Worker UI/API produksi tertutup.
- Google, Push dan Storage ditolak oleh profil saat ini bahkan jika konfigurasi provider baru setengah terpasang. Jangan masukkan secret, binding, atau ID provider sebagai persiapan pasif pada Worker tersebut. Aktivasi memerlukan perubahan terpisah yang ditinjau dengan bukti UAT dan batas biaya.
- Lampiran tetap gagal-tertutup sampai scanner privat, provenance terhadap byte yang sama, kuota atomik, kontrol unduh, retensi, dan cleanup diaudit pada lingkungan yang disetujui. Bucket privat saja tidak menutup gerbang.
- Cutover histori tidak dijalankan tanpa keputusan ruang lingkup, snapshot/restore yang diverifikasi, rekonsiliasi baris/audit/saldo/byte, dan instruksi penanganan penulisan sejak snapshot.
- Tanpa rollout terotorisasi, jangan membuat Worker produksi atau resource baru, mengubah rute, Access, Cron, binding, secret, DB, Storage, atau memasang paket berbayar.

## Bukti keputusan (template operator)

```text
SHA sumber / hash build:
UAT staging, versi dan perangkat:
Origin produksi serta bukti Access / MFA:
Project DB, role runtime, backup, restore rehearsal (referensi privat):
Provider aktif yang disetujui (kosong bila tertutup):
Cakupan histori / snapshot cutoff / hasil rekonsiliasi:
Versi rollback atau fallback rilis pertama:
Pemeriksa, waktu, bukti, status setiap gerbang:
Persetujuan langkah deployment/cutover yang spesifik:
Keputusan: NO-GO sampai setiap risiko/pending ditutup atau target rilis terbatas disetujui eksplisit.
```

Persetujuan rilis terbatas tidak membolehkan penghapusan kontrol autentikasi, default-deny, atau publikasi data yang belum direkonsiliasi. Jika biaya belum bisa dipastikan Rp0, target ambigu, izin belum ada, backup/restore tak terbukti, atau gerbang keamanan gagal: **NO-GO**. Hentikan proses sebelum mutasi cloud.
