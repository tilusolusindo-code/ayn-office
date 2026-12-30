# Rancangan rute siklus hidup Registry GIS (Fase 6, 30 Des 2026)

Status: irisan 1 (buat dan arsipkan dataset) irisan 2 (ajukan versi, catat bukti), dan irisan 3 (keputusan versi), dan irisan 4 (cakupan per mandat) sudah ada kode dan tes (31 Des 2026); irisan 5 (panel UI) masih rancangan. Skor 61,5/85, production NO-GO. Hanya data sintetis. Tidak menerapkan apa pun ke staging atau production.

## Tujuan
Hari ini registry hanya dapat **dibaca** lewat HTTP (`GET .../registry`). Semua perintah siklus hidup sudah ada sebagai fungsi SQL (migrasi 0060) tetapi belum punya rute. Tujuan Fase 6 adalah membuka perintah itu lewat HTTP untuk **pemilik** saja, dengan pengaman yang sama ketatnya, agar G01 dan G02 punya UI/runtime di staging.

## Fungsi SQL yang sudah ada dan akan dibungkus
| Perintah | Fungsi SQL | Keluaran |
|---|---|---|
| Buat dataset | `gis_create_dataset(workspace, dataset_id, kind, producer, steward, portal, item_id, title, url)` | `result`, `dataset_id` |
| Ajukan versi | `gis_submit_dataset_version(... 30 argumen ...)` | `result`, `decision_id` |
| Catat bukti | `gis_record_dataset_version_evidence(workspace, dataset, version, evidence_id, request_id, kind, uri, sha256, notes)` | `result`, `evidence_id` |
| Putuskan versi | `gis_decide_dataset_version(workspace, dataset, version, request_id, action, reason, evidence_refs)` | `result`, `decision_id` |
| Arsipkan dataset | `gis_archive_dataset(workspace, dataset, request_id, reason)` | `result`, `decision_id` |
| Beri/cabut cakupan | `gis_grant_dataset_scope`, `gis_revoke_dataset_scope` | `result`, `event_id` |

## Aturan yang berlaku untuk semua rute
1. **Gerbang terpisah** untuk tulis (bukan gerbang baca), tidak aktif secara bawaan. Tidak ada binding baru di staging sebelum ada persetujuan pemilik.
2. **Hanya pemilik** tanpa batas event atau divisi (sama seperti GET). Peran lain 403; mandat tidak dikenal 404.
3. **Idempotensi:** setiap perintah membawa `requestId` (UUID) yang dikunci oleh `gis_lock_command_request`; pengulangan dengan isi sama mengembalikan hasil sama, isi berbeda ditolak.
4. **Tanpa akses mentah:** rute tidak membaca tabel langsung; hanya memanggil fungsi SQL di atas dengan peran terbatas. Riwayat tetap append-only; tidak ada rute hapus.
5. **Validasi Zod di `packages/contracts`**, tanpa field tak dikenal; batas panjang; URL harus https; hash 64 heksadesimal.
6. **Respons tanpa rahasia:** `Cache-Control: no-store`, tidak memuat bukti mentah atau URI bukti.
7. **Tidak ada impor geometri** di fase ini. Geometri tetap lewat jalur ingest terpisah yang tertutup.
8. **Status resmi tidak dapat dicapai:** keputusan terbatas pada `submitted`, `returned`, `approved_for_uat`, `rejected` (sama dengan fungsi SQL); tidak ada "resmi".

## Rute yang diusulkan
Dasar: `/api/v1/workspaces/:workspaceId/gis/:mandateId/registry`
- `POST /datasets` (buat), `POST /datasets/:datasetId/archive`
- `POST /datasets/:datasetId/versions` (ajukan), `POST /datasets/:datasetId/versions/:versionId/evidence`
- `POST /datasets/:datasetId/versions/:versionId/decision`
- `POST /datasets/:datasetId/versions/:versionId/scope` (beri) dan `POST .../scope/:grantEventId/revoke` (cabut; memakai POST karena membawa badan, dan tidak ada rute DELETE)

