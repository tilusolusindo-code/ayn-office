# Handoff Frontend–Backend · V1–V3.3

## Pembagian branch

- Backend: `feat/v2-v3-staging` dari `6e76122`. Dot mengelola domain API, kontrak, GIS/Analytics, database, Worker, dan staging.
- Frontend: `feat/codex-frontend`. Codex mengelola `apps/office`, navigasi dan presentasi; pertahankan design system V1 `3ceab00`.
- Jangan push ke branch satu sama lain. Gunakan schema dan contoh sintetis di bawah untuk development paralel. Kirim SHA frontend + daftar path/API yang dipakai ketika siap review. Sebelum merge: gunakan branch integrasi terpisah, jalankan verifikasi kompatibilitas kontrak dan UAT staging, lalu review bersama. Belum ada merge ataupun izin production.

## Kontrak dan status ketersediaan

| Area | Kontrak untuk frontend | Status |
| --- | --- | --- |
| Agenda V1/V2 | Endpoint Agenda v1 dan perilaku pagination tetap. Mode bulanan yang sudah aktif menggunakan halaman pertama dengan label cakupan. | Tampilan dasar dimulai dari `4bba853`; kandidat terpadu kini `3e206fe`. Jangan ubah makna angka menjadi total jika `next` tidak null. |
| Analytics V3.3 · Agenda kantor | [GET analytics/agenda](API_CONTRACTS.md#v33--analytics-agenda-kantor), `agendaAnalyticsPath`, `agendaAnalyticsQuery`, `agendaAnalyticsResponse` dari `@ayn/contracts`. | Teruji dengan PostgreSQL sintetis dan aktif di staging privat `3e206fe` pada branch integrasi terpisah. UAT autentik belum ditutup; pakai contoh/mocks untuk pengujian lokal. |
| GIS V3.1 | [Kontrak lokasi existing](GIS_AGENDA_CATALOG.md) untuk staging. [Rekonsiliasi geografi fixture](../packages/contracts/src/geographic-history.ts) hanya internal. | Belum ada endpoint Dynamic Dapil, GIS histori, statistik elektoral atau impor batas resmi. Jangan membuka rute rekaan ataupun menganggap fixture sebagai data resmi. |
| Campaign Operations V3.2 | [Kontrak register dan mandat](V3_2_CAMPAIGN_REGISTER_CONTRACT.md), schema dan builder GET. | Adapter fixture PostgreSQL lokal baca-saja teruji, belum tersedia di staging. Tidak ada route tulis, sumber tertaut, coverage atau heatmap. |
| Snapshot/Status Eksekutif V3.3 | [Path, status, dan schema](API_CONTRACTS.md#v33--snapshot-eksekutif-sintetis-kandidat-backend) untuk mock baca-saja. | Router fixture PostgreSQL lokal teruji, belum dipasang di Worker staging atau production. Ini snapshot Agenda kantor, bukan laporan tahunan. |
| Annual Executive Report V3.3 | Analitik Agenda ini boleh jadi sumber terbatas, bukan snapshot laporan atau indikator dampak. | Belum ada endpoint laporan tahunan, PDF/Excel tahunan, manifest snapshot, atau job analitik 03.00 / laporan 06.00 WIB. |

### Contoh Analytics Agenda untuk mock Codex

```json
{
  "metric": "active_office_agenda_starts",
  "coverage": "all_matching_current_rows",
  "timezone": "Asia/Jakarta",
  "year": 2026,
  "cadence": "year",
  "periods": [
    {"key":"2026","from":"2026-01-01","toExclusive":"2027-01-01","count":3}
  ]
}
```

- Gunakan sesi dan fetch same-origin dengan `cache: 'no-store'`. Jangan simpan respons privat di localStorage atau cache PWA.
- Buat state loading, error, kosong dan non-otorisasi terpisah. **Nol pada respons 200** berarti tidak ada baris aktif yang cocok dalam database saat itu; 401/404/503 bukan nol. Jangan jatuhkan diam-diam hitungan parsial frontend ke angka total.
- Tampilkan tahun dan periode WIB, serta jelaskan bahwa statistik ini merangkum entri Agenda kantor yang **dimulai** pada periode pilihan dan masih aktif. Jangan interpretasikan angka sebagai dampak program, dukungan politik atau indikator cakupan geografi.
- Pertahankan fallback saat endpoint tidak tersedia. UAT autentik kandidat masih terbuka.

## Gerbang sebelum integrasi

1. Samakan commit backend/frontend dan daftar kontrak yang dipakai; pertahankan fallback bila backend staging belum diperbarui.
2. Jalankan tes kontrak serta izin (pimpinan/PA, role lain, workspace lain, sesi dicabut), data nol vs gagal, tanggal WIB dan layout HP. Lakukan smoke staging privat tanpa mengubah Access, Cron atau binding.
3. Sumber geografi resmi/versioning, persetujuan indikator laporan, akun Google, Web Push perangkat, scanner dan histori/cutover tetap berada di [satu checklist manual](V1_V3_MANUAL_GATES.md). Production **NO-GO**.
