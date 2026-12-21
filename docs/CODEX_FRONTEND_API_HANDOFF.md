# Handoff Frontend–Backend · V1–V3.3


## Secure File Gateway · integrasi UI kandidat lokal

Modul arsip Sekretariat dan laporan PORA memakai endpoint `.../:id/attachments?version=<versi persis>` pada konstruktor development loopback `passiveArchiveGateway:true`, bukan deployment. Mulai hanya dengan allowlist `.txt` UTF-8, maksimal 64 KiB. `POST` multipart field `id` UUID dan `file`; 201 sealed / 200 replay, 422 blocked dengan alasan terkode, 409 konflik, 429 kuota, 503 proses gagal, 404 scope tidak ditemukan. Ambil ulang status lewat GET: `{canUpload,entries:[{id,name,size,status,reason,policy,createdAt,checkedAt}]}`. Pemilik izin lihat dokumen dapat melihat sealed; pengunggah dan Pimpinan sesuai mandat juga dapat meninjau karantina/gagal. Jangan kirim key, URL objek, digest atau file ke AI eksternal.

Tampilkan tombol preview/download hanya untuk `sealed`. Preview pakai `GET .../attachments/:id/preview?version=...` lewat iframe sandbox tanpa `allow-scripts` dan tanpa `allow-same-origin`, atau tampilkan halaman backend pasif langsung. Jangan render HTML mentah via `dangerouslySetInnerHTML`, jangan pakai blob/file asli untuk inline preview. `/download` terpisah untuk pengguna yang benar-benar meminta unduh. Gunakan teks tampilan biasa dan state kosong/tidak berizin/gagal sesuai design system. Jangan hidupkan staging, production atau backend pihak ketiga.


## Calendar · seri seharian permanen dan integrasi UI

- **Discovery:** `POST /changes/series-discovery` memakai `{fromDate,toDateExclusive}` dan mengembalikan `{series:[{seriesId,title,shape}],complete}`. Hanya kalender sekunder yang dipin, terverifikasi owner dan memakai `Asia/Jakarta`; parent privat/managed atau tidak terverifikasi dikecualikan. Hasil berlabel terpotong jika mencapai batas; persempit jendela. UI tidak perlu mengetik ID sendiri.
- **Seharian berulang:** `POST /changes/recurring-day-preview` menerima `{seriesId,fromDate,toDateExclusive}`, rentang maksimal 32 hari sipil. Kejadian confirmed memberi `id,revision,title,originalStartDate,startDate,endDateExclusive,status`; cancelled hanya identitas dan status, tanpa revision atau judul. `POST /changes/recurring-day-import` memakai input yang sama ditambah `mandateId,consent:true,selected:[{id,revision}]` (maksimal 20). 201 untuk ada salinan baru, 200 jika seluruh batch merupakan salinan yang sudah ada; 409 bila revisi/cakupan bermasalah atau ada benturan jenis. Respons `{entries:[{id,officeEntryId,status}]}`. Ini **bukan** ID agenda bertimestamp; baca dari `GET /all-day/imports` dengan mandat dan jendela tanggal.
- **Perilaku UI:** tampilkan tanggal lokal sipil, jangan konversi ke app midnight, dan hari terakhir di layar adalah sehari sebelum `endDateExclusive`. Jangan izinkan impor dari preview yang terpotong atau cancelled. Upload hanya pilihan ID+revision dan consent eksplisit; GitHub branch UI terpisah. Perubahan jadwal di Google tidak mengubah identitas asli atau menimpa salinan lama. Tidak ada write balik Google, Cron, atau jalur cloud aktif. Route dapat diuji menggunakan fixture dengan `googleRecurringImports:true, googleRecurringDayImports:true, googleAllDayImports:true` pada konstruktor development loopback, setelah kedua proposal SQL dimuat pada database sintetis.

## Calendar · impor permanen seri bertimestamp pada kandidat lokal

