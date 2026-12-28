# GIS Registry V3 — migrasi bernomor 0060–0063

Status: 61,5/85 dan production NO-GO. Dokumen ini mencatat konversi enam proposal GIS V3 menjadi empat migrasi bernomor sesuai Instruksi PO 28 Desember 2026. Belum ada migrasi yang diterapkan ke staging oleh dokumen ini.

## Pemetaan proposal ke migrasi

| Proposal sumber | Migrasi | Bagian |
|---|---|---|
| `gis_registry_v3_schema.sql` | `0060_gis_registry_v3_registry.sql` | SECTION schema |
| `gis_registry_v3_commands.sql` | `0060_gis_registry_v3_registry.sql` | SECTION commands |
| `gis_migration_a_registry_scope_commands_v1.sql` | `0060_gis_registry_v3_registry.sql` | SECTION scope_commands |
| `gis_registry_v3_read_authorization.sql` | `0061_gis_registry_v3_read_authorization.sql` | seluruh file |
| `gis_registry_v3_geometry_storage.sql` | `0062_gis_registry_v3_geometry_storage.sql` | seluruh file |
| `gis_registry_v3_security_owners.sql` | `0063_gis_registry_v3_security_owners.sql` | seluruh file |
| `gis_registry_v3_rollback_pre_data.sql` | `rollback/0060_0063_gis_registry_v3_pre_data_rollback.sql` | bukan migrasi maju |

## Alasan urutan dan penggabungan

- Schema, commands, dan scope commands saling bergantung berurutan dan tidak memindahkan kepemilikan. Ketiganya digabung dalam satu transaksi 0060 sehingga tidak ada keadaan setengah jadi.
- Read authorization (0061) dan geometry storage (0062) membuat role dan memindahkan kepemilikan fungsi sehingga dipisah agar tiap perubahan hak akses dapat ditinjau sendiri.
- Security owners (0063) wajib terakhir karena memindahkan kepemilikan fungsi dari 0060 ke role definer NOLOGIN. Semua GRANT/REVOKE fungsi dijalankan sebelum transfer.
- Setiap migrasi satu `BEGIN`/`COMMIT`. Tidak ada SUPERUSER maupun BYPASSRLS yang ditambahkan.

## Pencegahan eksekusi ganda

- Lima proposal V3 dihapus dari `database/postgres/proposals/`. Test kontrak menegaskan file itu tidak ada lagi.
- `proposals/gis_migration_a_registry_scope_commands_v1.sql` sengaja dipertahankan hanya sebagai fixture test legacy Migration A. Test kontrak menjamin bagian scope di 0060 identik dengan fixture itu. Tidak ada workflow yang menerapkannya selain lewat 0060.
- File rollback berada di `database/postgres/rollback/` sehingga tidak tertangkap pola `database/postgres/0*.sql`.

## Rollback

Rollback hanya aman sebelum ada data V3 (riwayat bersifat append-only). Skrip rollback menolak berjalan bila salah satu tabel V3 berisi baris dan tidak mengubah apa pun.

## Akseptasi

`tests/postgres/gis-registry-v3-nonsuperuser-run.sh` dijalankan oleh role non-superuser yang mewakili Supabase: baseline 0001–0059 (86 tabel, 85 RLS, 136 policy), 0060–0063 berurutan, regresi katalog (627 fakta lama tidak berubah, 92 tambahan khusus GIS), suite privilege, kontrol mutasi, pengulangan gagal-tertutup, suite idempotensi dan race, penolakan rollback saat ada data, rollback pra-data, dan penerapan ulang.
