# GIS berversi: pembacaan Worker lokal

Entry point `apps/api/src/postgres-gis-local.ts` hanya untuk rehearsal loopback dengan database sintetis terpisah. Worker staging standar dan profil production tidak memasang route ini. Dilarang memilih entry point atau fixture SQL ini untuk build/deploy cloud. Access identity, sesi aktif, workspace dan mandat kantor Pimpinan/PA harus cocok; header forward tidak mengaktifkan loopback. Wrapper menolak selain GET pada empat bentuk rute GIS di bawah sebelum meneruskan request. Tidak ada akses rute kantor lain, Cron, atau write API yang disertakan.

Pada database disposable, susun IAM staging lokal dan fixture ledger, registry, replay, dan rilis area; isi data sintetis lewat alat fixture yang sudah ada. Setelah seed selesai, pasang `tests/fixtures/gis-versioned-runtime-reader.sql` untuk memberi role runtime akses baca terbatas dengan RLS per workspace. Runtime tidak mendapat akses koordinat, raw cell, mutasi/deduplikasi fakta, atau akses source ledger. Ini bukan migrasi production.

Semua endpoint `GET` di bawah `/api/v1/workspaces/:workspaceId/gis/fixture/:mandateId`:

| Sufiks | Respons |
|---|---|
| Tanpa sufiks | Inventaris workspace: maksimum 16 versi published/archived, 16 receipt replay tersimpan, dengan penanda tambahan bila terpotong. Draft tidak ditampilkan. |
| `/boundary-pair?beforeDataset=…&beforeVersion=…&afterDataset=…&afterVersion=…` | Pasangan provenance/checksum tervalidasi, area, status histori. `official:false` tetap berlaku untuk seluruh fixture. |
| `/replays/:requestId` | Agregat aktivitas WIB tersimpan, periode, cutoff, perubahan jumlah area serta alasan tidak terpetakan; tidak menghitung ulang. |
| `/area-aggregates/:layer/:releaseId` | Rilis agregat tersaring terpisah. Sel kecil tetap suppressed; lapisan berbasis individu, kandidat, dan hasil pemilu tidak tersedia. |

Header respons `no-store`, `nosniff`, `noindex`. ID dapat dipilih dari inventaris untuk dua versi/replay; tidak menerima konfigurasi batas, koordinat, atau daftar pemilih melalui HTTP. Pengujian entry point: `tests/unit/versioned-gis-fixture-routes.test.ts` mengirim request ke PostgreSQL Worker lokal menggunakan fixture IAM dan role runtime terbatas (PGlite). Ini bukan bukti staging, UI, real-world boundary, mandat per Dapil, atau UAT perangkat.
