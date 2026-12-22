# Kandidat integrasi akhir Codex: pin tinjauan, belum promosi

Codex `2b8cea0978386454455a5fd71ecdfa15aa49810b` ditinjau terhadap backend `e73570cecf76f82dac2c86018a7320a5f55f5086`. Runbook ini mencatat sumber frontend; **bukan commit kandidat siap rilis**. Saat seluruh backend yang tidak terblokir beres, cek ulang HEAD Codex. Jika sama, buat branch integrasi terpisah berbasis HEAD backend yang lulus. Jika berbeda, periksa hanya delta dan pin SHA baru. Jangan menulis ke branch Codex.

## Manifest overlay

Salin hanya blob berikut dari SHA Codex yang dipin. Tidak ada penghapusan path frontend dalam perbandingan ini. Verifikasi SHA tiap blob setelah membuat tree; jangan salin dokumen/status atau mengambil seluruh branch sebagai basis backend.

- `apps/office/cloudflare.config.ts` · `8248ef80c9c0e11d2fd29bbc25056344ddf2d4d6`
- `apps/office/src/agenda-panel.tsx` · `40461bbd2bf4cd712b32edacd299ba10b525421b`
- `apps/office/src/campaign-register-panel.tsx` · `ae66b2eeae95f49d9e4c1a6e48811feb74d6790a`
- `apps/office/src/executive-agenda-analytics.tsx` · `9800c5ceb6e845e2692a52bbde20e2260e3195da`
- `apps/office/src/executive-report-polish.css` · `ad8954c4aebfe8b1495d9e9a113ea3ad1a3ae9e4`
- `apps/office/src/executive-report.tsx` · `35e7ac95d536b5d0029666cb6f517a414241e145`
- `apps/office/src/executive-snapshot-panel.tsx` · `c8dac397d63fe2b0b4e193348fca6246d701bb3e`
- `apps/office/src/gis-boundary-replay.tsx` · `e8772928032b0f98cd1f6d12f60c6ed84699818a`
- `apps/office/src/gis-layer-data.ts` · `3e7b58e3f22b46330965226f01ba14d825261d88`
- `apps/office/src/gis-panel.tsx` · `12719171ef50755c95315a8687fa7505c97e69cf`
- `apps/office/src/gis-polish.css` · `ad63c6e2dbcccbdddfafee262e258d03f6e7b75d`
- `apps/office/src/main.tsx` · `afcad7c8421988af5a073584b924226ed00257d0`
- `apps/office/src/office-page.ts` · `008947c04a2064d5ff4be0091779157cf6a5a354`
- `apps/office/src/office-summary.tsx` · `4b18c691a5d0b9fd68035d1ecc7504ee68fc7421`
- `apps/office/src/pora-map.tsx` · `356a682f3c872d150d665fe0eecb94fa3019c5f8`
- `apps/office/src/styles.css` · `3bed9fb65734564664b0d02f1342fef44d81347f`
- `apps/office/src/v3-fixture-ui.tsx` · `688d579fa468c83644a8b0ae463644043cdb475c`
- `apps/office/src/workspace-modules.tsx` · `5d9169690335c14c00008d92a894f82be2c1e2f4`
- `tests/e2e/agenda-filter-draft.spec.ts` · `68686075706150a9dda8cd1871c4fc9291e45ded`
- `tests/e2e/day-briefing-coverage.spec.ts` · `494e7772a496d95003b90d399a6e1fbdd30dc0ce`
- `tests/e2e/executive-agenda-analytics.spec.ts` · `b79a523fd1190bd15ad6caae6621d21ac49c78d9`
- `tests/e2e/executive-agenda-period.spec.ts` · `e77e54888c4f6a77f70a4bfccaa0eb9e237ed233`
- `tests/e2e/gis-comparison.spec.ts` · `9cc228fc812bd40f4e1107367b11f28217ac7158`
- `tests/e2e/skip-navigation.spec.ts` · `e51f6bf31ba93c3d23955ba9c0680de85531a152`
- `tests/e2e/v3-local-bridge.spec.ts` · `ba7c2768f57d8d8d0c032e6f315592f5c2c2ea39`
- `tests/unit/gis-layer-data.test.ts` · `5cecebcf30e4bd9a69761c3d63a0396fc59f5e13`