- Jalur development loopback yang diaktifkan eksplisit menambahkan `revision` untuk kejadian confirmed di `POST /changes/recurring-preview`. `POST /changes/recurring-import` menerima `{seriesId,from,toExclusive,mandateId,consent:true,selected:[{id,revision}]}`, maksimal 20 kejadian dalam jendela 32 hari. Rute membaca ulang provider yang dipin, menolak halaman terpotong, revisi usang, kejadian batal dan akses yang hilang; permintaan tidak boleh membawa judul atau waktu buatan browser.
- Respons `{entries:[{id,agendaId,status}]}`; 201 jika ada impor baru, 200 jika semua sudah tersimpan, 409 untuk konflik seluruh kelompok. Salinan menjadi Agenda kantor dengan audit dan linkage impor native; tidak dapat dikirim balik sebagai event baru. Identitas asli seri/slot disimpan sehingga pindah waktu tidak membuat duplikat atau menulis ulang salinan. Satu sumber tidak dapat diimpor sebagai seharian, bertimestamp biasa, dan berulang secara bersamaan. Tidak menyalin tanpa persetujuan, tidak menjadwalkan Cron, tidak mengimpor seri tanpa batas, dan tidak mengubah data Google.
- Proposal `google_recurring_permanent.sql` bergantung pada proposal seharian. Keduanya di luar ledger otomatis, nonaktif pada Worker bawaan. Belum ada Google live, integrasi UI Codex, bukti UAT eksternal, atau impor recurrence bertipe tanggal saja. Tidak ada perubahan pada frontend, branch Codex, staging, production atau Rekhastha.

## Integrasi backend Calendar setelah `f130fde`

- **Acara seharian:** pada konstruktor PostgreSQL loopback opt-in, `POST /changes/pull?previewAllDay=yes` mengalir dari provider yang dipin ke kandidat seharian dalam transaksi yang sama dengan pembaruan cursor. Hanya sesi, workspace, kalender, generation dan lease yang valid. Pencabutan/reseleksi di tengah fetch menahan halaman dan cursor. Acara privat, perubahan ke jam, pembatalan, atau pull tanpa opt-in membatalkan kandidat lama jika sumber itu muncul; tidak pernah menghapus salinan historis. Proposal menahan satu sumber agar tidak menjadi salinan timed dan date-only sekaligus. API persetujuan dan baca memakai tanggal sipil asli; kode default tidak memasangnya di cloud.
- **Acara berulang:** adapter sekarang dipasang pada `POST /changes/recurring-preview` dengan opt-in konstruktor, nonaktif secara default. Hanya sesi kantor dengan koneksi dan pin yang cocok; grant diperiksa ulang sebelum hasil ditampilkan. ID kejadian yang dipindah tetap sama, hasil terpotong dinyatakan, dan seri tidak ditulis.
- **Kepemilikan:** Dot mengubah core Calendar, proposal PostgreSQL, kontrak, dan tes backend. Tidak ada perubahan pada `apps/office`, tes browser, branch Codex, konfigurasi cloud, atau modul independen Codex. Rute date-only tetap khusus konstruktor development loopback dan proposal tidak ikut ledger migrasi. Jangan aktifkan provider atau promosi staging dari perubahan ini.

Untuk rehearsal, `POST /api/v1/workspaces/:workspaceId/integrations/google/changes/recurring-preview` menerima `{seriesId,from,toExclusive}` (rentang timestamp sampai 32 hari, Origin sama). `seriesId` hanya dari fixture/rujukan administratif yang sah; belum ada UI discovery. Respons `no-store` `{complete,occurrences}`; tiap item punya `id` lokal yang bukan ID impor/provider dan `originalStartAt`. Status `confirmed` membawa `title`, `startsAt`, `endsAt`; `cancelled` hanya membawa identitas dan status. UI tidak boleh menganggap hasil parsial atau ID yang tidak muncul sebagai pembatalan. Tidak ada impor seri atau perubahan Google.

## Calendar · pembagian kerja Dot / Codex, 20 Desember 2026

