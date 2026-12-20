# QA kandidat AYN Office · 20 Desember 2026 WIB

**Cakupan:** pengujian lokal sintetis saja. Tidak ada staging upload, deploy/rollback, Secret, consent, notifikasi perangkat, Cron, billing atau perubahan branch Codex. Production NO-GO. Jalur dev fixture tetap terpisah dari aplikasi yang dikompilasi.

| Pengujian | Basis dan pin | Hasil dan batas |
| --- | --- | --- |
| Playwright Chromium desktop/mobile · compiled preview | Backend `c0846a4fd7cd316e07f5f2c9c11bbebeebebe091`, frontend/test Codex `f5f0b6ee3a31c5282ea391651f0dc31a07b21356` dipilih via SHA blob | **8/8** filter Agenda, cakupan briefing/retry 503, periode Laporan Eksekutif serta KPI; harness login owner sintetis. Vite dev biasa tidak menyediakan fixture login untuk skenario ini dan bukan bukti error aplikasi. |
| Playwright Chromium desktop/mobile · GIS dev | Pin yang sama, Vite dev dengan inspector opsional nonaktif | **2/2** data Agenda/PORA terpisah, filter rentang WIB (1–32 hari, batas lebih panjang ditolak), wilayah peta/tabel selaras, versi batas/provenance, simulasi coverage. Menutup baseline fungsi V3-10, bukan G09 atau UAT perangkat. |
| Playwright Chromium desktop/mobile · V3 dev bridge | Pin yang sama + dua blob manifest dependency backend `569a574` (`80c54ca2` / `6f6df0df`) | **2/2** sesudah perbaikan direct `zod@4.6.7`; sebelumnya 2 gagal saat import. Menguji empat GET lama dan panel C03/A05 fixture. Belum menguji via UI mutation C02/C04, Annual Report final/PDF/XLSX, atau V2-12. |
| Typecheck, regresi provider, dan build lokal staging-profile | Backend `569a5747c9816937f16bb50c4df9298126c5828b` + 28 blob frontend/test Codex terpilih di `f5f0b6e` | `tsc -p tsconfig.json` exit 0 pada sumber kandidat dan subset tes; jadwal provider **4/4**; build exit 0. Rute continuity PostgreSQL terkompilasi; marker fixture tidak masuk Worker/JS startup. Digest Worker lokal `8629b07ac83c38cb2deda4d6ddfa7acfaae773b4dc9e67b173da38758ffafdce`. Metadata delapan binding hanya fixture shape; Cron, preview, Google/Push mati. Artefak **tidak boleh di-deploy** atau digunakan untuk mengganti konfigurasi staging. |
| Anggaran bundle | Build gabungan di atas, `node tests/tools/office-ui-budget.mjs` | **Lulus** JS 108.443 B / batas 115.000 B; CSS 6.269 B / batas 6.500 B, gzip. Workspace privat tetap dynamic import. |

Shell terisolasi menolak discovery network interface yang dipakai debugger opsional Vite; inspector dimatikan dalam konfigurasi QA lokal, bukan patch pada Codex/Worker. Pengujian negatif sesi/mandat dan regresi HTTP backend ada di [HANDOFF](HANDOFF.md).

## Sebelum satu deployment staging final

1. Tetapkan basis backend terakhir dan SHA Codex; [manifest pin/revisi](CODEX_FINAL_INTEGRATION_PIN.md), jangan ambil ulang helper dengan blob identik. Siapkan UI atau adapter yang benar-benar memakai endpoint operasional, bukan memberi pengguna akses ke fixture.
2. Backend masih perlu menyelesaikan otorisasi asosiasi Campaign per lokasi dan data persisten operasional, konsolidasi tahunan sesuai provenance transfer (tidak menebak total), data/perizinan Dapil resmi, rollback data, dan integrasi provider sesuai gerbang.
3. Jalankan regresi final pada seluruh artefak terintegrasi yang sama; uji manifest, Access/TOTP, audit, rute, label SHA, binding, dan rollback privat. Tidak mengubah staging hari ini hanya karena tes kandidat lokal hijau. UAT fisik digabung setelah kandidat siap, Google live tetap menunggu UAT final serta persetujuan risiko terpisah jika akun pribadi.
