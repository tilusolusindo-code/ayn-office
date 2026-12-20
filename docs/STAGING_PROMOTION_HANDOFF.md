# Persiapan promosi staging privat · Dot dan Codex

**Keputusan saat ini: HOLD staging kandidat, production NO-GO.** Kandidat setelah PR #1 memakai [urutan 0038–0048 dan receipt v7](STAGING_PR1_0048_RELEASE.md). Bagian di bawah merekam persiapan sebelumnya untuk `b435310`/v6; jangan mengambil pin historis untuk build PR #1. Build terakhir yang terverifikasi menerima trafik adalah `3e206fe`; kandidat aplikasi tetap `b43531074b714c1400f4434e2933edf19af4743d` sampai ada perubahan kode aplikasi. Perubahan tool pemeriksaan rilis ini tidak mengubah Worker, artefak, DDL, data, akses, atau binding.

Uji terfokus lokal: **8/8 lulus** pada Node test dan PGlite, termasuk penolakan receipt lama, role runner, grup NOLOGIN, dan sesi administrator yang hanya mengganti role. Tidak mengulang regresi aplikasi, latihan backup, atau UAT.

## Pembagian kerja

- **Codex, branch terpisah:** backup aktual PostgreSQL dan objek Storage privat dari proyek AYN Office serta restore di target terisolasi. Handoff cukup berupa commit, waktu, identitas sumber/jenis tujuan, cakupan, bukti penyamaan, sinyal backup tersedia dan batasannya. Jangan taruh dump, nama objek atau data privat, kredensial, atau URL bertoken di GitHub.
- **Dot, branch integrasi:** review bukti Codex, verifikasi migrasi/runtime, promosi dan pengujian. Jangan mengekspor lagi kecuali ada perbedaan cakupan, hash, periode atau bukti lain yang tidak cocok. Bukti fixture dan TOC arsip saja bukan backup aktual yang pulih.
- Matriks penerimaan produk dan gerbang rilis bukan sama: **58,5/85 (69%)** sampai hasil baru memenuhi acceptance criteria. [Runbook pemilik](OWNER_ACTION_RUNBOOK_V1_V3_3.md) berlaku untuk gerbang lain.

## Urutan verifikasi dan titik berhenti

| Urutan | Bukti yang harus diperiksa | Jika belum valid |
| --- | --- | --- |
| 1 · review Codex | Target sumber benar; inventaris backup/restore staging aktual cocok untuk tabel dan objek privat; data/skema, RLS/grant/role, serta verifikasi byte Storage dan isolasi tujuan tercatat; tidak ada restore ke sumber; paket Rp0. | Jangan terapkan DDL permanen atau ajukan deployment. |
| 2 · persiapan migrasi | SHA kandidat dan urutan 0038–0047 cocok dengan byte sumber; versi Worker rollback dipin ke versi yang **sedang** menerima trafik; kondisi Access/TOTP, preview, Cron, Google/Push live dan konfigurasi biaya diverifikasi. | Jangan mengandalkan parameter build URL, status lama, atau versi terakhir diunggah bila bukan deployment aktif. |
| 3 · migrasi dan login runtime | Terapkan DDL yang dipin ke staging saja, tanpa mengubah kredensial atau memberikan keanggotaan tambahan. Jalankan `staging-v33-catalog-probe.sql` dalam `BEGIN READ ONLY` melalui koneksi yang secara independen diketahui mengarah ke Hyperdrive/project staging. `session_user` dan `current_user` harus sama dengan `ayn_app_staging`, dengan grant dari grup NOLOGIN `ayn_staging_iam_agenda`. Kedua identitas dicatat dari keluaran probe, bukan ditulis berdasarkan dugaan. | Jangan memakai konektor admin, `SET ROLE`, role runner/probe, atau password yang dibagikan. Jika login asli belum bisa diperoleh, hentikan promosi dan catat perbedaan. |
| 4 · pemeriksaan artefak | Receipt **v6** internal mencatat `target.grantRole`, `target.runtimeSessionUser` dan `target.runtimeEffectiveUser`, hasil kontrol, waktu dan SHA migrasi. Jalankan pemeriksa offline atas artefak, input Access yang dipin, dan receipt. Keberhasilan bentuk receipt tidak mengotentikasi isinya atau mengizinkan deployment. Review asal bukti sebelum mengambil keputusan. | Jangan membuat receipt dari fixture, cek DDL rollback saja, atau nilai boolean yang tidak disaksikan. |
| 5 · promosi privat | Pertahankan Access milik owner + TOTP, Secret Storage, Hyperdrive staging, preview/Cron off dan provider live off; jangan menyentuh Rekhastha. Pastikan versi aktif dan label aplikasi cocok dengan kandidat. Setelah ada perubahan jaringan yang nyata, uji jalur anonim tidak bocor. Kegagalan kritis: pulihkan **trafik Worker saja** ke versi rollback, jangan downgrade skema atau restore ke sumber. | Jangan kirim URL sebagai kandidat baru sebelum verifikasi sukses. |
| 6 · UAT terarah | Setelah link baru siap, login pemilik; uji RBAC/mandat identitas uji kedua dengan izin minimum terpisah, delta fokus/tanggal di HP, dan LPJ/PDF/XLSX serta audit. | Jangan mengklaim UAT lulus dari redirect anonim atau mengulang Storage/PWA yang sudah lulus tanpa regresi. |

[Latihan cloud sebelumnya](STAGING_B435310_CLOUD_REHEARSAL.md) dan [latihan backup sintetis](STAGING_RP0_BACKUP_RESTORE.md) tetap historis. Catatan lama yang menyebut receipt v5 berlaku untuk pemeriksa pada saat itu, bukan gerbang kandidat sekarang.
