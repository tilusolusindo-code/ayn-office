# Kesiapan staging privat V0.9

**Status: artefak lokal siap diperiksa; staging cloud belum siap UAT.** Pemeriksaan Cloudflare dan Supabase di bawah hanya baca. Tidak ada penerapan migrasi cloud, pengaktifan layanan, perubahan rute, pengiriman Push nyata, atau deployment.

## Bukti lokal

- Build dengan `AYN_OFFICE_TARGET=postgres-staging pnpm build` membundel UI Office, manifest dan service worker bersama API PostgreSQL/Hyperdrive. Manifest build membuktikan `runWorkerFirst: true`, binding ASSETS, tanpa binding D1/R2, tanpa Cron, dan dengan workers.dev serta preview nonaktif. Build Office biasa tetap memakai baseline D1/R2; build API-only staging juga tersedia.
- Uji sintetik menolak aset tanpa Access sebelum menyentuh binding atau database; assertion sah dapat membaca aset tanpa membuka koneksi PostgreSQL, dengan `no-store` dan `noindex`. POST ke aset ditolak. Ini menguji perilaku Worker lokal, bukan login Access/MFA di cloud.
- Build opsi Push menolak Hyperdrive runner dan API yang sama. Simulasi tanpa konfigurasi jaringan tidak menghubungi provider Push.
- [Latihan impor terarah](../database/postgres/rehearse-v09.mjs) membuktikan rekonsiliasi dan rollback lokal untuk 13 tabel dan 3 objek sintetis. Keterbatasan histori tercatat di [HANDOFF](HANDOFF.md).

## Status cloud terbaca

- Worker staging masih pada deployment sebelumnya `bef22c8d`, versi `f58864c7` (100%). workers.dev dan preview nonaktif; daftar domain Worker dan Cron kosong. Cloudflare Access menunjukkan satu aplikasi staging self-hosted dengan satu kebijakan, tetapi belum ada bukti login ke kandidat ini atau MFA.
- Supabase AYN Office masih mencatat skema sampai `0029–0030`. Artefak baru membutuhkan `0031–0036` yang belum diterapkan. Tidak ada binding atau konfigurasi Hyperdrive khusus runner Push pada inventaris akun AYN. Tidak ada secret Google yang tercatat pada konfigurasi Worker yang dibaca; nilai secret tidak diperiksa atau diekspor.

## Urutan sebelum menyatakan staging siap

1. Tetapkan jalur uji yang tertutup Cloudflare Access, termasuk UAT autentikasi dengan identitas penguji dan MFA. Jangan gunakan workers.dev/preview publik. Pastikan target akun dan kuota Free, serta simpan rollback Worker dan baseline D1/R2.
2. Tinjau dan terapkan `0031–0036` hanya di staging sintetis. Pastikan dua role database terpisah tanpa BYPASSRLS (API dan pemroses), lalu uji koneksi runner melalui Hyperdrive khusus. Jangan pakai role API luas untuk Cron.
3. Uji artefak UI+API pada hostname privat: anonim ditolak; penguji sah mendapat halaman, manifest dan service worker; API memeriksa scope dan akses versi pada dokumen/lampiran; verifikasi rollback ke versi Worker sebelumnya. Mulai tanpa Cron atau panggilan provider.
4. Setelah kontrol akses terbukti, uji fixture Push dan Google pada kredensial/identitas uji yang disetujui. Pasang PWA di Android/iPhone sungguhan dan verifikasi opt-in, pengiriman, klik, pencabutan, serta objek uji dibersihkan. Jangan nyatakan V1 siap sebelum histori yang belum tercakup direkonsiliasi dan rollback cloud terbukti.
