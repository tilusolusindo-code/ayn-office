# V3-08 · Persetujuan ke Tugas

Codex mengerjakan jalur PostgreSQL/API dan UI Persetujuan → Tugas pada branch `feat/codex-approval-follow-up`. Cakupannya meliputi tugas pengaju dari persetujuan final dengan konfirmasi reviewer, idempotensi, receipt audit, dan tes lokal. Dot tetap memegang Calendar, sinkronisasi, kontrak Google, dan pekerjaan rilis di branch integrasi. Pemilik modul tetap terpisah.

Kandidat lokal memakai gate eksplisit dan default off. Staging, konfigurasi cloud, dan production tidak dipromosikan dari branch ini.

## Kontrak kandidat

- Sumber: Persetujuan administratif yang telah disetujui. Reviewer asli dan pengaju harus masih terhubung oleh mandat aktif. Pengaju menerima tugas dengan judul baru, tenggat WIB, dan deskripsi kosong. Keputusan dan isi Persetujuan tetap utuh.
- `GET /api/v1/approvals/:mandateId/:approvalId/task-follow-up` mengembalikan `{state, sourceVersion}` tanpa detail tugas atau isi Persetujuan. State `ready` membuka formulir dan `created` menutup kemungkinan penugasan ulang.
- `POST` pada path yang sama mewajibkan origin sama, sesi, `confirm:true`, `id`, `title`, `dueAt`, dan versi sumber. `201` berarti tugas baru, `200` berarti replay identik. Permintaan berbeda setelah tercatat atau versi kedaluwarsa mendapat `409`. Rute nonaktif atau scope di luar mandat mendapat `404`. Bentuk daftar Persetujuan lama tetap sama.
- Migrasi aditif `0049_approval_task_follow_up.sql` menambah receipt immutable dengan RLS pada reviewer sumber. Task, audit Tugas, dan receipt harus commit dalam transaksi yang sama dengan penguncian workspace. Role runtime tidak mendapat UPDATE/DELETE receipt.
- Rute hanya dipasang pada profil PostgreSQL development dan membutuhkan `ENABLE_POSTGRES_STAGING_APPROVAL_FOLLOW_UP=true` secara eksplisit. Binding belum ditambahkan pada konfigurasi cloud dan tidak diizinkan oleh artefak promosi yang ada. Rollback fitur menghentikan rute dengan menonaktifkan flag dan mempertahankan receipt dan tugas yang sudah tercatat. D1 tidak memperoleh rute tulis baru.