- **Dot memiliki** SQL, adapter/provider, rute server, kontrak pada `packages/contracts/src/google-all-day-import.ts` dan pengujian unit/integrasi HTTP/DB. **Codex memiliki** `apps/office/**`, integrasi state UI, pengujian Playwright/browser, dan bukti UAT visual. Jangan cherry-pick frontend pada branch Dot atau mengaktifkan rute dari UI. Koordinasi status melalui dokumen ini dan commit, bukan merge otomatis ke main.
- API date-only merupakan **rehearsal lokal**, diawali path `/api/v1/workspaces/:workspaceId/integrations/google/all-day`. `GET /candidates?mandateId=…` membaca kandidat sintetis yang terkini: `{ entries: [{id,revision,title,startDate,endDateExclusive}],truncated }`. `POST /imports` menerima hanya `{mandateId,candidateId,revision,consent:true}`, bukan judul, tanggal, URL, kalender atau ID Google dari browser. 201 baru, 200 replay yang sama, 409 saat versi/izin sumber berubah atau sudah ada impor lain. `GET /imports?mandateId=…&startDate=…&endDateExclusive=…` membaca overlap maksimal 31 hari, termasuk entri lintas tahun, `{entries:[{id,title,startDate,endDateExclusive}],truncated}`. 404 untuk mandat/workspace tidak sesuai; 401 bila assertion atau cookie tidak ada. Semua tanggal sipil `YYYY-MM-DD`, akhir eksklusif. Jangan mengubah tanggal sipil menjadi jam midnight WIB dan jangan tampilkan data sumber internal. Bukan rute Worker staging, feature flag, atau migrasi online.
- **Dependensi aktivasi:** pemasukan kandidat dari page Google yang sah harus satu batas transaksi dengan snapshot lease/generation; deduplikasi atomik dengan jalur timed harus dua arah. Lanjutkan pengikatan ke panel Agenda hanya melalui fixture/kontrak lokal, jangan menganggap data sintetis sebagai izin provider atau closure V1-05.

