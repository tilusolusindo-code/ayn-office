# Staging privat · verifikasi cloud kandidat b435310

**HOLD untuk promosi, production NO-GO.** Kandidat `b43531074b714c1400f4434e2933edf19af4743d` sudah dibangun dengan binding staging yang diverifikasi, tetapi belum diunggah atau menerima trafik. Build aktif masih [3e206fe](https://ayn-office-postgres-staging.adityaluthfifatih.workers.dev/?build=3e206fe). Parameter URL bukan bukti versi.

## Bukti mandiri

- Target terlihat pada akun Cloudflare pribadi AYN. Hyperdrive aplikasi mengarah ke Supabase `nscbitmsewmixfcojaka` sebagai `ayn_app_staging`; runner terpisah dan bukan login aplikasi. Worker production yang disyaratkan repo tidak ditemukan di kedua akun yang terhubung. Ini bukan audit akun tak terlihat. Skema `ayn_office` tidak diberikan ke Data API; bucket tetap privat.
- Worker aktif versi `37eb32ba-88ad-4673-8d69-a65da42c99e3`, deployment `8ed3945e-0fd8-4368-a44d-2b918b419063` (100%); versi ini adalah titik rollback Worker berikutnya, belum diuji ulang karena tidak ada promosi. Satu Allow pemilik + TOTP. Preview mati, Cron kosong, Google dan Push live tidak dipasang. Empat GET anonim (/; /api/v1/health; /manifest.webmanifest; /sw.js) semuanya 302 ke Access yang tepat.
- DB staging memakai 0037. SQL 0038–0047 dipin ke blob GitHub `b435310` dan seluruh DDL aditif dijalankan di transaksi dengan lock/time limit, lalu `ROLLBACK`. Uji cloud memeriksa RLS 13 tabel, larangan mutasi/grant publik serta grant spesifik per fungsi/kolom. Sidik katalog relasi, fungsi, policy; jumlah objek privat; ketiadaan fixture dan objek kandidat sama sebelum/sesudah. Percobaan simulasi sesi ditolak oleh PostgreSQL karena konektor administrator tidak berhak `SET ROLE ayn_app_staging`; transaksi itu batal. Pemeriksaan sukses yang terpisah hanya DDL/grant, bukan autentikasi login atau bukti restore.
- Pemeriksa profil build menolak hanya `invalid-migration-receipt` (diharapkan pada skema belum dipromosikan). Berkas indeks diberi label commit sumber; rincian hash [artefak lokal](STAGING_B435310_ARTIFACT_SHA256.json). Worker SHA-256 `bf53448ed11ab177e9205e0e24d46323aac33fa10d69cdc29e98dc5224b18e90`; startup 113.436 B JS / 5.655 B CSS gzip. Tidak mengulang suite lokal yang telah sah.

## Urutan lanjut

1. Verifikasi backup staging yang nyata, penyimpanan privat, dan pemulihan terisolasi (DB dan, bila dibutuhkan pemulihan objek, Storage terpisah). Supabase Dashboard meminta sesi pemilik; lihat [panduan backup resmi](https://supabase.com/docs/guides/platform/backups). Jangan menyalin data/kredensial ke chat, mengubah paket, memulihkan ke project aktif, atau menganggap fingerprint sebagai backup.
2. Sesudah backup/rollback terbukti, terapkan 0038–0047 ke staging terisolasi saja; jalankan probe katalog dari **login aplikasi langsung** (bukan konektor admin/SET ROLE), catat receipt v5 serta SHA migrasi sumber. Jika jalur autentik tidak tersedia, jangan alihkan trafik.
3. Verifikasi versi kandidat dengan binding yang dipin, Access/secret diwarisi, preview/Cron/provider live tidak diaktifkan. Promosikan staging saja setelah receipt valid, ulang empat smoke anonim pada pass yang tepat dan uji rollback Worker ke versi sebelumnya tanpa menurunkan skema. Konfirmasi label build baru di UI sebelum mengirim URL UAT.
4. UAT pemilik dengan TOTP, lalu identitas sintetis kedua dengan mandat minimum yang disetujui terpisah. Uji tiga alur delta: batas akses dan pencabutan; filter/keyboard tanggal pada Android/iPhone; arsip/LPJ berizin termasuk PDF/XLSX dan audit. Jangan ulang instalasi PWA atau Storage kecuali ada indikasi regresi. Gerbang lain: [checklist manual](V1_V3_MANUAL_GATES.md).

Tidak ada migrasi permanen, upload Worker, perubahan Access, provider, Cron, tagihan, Rekhastha atau production. Matriks tetap **58,5/85 (69%)**.
