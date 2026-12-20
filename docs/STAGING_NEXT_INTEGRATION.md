# Kandidat staging berikutnya · rencana integrasi

Staging aktif tetap `3e206fe8c9ac2d5d99128c86dfa4f164cdb563f9`. Backend acuannya HEAD `feat/v2-v3-staging` beserta matriks dan HANDOFF terbaru; jangan kembali ke `941165b`. Kandidat tulisan ini hanya **pinned review** `d040fde3074b45a92a523dca33da2b7d9397327c`, bukan klaim HEAD Codex atau izin promosi. HEAD Codex sudah terlihat bergerak ke `9e04419` saat review; verifikasi lagi checkpoint yang dimaksud sebelum menyusun kandidat final.

## Pilihan delta yang aman pada pin d040fde

Review exact blob terhadap source staging: `apps/office/cloudflare.config.ts`; `apps/office/src/{executive-agenda-analytics.tsx,executive-report-polish.css,executive-report.tsx,gis-boundary-replay.tsx,gis-panel.tsx,gis-polish.css}`; `tests/e2e/{executive-agenda-analytics.spec.ts,gis-comparison.spec.ts}`. Pertahankan docs, kontrak backend, khususnya barrel `packages/contracts/src/index.ts` versi Dot. Lima blob Analytics spesifik dan router staging sama, sementara barrel backend sudah menambah ekspor V3.2/V3.3; jangan cherry-pick commit API atau timpa barrel dari Codex. Jangan ubah branch Codex atau merge ke main.

## Gerbang promosi privat

1. Pin checkpoint frontend yang siap; susun hanya exact delta ke branch kandidat terpisah ke atas backend terbaru. Uji profile build staging dengan konfigurasi conditional import dan bandingkan key bindings, jadwal (nol) dan preview (off); jangan pakai konfigurasi lokal/production.
2. Jalankan tes terfokus Analytics Agenda, GIS comparison, dan regresi panel Agenda lama jika tidak tercakup; typecheck, lint perubahan dan budget awal. Skenario Codex yang sudah lulus pada branch asal tidak dianggap bukti exact build gabungan.
3. Uji API V3.2/V3.3 dengan `openV3CodexApiFixture` lokal; belum ada pemasangan router pada staging. Backend fixture tidak boleh dianggap data cloud/published annual KPI. Bila diminta promosi, verifikasi Access privat dan rollback, lalu minta hanya UAT alur yang berubah. Jangan mengulang UAT Analytics Android yang terdokumentasi jika perilaku periode tidak berubah.

Tidak ada merge, deployment, pembayaran, jadwal cloud, atau migrasi data nyata dalam review ini. GIS masih simulasi sintetis; grafik/KPI bukan Annual Executive Report terbit. Production **NO-GO**.

## Hasil setelah review

[Kandidat `4927624`](https://github.com/tilusolusindo-code/ayn-office/blob/4927624d790a7db92434a5a48814884d73c94578/docs/STAGING_CANDIDATE_D040FDE.md) dibangun dan teruji, belum dipromosikan. Staging tetap `3e206fe`.
