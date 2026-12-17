# Testing

| Pemeriksaan | Perintah |
| --- | --- |
| Kompilasi dan tipe | `pnpm typecheck` |
| Lint | `pnpm lint` |
| Unit dan integrasi Hono | `pnpm test` |
| Build React dan Worker | `pnpm build` |
| Smoke desktop dan mobile pada Worker lokal | `pnpm test:e2e` |

Playwright mencakup health, keadaan gangguan dan pemulihan, meta noindex, serta penolakan rute privat yang belum tersedia. Pengujian 404 ini tidak menguji RBAC. Uji login, penyimpanan lintas pengguna, cakupan event, delegasi, kedaluwarsa, snapshot dan cleanup setelah alur terkait tersedia. Simpan hasil aktual di [HANDOFF.md](HANDOFF.md).

Smoke PWA memeriksa manifest dan dimensi ikon, registrasi service worker tanpa Cache Storage, kriteria instalabilitas Chromium, respons tombol instalasi terhadap event browser simulasi, dan panduan Home Screen untuk user agent iPhone. Safari dan izin OS pada perangkat nyata diperiksa sebelum rilis. [Rincian pengujian perangkat](PWA_NOTIFICATIONS_CALENDAR.md#verifikasi-dan-biaya)
