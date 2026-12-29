# Manajemen kerja canvasing — desain pra-kampanye dan alur analisis

Status: desain + aturan murni + halaman contoh sintetis (QC-0). **Belum ada migrasi, rute API, flag, atau data nyata.** Persistensi server menunggu persetujuan PO (gerbang QC-1).

## 1. Tujuan

Pra-kampanye menangani canvasing, kegiatan (event), PORA, dan Agenda, lalu menganalisis dari situ (V3.1/V3.2 pada roadmap). Canvasing dikelola sebagai **pekerjaan per unit wilayah**: direncanakan, dicatat, ditinjau, dan dianalisis menurut peran.

Batas yang dipertahankan dari blueprint:

- Aktivitas dan cakupan **tidak mengukur dukungan politik atau peluang menang**. Kalimat itu tampil di setiap tampilan canvasing (`CANVASSING_DISCLAIMER`).
- Tidak ada jejak canvasing per orang, nama warga, alamat, atau kontak. Unit terkecil adalah unit wilayah (RW) dengan **jumlah KK agregat**.
- Pengukuran tidak dicampur: canvasing ≠ suara/Quick Count ≠ DPT ≠ penduduk. Indeks "kesiapan operasional" pada halaman contoh kini hanya memakai agenda, saksi, canvasing, APK; komponen elektoral dikeluarkan.
- Baseline V1–V3 (61 kriteria, 30/14/17) tidak dicampur dengan skor ekstensi ini.

## 2. Hubungan dengan yang sudah ada

- **Campaign Register V3.2** (`V3_2_CAMPAIGN_REGISTER_CONTRACT.md`): kegiatan dan kunjungan, status `planned/completed/cancelled`, read-only sintetis (C01). Canvasing diusulkan sebagai **tabel tambahan yang merujuk `campaign_registers`** (bukan jenis entri baru dan bukan sistem paralel); register tidak diubah. Penulisan menunggu C02 (otorisasi transisi, idempotensi).
- **Agenda/Tugas**: putaran canvasing boleh menautkan Agenda atau Tugas hanya bila izin baca terbukti pada mandat yang sama (aturan register yang berlaku).
- **GIS**: layer `canvassing` pada `gis-map-foundation.ts` berstatus `awaiting_source`. Ia aktif hanya bila catatan canvasing server tersedia; batas wilayah tetap dari dataset terverifikasi, bukan dari catatan canvasing.

## 3. Model status (aturan di `apps/office/src/gis-canvassing.ts`)

`belum → staf → siap_pimpinan → dikunjungi`

- Maju hanya satu langkah. Mundur satu langkah, **wajib catatan** (maks 120 karakter, tanpa data pribadi).
- Keluar dari `belum` wajib mengisi jumlah KK agregat (bilangan bulat 1–100.000). Kembali ke `belum` mengosongkan jumlah; angka lama tetap ada di riwayat.
- Setiap perubahan menghasilkan satu `CanvassingEvent` (area, unit, dari, ke, waktu, catatan). Riwayat **append-only**; koreksi berupa peristiwa baru.
- Fungsi `transition` murni: tidak mengubah masukan, melempar `CanvassingRuleError` dengan kode tetap (`skips_step`, `note_required_for_rollback`, dan lain-lain).

## 4. Ringkasan dan analisis

`summarize(units)` menghasilkan, per periode dan wilayah: jumlah unit per status, cakupan digarap (`startedPct`), dikunjungi (`visitedPct`), jumlah KK agregat, cakupan per wilayah, jumlah wilayah tanpa aktivitas, dan selisih cakupan tertinggi-terendah (**pemerataan**). Himpunan kosong menghasilkan nol, bukan NaN.

Alur analisis yang disetujui secara prinsip:

1. Pra-kampanye: canvasing, event, PORA, Agenda → cakupan dan pemerataan per wilayah dan periode.
2. Peninjauan oleh peran berwenang (bukan oleh pelaksana lapangan yang sama).
3. Perbandingan antarperiode dan antarwilayah sebagai **aktivitas**. Tidak ada kolom "dukungan" atau "probabilitas".
4. Saat Quick Count (QC-2 dan seterusnya, lihat amandemen): canvasing boleh **ditampilkan berdampingan** dengan hasil, dengan label terpisah dan tanpa kesimpulan sebab-akibat.

## 5. Peran dan otorisasi (usulan, perlu keputusan PO)

