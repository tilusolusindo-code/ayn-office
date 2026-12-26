# GIS Registry V3 — Paket A.3: bukti penerimaan (27 Des 2026)

Cabang `feat/gis-registry-v3-implementation-20261226` (PR #73, **Draft**). Semua identitas dan geometri **sintetis**, hanya untuk PostgreSQL sekali pakai. Tidak ada staging, production, merge, deployment, migrasi pada database aktif, PostGIS, atau data GIS resmi. Skor matriks tetap **61,5/85** dan production **NO-GO**.

## Ringkasan status

| Area | Status |
|---|---|
| Clean install PostgreSQL 17.12 | **LULUS CI** (commit `d08c4d8`, `11a0bb2`) |
| Race A dua arah (dua koneksi independen) | **LULUS** lokal PG 16.15 dan CI PG 17.12 |
| Negative test evidence kosong/malformed/tidak dikenal/aktor tidak berwenang | **LULUS** |
| Worker HTTP (handler `createPostgresStaging` asli → PostgreSQL) | **LULUS** 12/12 lokal dan CI |
| Audit privilege owner dedicated | **LULUS** (lihat bawah) |
| Regresi unit penuh (`vitest run`, 169 file) | **LULUS** setelah 2 tes usang diselaraskan (lihat "Regresi") |
| Belum dibuktikan | peta frontend dari jalur API terotorisasi, UAT Product Owner, PostGIS, data resmi |

## Akar masalah yang ditemukan dan diperbaiki

1. **Fixture bentrok ID (`Request ID already used with different payload`).** Kontrak idempotensi benar: request ID unik per workspace dan payload berbeda ditolak. Fixture Worker "empty-version" memakai ulang request ID evidence `…fff6–fff8` milik fixture Worker v1, dan grant versi kosong memakai `…fff1` (request evidence license). ID keputusan/grant Worker (`…ea4–…ab`) juga bentrok dengan fixture scope dan tes geometry-integration. Diperbaiki dengan namespace ID terpisah (`…ed01–…ed0a`, `…ed10–…ed28`) tanpa mengubah validasi.
2. **Harness Race A membaca NOTICE dari stdout.** `psql` menulis `RAISE NOTICE` ke stderr; log negatif sekarang `2>&1`, sama seperti langkah harness lain.
3. **Race A approval-first mengirim request UUID sebagai referensi evidence.** Referensi harus `evidence_id` yang tersimpan (`approval-<kind>`); aktor tidak berwenang kini diuji dengan referensi valid, jadi yang diuji benar-benar otorisasi.
4. **Race A ingestion-first memakai ulang versi yang sudah disetujui scenario approval-first.** Satu dataset hanya boleh punya satu versi tertunda, jadi skenario kedua punya dataset/versi sendiri.
5. **Cacat produksi yang hanya terlihat lewat tes HTTP nyata:** repositori mengirim payload sebagai `$4::jsonb` berisi string JSON. Driver `postgres` meng-encode parameter jsonb dengan `JSON.stringify`, sehingga string ter-encode ganda dan **setiap POST ingestion gagal** di pemeriksaan payload database (422). Tes sumber-statis sebelumnya tidak menangkapnya. Kini `$4::text::jsonb`, sesuai konvensi repo.

## Bukti Race A, B, C

Dijalankan oleh `tests/postgres/gis-registry-v3-concurrency-run.sh` (dua proses `psql` independen, `pg_blocking_pids()` untuk bukti penahanan):

- Race A approval-first: approval commit lebih dulu; ingestion tertahan di lock workspace lalu ditolak sesuai lifecycle; tidak ada perubahan pada payload, keputusan, atau publikasi.
- Race A ingestion-first: ingestion memegang lock dengan transaksi terbuka; approval benar-benar tertahan (`pg_blocking_pids`), lanjut setelah commit, payload immutable.
- Race B/C (revoke vs grant/read, archive vs grant, revoke mandat/sesi vs perintah GIS) tetap lulus; 21 baris `PASS` di run lokal dan semua langkah hijau di CI.

## Bukti integrasi Worker HTTP

`tests/unit/gis-worker-http.integration.test.ts` memakai `createPostgresStaging()` yang sama dengan Worker staging (seam verifier Access → cookie sesi → `scopePostgres()` → repositori → PostgreSQL, koneksi sebagai peran login anggota `ayn_staging_iam_agenda`). 12 kasus:

GET terotorisasi (payload, checksum independen, provenance); tanpa sesi/Access, sesi tak dikenal, sesi dicabut; workspace/mandat/dataset/versi salah atau tertukar (seragam 404); mandat dicabut; scope dicabut; dataset diarsipkan; versi tanpa payload; checksum tidak cocok (503 `unavailable`); respons >5 MiB ditolak dengan kontrol positif payload besar yang masih muat; POST hanya pemilik, same-origin, JSON, dibatasi 5 MiB, idempoten; tidak terekspos saat flag mati, `V33` mati, atau profil/`APP_MODE` production. Setiap respons gagal diperiksa tidak memuat `coordinates`, `FeatureCollection`, atau provenance.

Catatan jujur: pencabutan mandat di tes ini dilakukan lewat `UPDATE mandates.revoked_at` pada level database (efek yang sama dengan jalur repositori, yang diuji terpisah oleh race harness). Verifier Access diganti seam deterministik; verifikasi JWT Access nyata tidak diuji di sini.

## Audit privilege (PostgreSQL lokal, peran terpasang)

- Empat peran `ayn_gis_*_definer`: `NOLOGIN`, bukan superuser, bukan `BYPASSRLS`, `NOINHERIT`, tanpa keanggotaan peran.
- `ayn_gis_ingest_definer`: tidak punya `EXECUTE` pada decide/grant/revoke/archive; hanya `INSERT/SELECT` payload dan `SELECT` pada datasets/versions/decisions.
- Peran aplikasi dan `PUBLIC`: tanpa SELECT/INSERT/UPDATE/DELETE langsung pada tabel payload; tanpa `EXECUTE` `PUBLIC` pada fungsi `gis_*`.
- Lock dilepas saat sukses maupun galat karena semua lock berada di dalam transaksi (rollback/commit); pembacaan memegang `FOR SHARE` workspace sampai validasi checksum selesai.

## Belum selesai / butuh keputusan

- Frontend: peta/layer lewat jalur API terotorisasi belum dikerjakan (Paket B).
- UAT Product Owner dan keputusan lisensi/data resmi belum ada; semua data sintetis.
- Tes dijalankan pada PG 16.15 lokal dan PG 17.12 CI; pengujian Access JWT nyata, Hyperdrive, dan staging sengaja tidak dilakukan.
- Tidak ada tes beban/ukuran besar di luar batas 5 MiB.

## Regresi

`vitest run` penuh pada cabang ini: 160 file lulus, 7 dilewati, **2 gagal** sebelum perbaikan (524 tes lulus). Keduanya bukan akibat perubahan A.3, melainkan tes usang terhadap perubahan desain sengaja di cabang (`4677b07`, "trust exact target chain validation for scope grant"): `gis_grant_dataset_scope` tidak lagi mengkueri ulang `active_mandates`, karena RLS per-subject menyembunyikan target lintas-subject yang sah, dan validasi target dipindah ke `gis_require_registry_actor_pair` (peran lookup khusus).

- `gis-migration-a-registry-source.test.ts`: kini menegaskan replay diperiksa sebelum validasi exact-target dan `active_mandates` tidak dikueri ulang.
- `postgres-gis-migration-a.test.ts` (PGlite): penolakan *grant baru ke mandat yang sudah dicabut* tidak bisa dibuktikan di PGlite karena peran lookup tidak dipasang di sana. Asersi itu dipindahkan ke PostgreSQL nyata (kasus 42501 di `gis-worker-http.integration.test.ts` dan prototipe exact-target-lookup), bukan dihapus tanpa pengganti. Replay idempoten setelah target dicabut tetap diuji di PGlite.
