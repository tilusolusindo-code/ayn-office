# Latihan paritas lampiran privat · V0.9

Pemeriksa ini hanya membaca snapshot **sintetis** yang sudah diekspor sebagai file lokal. Ia tidak mengakses cloud, menyalin atau menghapus objek, menerapkan migrasi, atau mengaktifkan akses. Cakupan: lampiran Team, bukti Finance, arsip Sekretariat, dan lampiran LPJ. Metadata arsip tersedia di migration `0033_archive_attachments.sql`, tetapi belum diterapkan di cloud.

## Ambil dua snapshot yang konsisten

1. Gunakan fixture sintetis yang sama di D1/R2 dan PostgreSQL/Supabase Storage. Untuk setiap sisi bekukan penulisan selama ekspor metadata dan byte. Ambil **semua** halaman daftar objek fixture, termasuk objek tanpa metadata; jangan membentuk daftar objek hanya dari baris database. Simpan byte di direktori terpisah, memakai key sebagai path relatif. Gunakan direktori yang tidak dapat diubah bersamaan selama pemeriksaan. Jangan sertakan fixture modul lain.
2. Di masing-masing sisi, proyeksikan metadata menjadi satu JSON berisi tiga array `team`, `finance`, dan `archive` (array kosong eksplisit jika tidak ada). Setiap baris berisi `workspaceId`, `parentId`, `recordId`, `key`, `size` (angka) dan `sha256` (huruf kecil). Baris `archive` juga wajib menyertakan `kind` (`document` atau `report`) dan `version` (angka integer). Kolom yang sesuai:

| Cakupan | Relasi | workspaceId | parentId | recordId | key | size | sha256 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Team | `team_task_attachments a JOIN team_tasks t ON t.id = a.task_id JOIN mandates m ON m.id = t.assignee_mandate_id` | `m.workspace_id` | `a.task_id` | `a.id` | `a.object_key` | `a.size` | `a.digest` |
| Finance | `finance_proofs p` | `p.workspace_id` | `p.entry_id` | `p.entry_id` | `p.storage_key` | `p.byte_count` | `p.digest` |
| Archive | `archive_attachments f` | `f.workspace_id` | `f.target_id` | `f.id` | `f.storage_key` | `f.byte_count` | `f.digest` |

   Untuk arsip, gunakan juga `f.kind` dan `f.version`. Perubahan versi lampiran dianggap selisih meski key dan byte tetap sama.

   Gunakan tabel D1 untuk sumber dan schema `ayn_office` untuk target. Jalankan ekspor hanya di lingkungan uji lokal, dengan role yang telah diotorisasi membaca seluruh **fixture** dalam cakupan. Jangan melonggarkan RLS untuk memperoleh snapshot.
3. Jalankan dari root repo:

   ```sh
   node database/postgres/check-private-asset-parity.mjs d1.json r2-objects postgres.json storage-objects
   node --test tests/postgres/private-asset-parity.test.mjs
   ```

Exit **0**: metadata kedua sisi setara, ada setidaknya satu lampiran, dan ukuran serta SHA-256 seluruh byte yang tercakup cocok dengan metadata lokal masing-masing. Exit **1**: ada selisih atau kedua snapshot kosong; cek ringkasan `missing`, `orphan`, `mismatch`, dan selisih identitas metadata. Exit **2**: input tidak valid atau tidak bisa dibaca. Output hanya mencantumkan status dan jumlah, bukan nama objek, ID privat atau path. Untuk latihan rilis, isi **ketiga** kelompok metadata (termasuk kedua jenis arsip); hasil cocok dengan salah satu modul kosong bukan bukti jalur byte modul tersebut.

Hasil ini bukan bukti rollout, kesetaraan audit/izin akses, migrasi cloud, maupun kemampuan mengembalikan data. Jika ada selisih, tahan cutover, pertahankan D1/R2, koreksi hanya fixture, dan ulangi dari dua snapshot baru. Uji otorisasi browser dan latihan rollback tetap terpisah.

## Latihan lokal terpadu

Jalankan `node database/postgres/rehearse-v09.mjs` dari root. Skrip membuat database dan objek sintetis sendiri, tidak membaca backup pengguna atau cloud, dan menguji rollback lalu retry. Cakupan serta gap impor historis tercatat di [HANDOFF](../../docs/HANDOFF.md).
