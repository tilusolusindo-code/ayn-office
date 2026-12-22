# Kesiapan staging privat V0.9

**Status: URL staging privat sudah tersedia untuk UAT pemilik; pengujian setelah login masih tertunda.** Perubahan dilakukan hanya pada Worker staging dan proyek Supabase Free khusus AYN Office. Production, Rekhastha, branch Codex, URL publik, Cron, dan provider Push tidak disentuh.

## Bukti lokal

- Build dengan `AYN_OFFICE_TARGET=postgres-staging pnpm build` membundel UI Office, manifest dan service worker bersama API PostgreSQL/Hyperdrive. Manifest build membuktikan `runWorkerFirst: true`, binding ASSETS, tanpa binding D1/R2, tanpa Cron, dan dengan workers.dev serta preview nonaktif. Build Office biasa tetap memakai baseline D1/R2; build API-only staging juga tersedia.
- Uji sintetik menolak aset tanpa Access sebelum menyentuh binding atau database; assertion sah dapat membaca aset tanpa membuka koneksi PostgreSQL, dengan `no-store` dan `noindex`. POST ke aset ditolak. Ini menguji perilaku Worker lokal, bukan login Access/MFA di cloud.
- Build opsi Push menolak Hyperdrive runner dan API yang sama. Simulasi tanpa konfigurasi jaringan tidak menghubungi provider Push.
- [Latihan impor terarah](../database/postgres/rehearse-v09.mjs) membuktikan rekonsiliasi dan rollback lokal untuk 13 tabel dan 3 objek sintetis. Keterbatasan histori tercatat di [HANDOFF](HANDOFF.md).

## Baseline cloud sebelum deployment

- Worker staging masih pada deployment sebelumnya `bef22c8d`, versi `f58864c7` (100%). workers.dev dan preview nonaktif; daftar domain Worker dan Cron kosong. Cloudflare Access menunjukkan satu aplikasi staging self-hosted dengan satu kebijakan, tetapi belum ada bukti login ke kandidat ini atau MFA.
- Supabase AYN Office masih mencatat skema sampai `0029–0030`. Artefak baru membutuhkan `0031–0036` yang belum diterapkan. Tidak ada binding atau konfigurasi Hyperdrive khusus runner Push pada inventaris akun AYN. Tidak ada secret Google yang tercatat pada konfigurasi Worker yang dibaca; nilai secret tidak diperiksa atau diekspor.

## Urutan sebelum menyatakan staging siap

1. Tetapkan jalur uji yang tertutup Cloudflare Access, termasuk UAT autentikasi dengan identitas penguji dan MFA. Jangan gunakan workers.dev/preview publik. Pastikan target akun dan kuota Free, serta simpan rollback Worker dan baseline D1/R2.
2. Tinjau dan terapkan `0031–0036` hanya di staging sintetis. Pastikan dua role database terpisah tanpa BYPASSRLS (API dan pemroses), lalu uji koneksi runner melalui Hyperdrive khusus. Jangan pakai role API luas untuk Cron.
3. Uji artefak UI+API pada hostname privat: anonim ditolak; penguji sah mendapat halaman, manifest dan service worker; API memeriksa scope dan akses versi pada dokumen/lampiran; verifikasi rollback ke versi Worker sebelumnya. Mulai tanpa Cron atau panggilan provider.
4. Setelah kontrol akses terbukti, uji fixture Push dan Google pada kredensial/identitas uji yang disetujui. Pasang PWA di Android/iPhone sungguhan dan verifikasi opt-in, pengiriman, klik, pencabutan, serta objek uji dibersihkan. Jangan nyatakan V1 siap sebelum histori yang belum tercakup direkonsiliasi dan rollback cloud terbukti.

## Hasil deployment staging tertutup

- Kandidat `3256302` aktif 100% pada versi `3d82e5a4-a52d-4089-b684-16fd5a84042e`, deployment `7a46fa60-3521-4097-829a-bab200bcab12`. Rollback Worker menuju `f58864c7-cbe1-4534-800b-b6d9dae9cf61`; perubahan SQL staging bersifat tambahan dan tidak di-rollback dengan pergantian versi Worker.
- Supabase Free menerapkan `0031–0036`; 14 tabel baru memiliki RLS. Login runner hanya anggota role pemroses, bukan role API. Koneksi Hyperdrive runner terpisah dengan cache nonaktif. Bucket privat dengan nol objek; Secret Storage diwarisi. Tidak ada panggilan byte end-to-end pada versi baru yang tervalidasi.
- Hostname workers.dev dan preview dinonaktifkan; Cron kosong. HTTP anonim GET health mendapat 404. Tidak ada klaim login, MFA, UI cloud atau pengiriman perangkat yang sudah lolos.
- Aplikasi Access staging hanya mengizinkan pemilik. Prasyarat Independent MFA belum aktif pada akun. Pemilik perlu mengizinkan TOTP di **Zero Trust → Access controls → Access settings**, tanpa memilih penerapan global untuk semua aplikasi. Setelah prasyarat itu terverifikasi, wajibkan MFA pada aplikasi **AYN Office PostgreSQL Staging** saja, lalu uji login/MFA sebelum menyatakan UAT siap. Lihat [prasyarat Cloudflare](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/mfa-requirements/#prerequisites) dan [pendaftaran authenticator](https://developers.cloudflare.com/cloudflare-one/access-controls/access-settings/independent-mfa/#enroll-authenticators).

## Handoff UAT privat

- [Buka staging AYN Office](https://ayn-office-postgres-staging.adityaluthfifatih.workers.dev/). Access hanya mengizinkan identitas pemilik dan mewajibkan Authenticator TOTP khusus aplikasi ini. Audience dan kebijakan Allow tidak berubah. Jangan tambahkan bypass atau tautan preview.
- Verifikasi anonim dari cloud: halaman utama, health API, manifest, dan service worker mengembalikan HTTP 302 ke login Cloudflare Access. Setelah login, pemilik membuka tautan undangan yang diberikan secara privat di browser yang sama dan memilih **Terima undangan**. Jangan simpan kode authenticator, undangan, atau cookie sesi di repo/log.
- Data kerja hanya workspace sintetis. UAT terautentikasi untuk UI/API dan smoke PostgreSQL/Storage, Google, PWA serta Push perangkat nyata masih harus dilakukan. Cron kosong. Jika Access tidak berfungsi, tutup hostname sebelum mengubah kebijakan atau deployment.

## Penerus V1 · staging privat terkini

Kandidat UAT V1 aktif pada branch `feat/v1-release-candidate`, Worker
`cfb3a44a-fce8-415a-bb69-dd21e039bc46`. Sesi dan mandat pemilik yang sudah
ada tetap digunakan. Root, health, manifest, service worker dan logo
anonim diarahkan ke Access; Access satu pemilik dan TOTP tetap wajib.
Tidak ada preview publik, Cron, atau provider nyata. Baseline dan hasil
uji versi terbaru ada di [HANDOFF](HANDOFF.md#deployment-kandidat-uat-v1--19-desember-2026-wib).
UAT terautentikasi harus tetap memakai [skenario sintetis](V1_STAGING_UAT.md).
