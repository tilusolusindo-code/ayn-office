# Kandidat staging privat · Codex 515cdd0

Basis backend: `4d2402c7b1f0ee81f6305768c314faa248fa321e`; kode backend terakhir sebelum integrasi `941165b`. Sumber frontend dipin ke `515cdd09bb7f272004e81ea535675b2daf348907` (perubahan frontend/tes Codex `4a19dde` dan `515cdd0`). Kandidat memakai sembilan blob sumber/tes Codex persis, tanpa mengedit desain atau branch Codex. Titik temu `6e76122`. Enam blob API/kontrak/tes dari `8312d7e` identik dengan patch `97231ff` di sisi backend: keduanya dibandingkan, API hanya diambil dari basis backend; tidak cherry-pick ulang. HANDOFF Codex tidak menimpa riwayat backend.

Verifikasi lokal pada gabungan tepat ini: 4 tes HTTP Analytics dengan PostgreSQL fixture/role terbatas dan 6 skenario browser desktop + seluler (analitik/periode lama/skip keyboard), lint, typecheck, kandidat build tanpa Google/Push live, serta budget UI **104.882 B JS/6.269 B CSS gzip**. Worker bundle SHA-256 `d66ad1dc5848206ca99f832a38ccbcb51a7a6cd23ef82b319b59eac4b611d073`.

Untuk staging: hanya Worker yang sudah ada dan Access satu email + TOTP. Isi database, binding, kebijakan Access, preview dan Cron tidak diubah; semua jadwal (termasuk 03.00/06.00 WIB) tetap **nonaktif**. Smoke anonim memeriksa redirect, berbeda dari UAT autentik. Jalur UAT: Laporan Eksekutif → Analitik agenda kantor → Bulanan/Kuartalan/Tahunan. Periksa 12/4/1 bucket WIB, kosong ≠ error, PIC hanya pimpinan/PA. Retest keyboard lewat tautan aksesibilitas dan cek sejarah browser. Jangan ulang Storage atau pemasangan PWA tanpa regresi.

[85 kriteria](V1_V3_ACCEPTANCE_MATRIX.md) · [gerbang manual](V1_V3_MANUAL_GATES.md) · [kontrak Codex](CODEX_FRONTEND_API_HANDOFF.md). Production **NO-GO**.