- **Acara berulang bertimestamp:** `readTimedGoogleOccurrences({pinnedSecondaryCalendarId,connectionCalendarId,seriesId,from,toExclusive},readEventJson)` adalah adapter *server*, bukan endpoint browser. [Google Events: instances](https://developers.google.com/workspace/calendar/api/v3/reference/events/instances) memperluas recurrence di provider. Batas 32 hari dan paling banyak dua halaman (40 per halaman); `complete:false` berarti halaman terpotong. Identitas internal memakai calendar/seri/`originalStartTime`, bukan waktu baru ketika kejadian dipindah. Jangan kirim raw key/pin/token ke browser, jangan menyimpulkan pembatalan dari item yang hilang, dan jangan membangun UI atas route recurrence sampai proyeksi aman dan endpoint disepakati.

## Setelah `f5f6ad1`

- A07: `GET /api/v1/workspaces/:workspaceId/analytics/annual-pora-coverage?mandateId=...&year=...&evidence=finance&comparison=book` memakai gate native yang sama. `bookComparison` hanya diminta eksplisit, dihitung untuk seluruh cohort dan dikirim kepada Pimpinan; PA mendapat null. `compared` hanya LPJ final dengan snapshot exact. `withoutExactSnapshot` tidak dianggap cocok. Ini perbandingan dengan buku kini, bukan rekonstruksi histori/kas final.
- G05/A05: Peta dan Laporan Eksekutif memakai daftar dan receipt dari GET GIS loopback yang sudah ada dengan scope workspace + mandat. Operator replay terpisah tidak dipasang ke Worker. Perbandingan mencatat cutoff, definisi, cakupan, sumber dan checksum; delta disembunyikan jika dasar tidak sebanding.
- V3-08 dan V2-10: formulir/preview **uji loopback saja**, tidak dipasang di staging/production. Consent tindakan eksplisit, isi Persetujuan tidak disalin, dan pencarian metadata tunduk pada RLS versi/grant.
- A10/A11: scheduler rehearsal hanya memakai tick sintetis; konfigurasi Cron cloud tetap tidak aktif.

## Batch setelah `dd8b19c`

- V1-05: `GET /changes` menerima cursor tinjauan konflik tanpa menggantikan cursor kandidat impor; bentuk lama tidak berubah jika tidak opt-in. Dukungan D1/PostgreSQL; tanpa panggilan Google.
- V2-10: `GET /api/v1/workspaces/:workspaceId/mandates/:mandateId/document-concepts` = **rehearsal**, tidak dimount. Hanya metadata berversi yang masih berizin dan telah ditinjau; empat facet, konsep terkontrol, cursor, maksimum 200 data eligible. Tidak ada pengambilan isi/resource eksternal.
- V3-08: `POST /api/v1/approvals/:mandateId/:approvalId/fixture-task-follow-up` = **rehearsal**, tidak dimount. Wajib `confirm:true`, `sourceVersion`, `id`, `title` dan `dueAt`; pengaju sah menjadi penerima. 201 baru, 200 replay persis, 409 versi/status/receipt berbeda, 404 lintas lingkup. Tidak ada judul/rincian sumber yang disalin.
- V3-07/G07/G08: layar riwayat meminta continuity predecessor sesuai baris sah; map menggunakan katalog rilis sintetis loopback berdasarkan versi batas dan mandat yang sama. Jangan memakai rilis ini sebagai data elektoral resmi atau ukuran dukungan.
- A06: `GET /api/v1/workspaces/:workspaceId/analytics/annual-agenda/:artifactId/evidence?mandateId=…` baca-saja dan berada pada capability V3.3 development yang sudah ada. Respons `independent_evidence_not_joint_publication` tidak menyegel ulang artefak; membedakan agenda yang sudah ditangkap dan cakupan LPJ yang diperiksa saat ini, tanpa data event/keuangan pribadi.
- A10/A11: `GET /api/v1/workspaces/:workspaceId/analytics/executive-snapshot/status/source?date=YYYY-MM-DD&metricVersion=v1` = bridge sintetis baca-saja. Mengembalikan alasan sumber, bukan laporan/angka baru; publikasi sebelumnya hanya berlabel valid jika periodenya tepat dan receipt memenuhi watermark serta urutan snapshot/publikasi.

## Delta data terukur dan bukti lokal

Panel **Indikator tugas divisi** dalam TeamPanel hanya tampil untuk pilihan `division_lead` dengan event dan divisi. Pemuatan on-demand menetapkan bulan WIB, `division-operational-kpis`, dan parser cakupan divisi; respons kantor ditolak. Tidak menambah elemen navigasi, telemetry, konfigurasi atau izin.

- **KPI operasional:** dua GET kandidat pengembangan V3.3 `analytics/operational-kpis` (office) dan `analytics/division-operational-kpis` (mandat divisi terpilih). Interval WIB terbatas; seri Agenda/Tugas/PORA/register Campaign/Keuangan/Sekretariat terpisah dan tidak dijumlah. Divisi hanya cohort Tugas yang sah; Keuangan office hanya pemilik. Setiap metrik menyebut definisi versi/sumber dan membedakan `observed` (nol bisa terukur), `restricted` dan `unavailable` (null). Tidak ada detail lintas scope atau snapshot historis.
- **Campaign:** evidence opt-in memisahkan status rencana dari realisasi audit berdasarkan waktu kejadian WIB; peristiwa dengan rencana di luar periode dilaporkan sebagai bagian, bukan dijumlah ulang. `verifiedVisits.entries=null` sampai ada bukti independen. Tidak menampilkan lokasi aktual berdasarkan katalog Agenda.
- **Arsip Agenda:** `includeBasis=yes` menambah periode, versi definisi, scope dan dasar koreksi tanpa mengubah bentuk lama. Geografi dan versi rekaman sumber yang tidak ada tidak direka. **Annual Cash** `includeReconciliation=yes` memberi hitungan alasan agregat tanpa ID/nilai bukti; total eksternal tetap ditahan jika pasangan tidak sebanding.
- **Konsep dokumen sintetis:** filter `module`, `division`, `documentType`, `classification` digabungkan setelah izin versi/mandat; tidak menambah grant. Jalur fixture tidak dipasang ke Worker aplikasi. Preflight GIS dan OCR sintetis hanya alat lokal, bukan binding baru.

## Delta opsional batch mandiri: observasi WIB dan kesinambungan mandat

- Pada `annual-pora-coverage`, mode lama dan `periods=activity` tetap; `periods=observed` menambah seri Agenda kantor aktif dan metadata observasi/terlambat, terpisah dari aktivitas PORA dan tanpa angka kas baru. `checkedAt` adalah waktu membaca baris kini, bukan snapshot historis saat tutup tahun. Perubahan dapat menyegarkan tampilan kini, tidak menulis final. Panel cakupan memuat metadata hanya saat diminta, memakai design system yang sudah ada.
- Rute baca kesinambungan undangan `?includePredecessor=yes` menambah `transition.acceptedAt` dan predecessor (`mandateId`, `state`, `expiresAt`) hanya pada grant induk/workspace/role/event/divisi yang cocok. `replaced` berpijak pada waktu pencabutan yang cocok dengan penerimaan; bukan bukti penerus tetap berwenang. Tanpa opt-in, bentuk lama tidak berubah; tidak menyediakan PII/token atau audit mentah.
- GET receipt GIS fixture kini gagal tertutup untuk identitas/proyeksi yang tidak konsisten; tidak menambah POST atau grant. Delta kalender sintetis menolak token eksplisit dengan tipe salah; retry tidak mengganti cursor dari halaman yang tidak valid. Tidak ada provider live atau perubahan binding.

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

## Bridge lokal untuk Codex

`tests/support/v3-codex-api-fixture.ts` menjalankan **router backend asli** V3.2/V3.3 pada satu database PGlite sintetis, tanpa port, credential browser, Worker, atau layanan baru. Gunakan dengan intersep Playwright untuk keempat GET yang sudah disepakati. Pilih persona fixture secara eksplisit; jangan meneruskan cookie/Access dari browser. Modul hanya untuk tes/dev.

```ts
import {openV3CodexApiFixture} from '../support/v3-codex-api-fixture'

const data = await openV3CodexApiFixture()
try {
  // Dalam callback page.route yang sudah difilter to path register/mandate/snapshot/status:
  const sample = await data.request('/api/v1/campaigns/fixture-owner/fixture-campaign/mandate')
  // await route.fulfill({status: sample.status, headers: Object.fromEntries(sample.headers),
  //   body: await sample.text()})
} finally {
  await data.close()
}
```

`fixture-office` punya snapshot 2027-01-01 terbit dengan count 1; status 2027-01-02 menunggu snapshot dan menyebut tanggal sebelumnya tanpa angka. Register `fixture-campaign` punya dua baris pada bulan Desember 2026. Uji `pnpm exec vitest run tests/unit/v3-codex-api-fixture.test.ts`. Bridge tidak me-mount mutation C02 atau manifest A09: keduanya internal. Staging bersama masih build `3e206fe`; jangan membuat fallback nol ketika endpoint cloud belum dipasang.

## Gerbang sebelum integrasi

1. Samakan commit backend/frontend dan daftar kontrak yang dipakai; pertahankan fallback bila backend staging belum diperbarui.
2. Jalankan tes kontrak serta izin (pimpinan/PA, role lain, workspace lain, sesi dicabut), data nol vs gagal, tanggal WIB dan layout HP. Lakukan smoke staging privat tanpa mengubah Access, Cron atau binding.
3. Sumber geografi resmi/versioning, persetujuan indikator laporan, akun Google, Web Push perangkat, scanner dan histori/cutover tetap berada di [satu checklist manual](V1_V3_MANUAL_GATES.md). Production **NO-GO**.

## Delta Completion Sprint · API fixture lokal

Setelah checkout backend ini, `openV3CodexApiFixture()` tetap menerima empat GET lama tanpa perubahan schema. Rute baru:

- `GET /api/v1/campaigns/:mandateId/:campaignId/reconciliation?from=YYYY-MM-DD&toExclusive=YYYY-MM-DD`. Opsional `kind`/`entryId`; cohort hari **mulai rencana** WIB (1–92 hari), jumlah tanpa batas halaman, `coverage=partial` bila ada konflik dan detail sumber hanya dalam scope.
- `POST /api/v1/campaigns/:mandateId/:campaignId/completion`. JSON maks. 2 KiB, same-origin, `{entryId,requestId,expectedVersion,occurredAt,nonPersonalEvidenceRef}`; gunakan ISO UTC milidetik. `bridge.request(path, actor, 'POST', body)` membangun Origin/Cookie fixture saja. **201** pencatatan, **200** retry identik, **409** konflik versi/payload. Penyelesaian valid terlihat pada register sebelum filter dan pagination; bukti hanya ref sintetis. `fixture-lead` memiliki rantai mandat owner → PA → ketua event yang benar. GET mandat tetap kompatibel dan menyatakan kontrak baca; POST mengecek izin di server. Belum ada pembuatan rencana dalam rute ini atau link Agenda/Tugas/lokasi yang berizin.
- `GET /api/v1/workspaces/:workspaceId/analytics/annual-executive-report?year=2026&metricVersion=v1`. Pimpinan/PA; bulan, kuartal, tahun WIB; hitungan `null` sampai hari bucket tertutup dan lengkap. Hanya publikasi Agenda harian yang immutable di cutoff, tidak mengubah sumber. Fixture `fixture-office` punya 1 dari 365 hari tahun 2026; total tahunan masih null. Bukan laporan tahunan final, belum ada approval, ekspor, maupun PORA/keuangan.

Parser dari `@ayn/contracts`: `campaignCompletionRequest`, `campaignCompletionResult`, `campaignReconciliationResult`, `annualExecutiveReportResponse`. Seluruh rute ini lokal/development-only, tidak boleh muncul di staging/production tanpa gerbang terpisah. Jangan membentuk akses cloud dari UI fixture. Empat tes bridge lulus.

### Workflow rencana dan briefing lintas modul

- `POST /api/v1/campaigns/:mandateId/:campaignId/plan`: `campaignPlanLifecycleRequest` discriminates `action=create` (fixture `entryId`, `requestId`, `kind`, `title`, `startsAt`, `endsAt`) dan `action=cancel` (`entryId`, `requestId`, `expectedVersion`). Gunakan ISO UTC milidetik dan body maks. 2 KiB. `openV3CodexApiFixture().request(path, actor, 'POST', body)` menangani Origin/session fixture. 201 create baru, 200 retry identik atau cancel, 409 beda payload/versi atau transisi terminal yang bertentangan; register tetap memakai schema lama. Jangan mem-mount schema ini ke runtime cloud.
- Bridge V2-12 berdiri sendiri (PGlite dengan migrasi aktual dan RLS). `openExecutiveBriefingFixture()` dari `tests/support/executive-briefing-fixture.ts` → `request('/api/v1/workspaces/fixture-office/analytics/briefing?mandateId=fixture-owner','owner')`. `executiveBriefingResponse`: `asOf`, hari WIB, cakupan dan hitungan Agenda overlap kantor, Tugas berizin, serta persetujuan pending yang masih dapat ditinjau. Bukan snapshot histori, KPI, laporan keuangan, atau rekomendasi. Bridge hanya membolehkan GET fixture, tidak menerima cookie/token browser. Tutup tiap instans fixture.

- Konteks C01 opsional (router fixture terpisah, migrasi PORA asli): `GET /api/v1/campaigns/:mandateId/:campaignId/pora-location`, parser `campaignPoraLocationResponse`. Mengembalikan ref katalog sintetis untuk event PORA yang sama dan boleh dilihat, tanpa alamat atau lokasi privat; **bukan** lokasi per entri, bukti kunjungan, atau link Agenda/Tugas. Fixture dapat dijalankan dari `tests/unit/fixture-campaign-pora-location-routes.test.ts`. Staging tidak menyediakan endpoint ini.

## Delta fixture · lineage, GIS, konsep dan unduh

- C01: `GET /api/v1/campaigns/:mandateId/:campaignId/register/:entryId/links` (`campaignEntryLinksFixtureRoutes` + fixture SQL dependensi Agenda/Team). Menampilkan ref Agenda kantor/Tugas hanya jika asosiasi eksplisit dan izin sumber berlaku. Tidak pernah membuka Agenda pribadi; scope lintas workspace/mandat ditolak. `[]` adalah entri berizin tanpa tautan yang dapat dibaca, bukan 404. Bukan lokasi per kunjungan.
- GIS: `GET /api/v1/workspaces/:workspaceId/gis/fixture/:mandateId` + `/boundary-pair` (parameter `beforeDataset,beforeVersion,afterDataset,afterVersion`), `/replays/:requestId`, dan `/area-aggregates/:layer/:releaseId`. Hanya scope fixture sah, boundary published/archived yang dipin, snapshot yang sudah tersimpan, serta release independen yang disaring. Tidak menyimpan proyeksi baru dari GET atau mengembalikan fakta, pengguna, raw small cells maupun geometri/dukungan elektoral.
- Sekretariat: router lokal `fixture-document-concept-routes`, hanya metadata dan katalog fixture terpilih dengan grant eksplisit. Tidak membaca file, teks bebas, model atau jaringan. Jalankan tes wire untuk kontrak persis serta keadaan label tidak lengkap.
- A08/A09: `POST /api/v1/workspaces/:workspaceId/analytics/annual-executive-artifacts/:artifactId/download/:format` (`pdf|xlsx`). Same origin, tanpa body/query, no-store, file hanya dari final tepat dengan mandat Pimpinan/PA saat ini. Audit persiapan file wajib sebelum byte; audit gagal → 503, bukan bukti file diterima. Jalankan tes wire terisolasi untuk seed final dan izin. Tidak diteruskan ke staging.

Dilarang meneruskan Cookie/Access JWT browser nyata ke fixture atau memasang route ke Worker.

- V3-07 · `GET /api/v1/access/delegation/:mandateId/invitations/:invitationId/continuity` (adapter PostgreSQL, no-store). `delegatedHandoverContinuity` membedakan menunggu, tertutup, penerus aktif, dan penerus tidak aktif; hanya status/masa berlaku bagi induk berizin, tidak menyertakan identitas/credential. Normal invitations, lintas scope, D1, dan undangan tak ditemukan memberikan 404. Legacy GET list tidak berubah. Belum dipromosikan ke staging.

- C01: `openV3CampaignLineageFixture` dari `tests/support/v3-campaign-lineage-fixture.ts`, path helper dari `@ayn/contracts`. Seed dan persona tetap sintetis; gunakan `close()`. Bridge menolak path/host lain dan tidak meneruskan JWT browser.
- G05: `POST /api/v1/workspaces/:workspaceId/gis/fixture/:mandateId/replays` via router operator fixture terpisah. Same-origin, body JSON 2 KiB; versi published/archived dan cutoff eksplisit. 201 rekam, 200 replay idempoten, 409 bila sumber drift pada cutoff sama; GET exact request ID baca snapshot saja. Tidak ada rute baru di staging.
- A06/A09: GET `/api/v1/workspaces/:workspaceId/analytics/annual-executive-artifacts/:artifactId` dan POST suffix `/draft`, `/request-review`, `/review`, `/finalize`. Draft terima `{year:'2026',metricVersion:'v1'}`; review terima `{decision:'approve'|'return'}`; mutasi lain tanpa body. 204 sukses, GET ulang untuk state. Author harus meminta review yang dicatat; owner berbeda meninjau, final menolak draft tidak lengkap. Fixture request SQL setelah schema artefak. Jangan aktifkan di Worker.

- V2-12 runtime kandidat: `GET /api/v1/workspaces/:workspaceId/analytics/briefing?mandateId=…`, sesi/mandat/RLS asli. Parser `executiveBriefingRuntimeResponse`; `synthetic:false` berarti jalur native, bukan klaim data staging nyata. UI menampilkan total dalam mandat atau fallback halaman yang dilabeli.

## Profil kandidat PostgreSQL native (branch integrasi)

`AYN_STAGING_V33=true` hanya untuk artefak lokal/validasi sampai migrasi 0038–0041 dan gerbang staging terverifikasi. `GET /api/v1/workspaces/:workspaceId/v33-capabilities?mandateId=…` mengecek sesi/mandat/keberadaan schema. Campaign native path `/api/v1/workspaces/:workspaceId/mandates/:mandateId/campaigns` (create, `/:campaignId/register` GET, `/:campaignId/commands` POST) terpisah dari fixture. GIS memakai `/api/v1/workspaces/:workspaceId/gis/:mandateId/catalog-activity` dengan rentang WIB half-open. Kas `/api/v1/finance/:mandateId/annual-cash?workspaceId=…&year=…`; eksternal null bila provenance tidak cukup. Annual Agenda `/api/v1/workspaces/:workspaceId/analytics/annual-agenda` GET list, `/:artifactId` GET/POST command dengan `mandateId` exact query, angkanya tangkapan Agenda kantor, bukan Annual saksi semua domain. Semua memakai Access/session dan role/mandat/RLS. Runtime fixture lama tidak dipasang. Default disabled; bukan izin deploy.

## Native kandidat integrasi (bukan fixture)

- C03: `GET /api/v1/workspaces/:workspaceId/mandates/:mandateId/campaigns/:campaignId/area-coverage` memakai rentang WIB 1–32 hari dan opsional `kind`; shape `runtimeCampaignAreaCoverage`. `null` berarti belum diketahui atau tidak berizin, bukan nol. Bukti hanyalah tautan eksplisit ke lokasi Agenda kantor kini. Panel tidak memuat sebelum dibuka.
- A07: `GET …/analytics/annual-pora-coverage?mandateId=…&year=…` memakai shape `annualPoraCoverageResponse`; PA tanpa rincian kas. A10/A11: `GET …/analytics/native-snapshot-readiness?mandateId=…&date=…` memakai shape `nativeSnapshotReadinessResponse` dan **tidak** mengganti endpoint snapshot/publikasi fixture atau mengembalikan nilai historis. Jangan menampilkan nol saat payload tidak tersedia.
- G05/G06: [kontrak observasi GIS](GIS_CATALOG_OBSERVATION_RUNTIME.md) hanya katalog sintetis saat dibaca, bukan replay histori. Capture default off di kandidat promosi. Semua scope diverifikasi server; frontend bukan sumber hak akses. [Batas native](V33_RUNTIME_INTEGRATION.md).

### Koreksi audit arsip Agenda dan finalisasi LPJ

- GET native Annual Agenda tetap mengembalikan bentuk lama untuk query `mandateId`. Tambahkan `paged=1` untuk menerima `next` (ID arsip atau `null`). Parameter opsional `year`, `state`, dan `after` berlaku dalam mode ini. Kirim `next` sebagai `after` dengan filter dan mandat yang sama. UI menyimpan arsip final yang sudah ditampilkan sebagai opsi pembanding selama panel dan mandat yang sama aktif.
- POST `capture` mengembalikan 204 untuk pengulangan dengan workspace, ID, tahun, subjek dan mandat yang sama. Pemakaian ulang ID dengan muatan atau aktor lain tetap 409. Saat hasil simpan belum pasti, gunakan ID awal.
- Migrasi PostgreSQL `0048_pora_report_finalized_at_ms` diperlukan sebelum menjalankan runtime PostgreSQL kandidat. Persetujuan LPJ sebelum waktu akhir tetap memakai 409. Waktu DB dalam milidetik dipakai untuk kelayakan laporan, sedangkan audit dan snapshot lama tetap memakai detik. Snapshot dari versi laporan dan detik segel yang persis sama diverifikasi dengan cara yang sama. LPJ historis mempertahankan presisi yang tersimpan.

### Lanjutan cakupan LPJ dan konteks PORA

- A07: `annualPoraCoverageResponse.next` adalah `null` atau pasangan `afterStartMs` dan `afterId`. Kirim kedua parameter tanpa diubah. Server membatasi detail ke 20 event, `counts` tetap seluruh cohort. [Kontrak dan aturan reset](V33_PORA_COVERAGE_PAGING.md). Ini kandidat belum pernah aktif di staging; tidak mengubah kontrak kas.
- C01: `GET /api/v1/workspaces/:workspaceId/mandates/:mandateId/campaigns/:campaignId/pora-context` tanpa query. Shape `runtimeCampaignPoraContext` hanya event native yang sudah tertaut dan katalog sintetis yang saat ini diizinkan. Jangan gunakan sebagai lokasi realisasi, indeks historis, atau input C03. Tanpa pemetaan atau izin respons 404.

Panel readiness native memuat GET status secara on-demand setelah daftar arsip native tersedia. Tanggal bisnis berarti hari WIB sebelumnya hingga tengah malam tanggal pilihan. Tidak mengaktifkan job dan tidak menampilkan angka histori atau publikasi yang belum terbukti.

0047: bila server mengirim `campaignLocationBinding:true`, tampilkan pengaitan hanya untuk mandat Pimpinan. [GET/POST location-binding](V33_CAMPAIGN_ENTRY_CATALOG_BINDING.md) memakai request ID tetap saat hasil belum diketahui dan versi BIGINT sebagai **string**. Jangan mengganti C03 atau menyamakan catatan dengan realisasi. Capability yang tidak ada tetap berarti fitur tidak ditawarkan.

## Calendar · UI seri berulang pada kandidat loopback (21 Desember 2026)

UI Codex memakai rute di atas tanpa implementasi paralel. Respons rute seri kini punya skema di `packages/contracts/src/google-series-response.ts` (hanya bentuk respons; kontrak request dan receipt tetap di `google-recurring-import.ts`). Tampilan hanya aktif pada build development dengan `VITE_AYN_TEST_GOOGLE_SERIES=1`. Saat flag lokal backend mati, runtime PostgreSQL membalas 503 untuk rute seri; jangan tampilkan itu sebagai "tidak ada seri" atau pembatalan. 409 pada impor berarti preview basi: muat ulang, kosongkan pilihan, jangan kirim ulang revisi lama. Rincian dan bukti di [HANDOFF](HANDOFF.md).

## Secure Preview · UI lampiran gateway pasif (21 Desember 2026)

- `AttachmentList` memvalidasi respons dengan `archiveAttachmentView` (union `passiveArchivePage`/`archiveAttachmentPage`); jalur legacy tidak berubah.
- Hanya `status:'sealed'` yang boleh dipratinjau atau diunduh. Pratinjau adalah iframe `sandbox=""` ke `.../preview?version=N`; unduh adalah tautan `download` ke `.../download?version=N`. Jangan fetch byte asli ke blob dan jangan tampilkan kunci Storage.
- Owner melihat `sealed|blocked|failed|quarantined`, asisten hanya `sealed`. Unggah 201 sealed, 200 replay, 422 ditolak (+alasan), 409, 429, 503, 404, 400/413/415. Sesi dicabut = 404 `not_found`.
- Unggah klien hanya `.txt` ≤ 64 KiB; server tetap menjadi penentu. Format lain ditahan (fail-closed).
