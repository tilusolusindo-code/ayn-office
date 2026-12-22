# Preflight metadata penyedia staging

Jalankan `node tools/release/staging-provider-preflight.mjs < evidence.json`
sebelum membuka jendela UAT provider. Tool berjalan offline, tidak membuka
connector/dashboard, tidak mengaktifkan provider/Cron, dan hanya melaporkan
kode hasil. Isi file lokal dari verifikasi dashboard/manifest; jangan
commit file evidence, nilai secret, role password, token atau identitas.

| Field | Bukti yang dicatat |
| --- | --- |
| `accountId`, `worker`, `origin`, `mode` | Target staging yang sudah digunakan; origin URL utama tanpa slash terakhir, mode `development`. |
| `accessPrivacyConfirmed`, `totpRequired`, `previewUrls` | Boolean dari pemeriksaan kebijakan Access terbatas, MFA TOTP dan URL preview. Nilai yang diharapkan: true, true, false. |
| `currentCron`, `rollbackVersion` | Trigger saat ini harus masih kosong `[]`; UUID versi rollback yang telah diverifikasi. |
| `flags` | Toggle kandidat dari manifest Worker, sebagai boolean: `ENABLE_POSTGRES_STAGING_GOOGLE` dan/atau `ENABLE_WEB_PUSH_TRANSPORT`. Push juga menuntut `ENABLE_PUSH_SIMULATION` dan `ENABLE_DEMO` true. |
| `secretBindingNames` | Hanya nama binding bertipe secret, bukan objek/nilai. Sertakan `SUPABASE_STORAGE_SECRET_KEY`; saat Google aktif sertakan tiga nama `GOOGLE_*`, saat Push aktif tiga nama `WEB_PUSH_VAPID_*` sesuai [panduan provider](STAGING_PROVIDER_UAT.md). |
| `oauthRedirectUri`, `googleConsoleRedirectUri` | Jika Google aktif, dua nilai harus tepat URL canonical staging dengan path `/`; tanpa query/fragment. |
| `httpHyperdriveId`, `runnerHyperdriveId`, `runnerRoleMembershipConfirmed` | ID HTTP staging, ID runner staging yang lain, dan konfirmasi role login runner memang anggota role terbatas runner (khusus Push). |
| `knownProductionHyperdriveIds` | Bila sudah ada, daftar semua ID Hyperdrive production yang diketahui; tidak boleh sama dengan ID staging. |

`ready:true` hanya berarti metadata cocok. Ini bukan pemeriksaan keabsahan
secret, reproduksi audit role, consent Google, pengiriman Web Push, bukti
fisik PWA, atau izin mengubah konfigurasi. Ikuti [checklist UAT pemilik](V1_OWNER_UAT.md)
dan [rollback terverifikasi](V1_STAGING_UAT.md). Untuk tes lokal:
`node --test tests/tools/staging-provider-preflight.test.mjs`.

ID Hyperdrive HTTP dan runner dipin pada binding staging yang terverifikasi.
Jika staging sengaja dirotasi, verifikasi ulang scope SQL dan ubah pin lewat
checkpoint terpisah; ID berbeda tidak dianggap aman otomatis.

Untuk Push nyata, metadata harus menyertakan `pushUatStartAt` dan
`pushUatEndAt` dalam UTC kanonis `YYYY-MM-DDTHH:mm:ssZ`. Maksimal 60
menit, harus belum habis, dan mulainya tidak lebih dari 24 jam setelah
preflight. Nilai harus sama dengan binding build yang akan diaudit.
Google-only tidak membutuhkan jendela Push.