## Verifikasi sebelum satu UAT staging terpusat

- Jangan ulang cherry-pick Analytics `8312d7e` (sumber backend `97231ff`), kontrak register/snapshot `4d4dd9e`, atau provenance GIS `2b8cea0` (sumber `512b705`). Blob yang relevan identik. Pertahankan barrel kontrak dan role/validasi HEAD backend.
- Uji intersep bridge dengan `VITE_AYN_V3_FIXTURES=true pnpm exec playwright test tests/e2e/v3-local-bridge.spec.ts` di Vite **dev**, bukan compiled preview. Jangan teruskan kredensial browser nyata. Jalankan tenant/mandat/sesi benar dan salah, review status/sumber/kadaluarsa, dan mutation fixture baru dari pengujian lokal. Versi staging production-like harus **tidak** menampilkan panel fixture atau membuka route fixture. Jangan menjadikan akses lokal sebagai kriteria operasional selesai.
- Tinjau fokus Agenda (draft/filter, briefing saat cakupan tidak lengkap dan period), analytics, GIS (rentang WIB, halaman/cluster, provenance sintetis), dan aksesibilitas dasar. Codex tidak memiliki panel Annual Report pada SHA ini. UI GIS tidak membuktikan sumber batas resmi atau agregat pemilu.
- Setelah kandidat lengkap (atau blocker manual terpisah), regresi lokal satu kali dan cek bundle/manifest, Access/TOTP, preview nonaktif, Cron kosong, Hyperdrive/runtime/storage tetap dan rollback. Satu promosi staging privat hanya setelah lulus; tidak ada rollout milestone. UAT fisik digabung final. Production tetap NO-GO.

## Delta revisi Codex, belum diuji browser

HEAD Codex bergeser satu commit ke `f5f0b6ee3a31c5282ea391651f0dc31a07b21356`. Tinjauan read-only terhadap backend `336d810e9a50bca8deaf22efbbbb785a5a2d48fb` tidak menemukan konflik schema pada empat GET lama. Dua helper yang disalin Codex identik dengan blob Dot, jangan duplikasi. Panel baru membandingkan coverage kegiatan dan bukti **fixture frontend** tanpa memanggil API V3 berikutnya. Ini tidak membuktikan pemasangan C02, C04, Briefing atau Annual di UI. Pertahankan pin `2b8cea0` sebagai referensi terdokumentasi; jadikan `f5f0b6e` calon pin local hanya setelah E2E dev dan pemeriksaan omisi fixture pada build compiled.

- `apps/office/src/executive-evidence-comparison.tsx` · `3934cfaebf2522e7ef5735bc3a3e3917f3b595fa`
- `apps/office/src/executive-report.tsx` · `a636b0341c057be74b90c5ac0d22f3226b460b96`
- `apps/office/src/gis-activity-coverage.tsx` · `257469247c68863ea7e7299ff8bb59dd707ddc51`
- `apps/office/src/gis-boundary-replay.tsx` · `3590f53d277b1fe8f10048a324aea1ff943930f8`
- `apps/office/src/gis-panel.tsx` · `6e6527d02043323f60de817db3713c312782e966`
- `tests/e2e/v3-local-bridge.spec.ts` · `a66fa1e96dd2a3fc47dff1b6ca63e03d96f1a8c2`


Lihat [hasil QA Chromium dan build lokal](CODEX_CANDIDATE_LOCAL_QA.md). `f5f0b6e` diterima sebagai pin **pengujian lokal** setelah perbaikan dependency backend. Ini belum persetujuan rilis atau pemasangan API fixture baru ke cloud.
