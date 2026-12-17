# Testing

| Pemeriksaan | Perintah |
| --- | --- |
| Kompilasi dan tipe | `pnpm typecheck` |
| Lint | `pnpm lint` |
| Unit dan integrasi Hono | `pnpm test` |
| Build React dan Worker | `pnpm build` |
| Smoke desktop dan mobile pada Worker lokal | `pnpm test:e2e` |

Playwright mencakup health, keadaan gangguan dan pemulihan, meta noindex, serta penolakan rute privat yang belum tersedia. Pengujian 404 ini tidak menguji RBAC. Uji login, penyimpanan lintas pengguna, cakupan event, delegasi, kedaluwarsa, snapshot dan cleanup setelah alur terkait tersedia. Simpan hasil aktual di [HANDOFF.md](HANDOFF.md).