## Irisan kerja (satu PR Draft per irisan)
1. **Buat dan arsipkan dataset** (SELESAI, PR #83: `apps/api/src/gis/registry-command-routes.ts`, gerbang `AYN_STAGING_GIS_REGISTRY_WRITE` yang tidak aktif secara bawaan, 3 tes baru; unit 601 lulus) + kontrak + tes (pemilik saja, idempotensi, lintas workspace ditolak, peran lain ditolak).
2. **Ajukan versi dan catat bukti** (SELESAI, PR #83: `POST .../datasets/:id/versions` dan `.../versions/:id/evidence`; unit 603 lulus).
3. **Keputusan versi** (kembalikan, setujui untuk UAT, tolak) (SELESAI, PR #83: `POST .../versions/:id/decision`; unit 605 lulus).
4. **Beri dan cabut cakupan per mandat** (G01 mandat per Dapil) (SELESAI, PR #83; unit 607 lulus).
5. **UI panel Registry** (form dan tabel) di Peta wilayah, hanya pemilik.

## Bukti keluar tiap irisan
Tes unit kontrak; tes integrasi dengan PostgreSQL 17 sementara (bukan staging); `typecheck`, `lint`, dan `vitest tests/unit` bersih; dokumen ini diperbarui. Migrasi baru: **tidak ada** pada irisan 1–4 (SQL 0060 sudah menyediakannya). Bila ternyata perlu migrasi, berhenti dan minta persetujuan pemilik.

## Yang tidak dilakukan
Mengaktifkan gerbang tulis di staging; mengimpor poligon BIG; menerapkan migrasi baru; menyentuh production atau `main`.

## Catatan irisan 1 (31 Des 2026)
- Gerbang tulis baru: `ENABLE_POSTGRES_STAGING_GIS_REGISTRY_WRITE` (butuh profil V3.3 dan GIS Geometry). Tidak diisi, binding staging tetap 14 dan rute tidak ada (404).
- Hanya mandat pemilik tanpa batas event atau divisi; mandat asisten ditolak 403 walau fungsi SQL akan menerimanya.
- Pemeriksaan di tes PGlite: gerbang mati 404, tanpa sesi 401, Origin asing 403, tipe konten salah 400, field asing 400, URL bukan https 400, badan > 16 KiB 413, buat 201, ulang sama 200 (replayed), payload beda 409, arsip 200, ulang 200, arsip kedua 409, tidak ada rute hapus (404).
- Tidak ada migrasi baru; fungsi SQL 0060 dan hak EXECUTE sudah ada.

## Catatan irisan 2 (31 Des 2026)
- Pengajuan versi hanya memuat asal-usul (provenance): tanpa geometri dan tanpa status resmi. Kontrak menolak field asing, URL bukan https, tanggal tidak sah, operasi ganda, hash bukan 64 heksadesimal, tahun pemilu tanpa tingkat (dan sebaliknya), serta `validUntil` sebelum `validFrom`.
- Jejak asal harus cocok dengan identitas dataset yang tidak berubah (ditolak 400 oleh lapisan SQL); hanya satu pengajuan yang belum diputuskan per dataset (409).
- Bukti: tanggapan hanya `result` dan `evidenceId`; URI bukti tidak pernah dikembalikan. Bukti pada versi yang sudah diputuskan ditolak 409 oleh SQL (diuji di irisan 3).
- Batas badan permintaan naik dari 8 KiB ke 16 KiB karena payload versi lebih besar.

## Catatan irisan 3 (31 Des 2026)
- Keputusan hanya `returned`, `approved_for_uat`, atau `rejected`. Tidak ada status "resmi".
- `approved_for_uat` hanya lolos bila status pakai `permission_granted` atau `open_license_verified`, operasi yang dimaksud termasuk dalam yang diizinkan, ada 8 rujukan bukti (satu per jenis), checksum bukti sama dengan artefak, URL bukti lisensi dan metadata sama dengan yang diajukan, dan bukti izin punya checksum. Diuji: tanpa bukti lengkap atau dengan status `permission_required` ditolak 400.
- Versi yang sudah diputuskan menolak keputusan kedua dan bukti baru (409). Pengulangan permintaan sama 200 (replayed); isi berbeda dengan `requestId` sama 409.
- Akibat untuk data BIG Batas Kecamatan 2026: karena halaman sumber tidak menyatakan lisensi, versi itu tidak akan lolos persetujuan sebelum pemilik mencatat dasar pakai dan bukti izin.

## Catatan irisan 4 (31 Des 2026)
- Hanya cakupan `all_features` untuk satu mandat dan satu versi yang sudah `approved_for_uat`; daftar fitur ditolak oleh kontrak (field asing).
- Diuji end-to-end: sebelum pemberian mandat asisten tidak dapat membaca versi (`gis_can_read_dataset_version` false), sesudah pemberian true, sesudah pencabutan false. Pemberian pada versi yang baru diajukan ditolak 409; mandat asisten sebagai pemanggil 403; target tidak dikenal ditolak; ulang sama 200; isi berbeda 409; cabut dua kali 409.
- Riwayat pemberian dan pencabutan tetap append-only (satu baris `granted`, satu `revoked`); tanggapan tidak menyebut daftar mandat lain.