| Kemampuan | Usulan |
|---|---|
| Merencanakan putaran dan wilayah | Pimpinan/PA workspace, ketua event pada event yang sama |
| Mencatat status unit | Pelaksana dengan mandat event atau divisi yang tercakup |
| Meninjau dan menandai `siap_pimpinan` / `dikunjungi` | Peran peninjau, berbeda dari pencatat |
| Membaca ringkasan | Mandat aktif sesuai cakupan |

Otorisasi selalu di server (sesi, mandat efektif, kedaluwarsa, pencabutan). Menyembunyikan tombol di UI bukan otorisasi. Mandat divisi tetap tertutup sampai kebijakan C02 ada.

## 6. Kontrak (CV-1, usulan, belum dipakai rute mana pun)

`packages/contracts/src/gis-canvassing.ts` (Zod, strict): status, kode area (`^[0-9]{2}(\.[0-9]{2}){0,3}$`, bukan alamat), unit, permintaan transisi (`to`, `households` 0..100.000, `note` ≤120, `expectedVersion`, `idempotencyKey`), hasil (`recorded/replayed/conflict/not_found/invalid_request/forbidden`) dan ringkasan dengan disclaimer. Tes `gis-canvassing-contract.test.ts` menjaga daftar status dan disclaimer sama dengan modul aturan.

## 7. Usulan data (CV-2, belum diterapkan ke database mana pun)

`database/postgres/proposals/campaign_canvassing_v1_PROPOSAL.sql` (tidak bernomor, tidak dijalankan runner mana pun) dan rollback-nya. Satu tabel **append-only** `campaign_canvassing_events` (versi per unit, `request_id` unik, tanpa nama/alamat/kontak), view `campaign_canvassing_current` (security_invoker), ENABLE + FORCE RLS, `actor_subject` tidak bisa dibaca peran aplikasi, tanpa INSERT/UPDATE/DELETE langsung, trigger menolak UPDATE/DELETE/TRUNCATE. Penulisan hanya lewat `staging_change_canvassing` (SECURITY DEFINER, versi `expected`, idempoten).

Aturan peran (empat mata dan penanda kunjungan disetujui PO 2026-12-29): maju satu langkah; mundur wajib catatan; ke `siap_pimpinan` dan `dikunjungi` wajib orang berbeda dari pelaku langkah sebelumnya (empat mata); `dikunjungi` oleh pimpinan atau staf pendamping, sementara dipetakan ke peran `owner` dan `assistant` (penunjukan per orang belum ada). Tindak lanjut: pemilik NOLOGIN khusus seperti V3 (sekarang kebijakan INSERT/SELECT untuk `CURRENT_USER` agar FORCE RLS tidak memblokir fungsi).

Bukti di PostgreSQL 17.12 sementara (bukan staging): `tests/postgres/campaign-canvassing-proposal-run.sh` — baseline 0001–0063 oleh eksekutor non-superuser, usulan diterapkan, 32 pemeriksaan lulus (lima identitas/mandat dua workspace; replay, konflik, lompat status, empat mata, isolasi event/workspace, INSERT/UPDATE langsung ditolak, trigger menahan pemilik), rollback menolak saat ada event. Pelajaran dari uji: FORCE RLS memblokir fungsi pemilik tanpa kebijakan eksplisit (diperbaiki).

**Perlu persetujuan PO sebelum dinomori atau diterapkan.**

## 8. Gerbang

| Gerbang | Isi | Status |
|---|---|---|
| CV-0 | Aturan murni, tes, halaman contoh (penyimpanan di perangkat) | Selesai di branch ini |
| CV-1 | Kontrak Zod dan tes kontrak | Selesai (usulan) di branch ini |
| CV-2 | Migrasi dan RLS | Usulan terbukti di DB sementara; penerapan menunggu persetujuan PO |
| CV-3 | Rute baca/tulis, uji dua identitas, isolasi mandat | Setelah CV-2 |
| CV-4 | UAT sintetis di staging | Setelah CV-3 |
| CV-5 | Data nyata | Tinjauan privasi dan persetujuan PO tertulis |

## 9. Pembuktian CV-0

- 11 tes aturan murni (`tests/unit/gis-canvassing.test.ts`), termasuk: tidak ada bidang yang dapat memuat orang/alamat/kontak.
- Uji Chromium pada halaman contoh: jumlah KK 0 ditolak, 25 diterima, status maju ke "Canvasing staf", mundur tanpa catatan ditolak, data bertahan setelah muat ulang, tanpa error halaman.
- Penyimpanan halaman contoh hanya `localStorage` perangkat; tidak ada permintaan ke server.
