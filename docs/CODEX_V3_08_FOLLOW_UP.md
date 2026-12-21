# V3-08 · Persetujuan ke Tugas

Codex mengerjakan jalur PostgreSQL/API dan UI Persetujuan → Tugas pada branch `feat/codex-approval-follow-up`. Cakupannya meliputi tugas pengaju dari persetujuan final dengan konfirmasi reviewer, idempotensi, receipt audit, dan tes lokal. Dot tetap memegang Calendar, sinkronisasi, kontrak Google, dan pekerjaan rilis di branch integrasi. Pemilik modul tetap terpisah.

Kandidat lokal memakai gate eksplisit dan default off. Staging, konfigurasi cloud, dan production tidak dipromosikan dari branch ini.

## Kontrak kandidat

- Sumber: Persetujuan administratif yang telah disetujui. Reviewer asli dan pengaju harus masih terhubung oleh mandat aktif. Pengaju menerima tugas dengan judul baru, tenggat WIB, dan deskripsi kosong. Keputusan dan isi Persetujuan tetap utuh.
- `GET /api/v1/approvals/:mandateId/:approvalId/task-follow-up` mengembalikan `{state, sourceVersion}` tanpa detail tugas atau isi Persetujuan. State `ready` membuka formulir dan `created` menutup kemungkinan penugasan ulang. `taskId` hanya ikut jika mandat reviewer masih boleh membuka tugas tersebut. Team Office mengecek ulang lewat `GET /api/v1/team/:mandateId/tasks/:id` bila tugas di luar halaman pertama. ID tetap di memori navigator, tanpa URL halaman atau penyimpanan browser.
- `POST` pada path yang sama mewajibkan origin sama, sesi, `confirm:true`, `id`, `title`, `dueAt`, dan versi sumber. `201` berarti tugas baru, `200` berarti replay identik. Permintaan berbeda setelah tercatat atau versi kedaluwarsa mendapat `409`. Rute nonaktif atau scope di luar mandat mendapat `404`. Bentuk daftar Persetujuan lama tetap sama.
- Migrasi aditif `0049_approval_task_follow_up.sql` menambah receipt immutable dengan RLS pada reviewer sumber. Task, audit Tugas, dan receipt harus commit dalam transaksi yang sama dengan penguncian workspace. Role runtime tidak mendapat UPDATE/DELETE receipt.
- Rute hanya dipasang pada profil PostgreSQL development dan membutuhkan `ENABLE_POSTGRES_STAGING_APPROVAL_FOLLOW_UP=true` secara eksplisit. Binding belum ditambahkan pada konfigurasi cloud dan tidak diizinkan oleh artefak promosi yang ada. Rollback fitur menghentikan rute dengan menonaktifkan flag dan mempertahankan receipt dan tugas yang sudah tercatat. D1 tidak memperoleh rute tulis baru.


## Cakupan penerimaan dan gerbang yang tersisa

| Cakupan | Status |
| --- | --- |
| Antrean dan navigasi Command Center ke detail sumber | V3-06 sudah selesai. V3-08 memakai ulang navigasi mandat yang sama untuk berpindah dari receipt ke Tugas. |
| Persetujuan final → Tugas | Satu-satunya alur tulis V3-08 yang disebut konkret di matriks dan handoff. Kandidat lokal mencakup reviewer, konfirmasi, transaksi, retry, audit, dan buka tugas di luar halaman awal. Tugas yang pindah ke scope lain tidak lagi memberi tautan, tetapi receipt tetap tercatat. |
| Efek lintas modul lain | Blueprint memuat efek domain seperti event ke Agenda, laporan PORA, realisasi keuangan, dan snapshot CMS. Efek tersebut berasal dari aturan domain dan kriteria produk masing-masing. Dokumen V3-08 belum menetapkan sumber, aksi, dan mandat tambahan untuk alur tulis lain. V1-08 tetap membatasi Persetujuan administratif agar tidak menjalankan pembayaran, publikasi, atau mutasi domain otomatis. |
| Promosi dan UAT | PR #3 perlu diintegrasikan oleh Dot. Setelah bukti restore PostgreSQL/Storage aktual tervalidasi, perbarui pin migrasi/receipt promosi untuk 0049 dan binding flag yang eksplisit di staging privat. Verifikasi login runtime dan Access, lalu jalankan UAT dengan reviewer, pengaju dan identitas di luar scope. Buktikan konfirmasi, penerimaan tugas, navigasi receipt, satu audit pada retry serta tautan hilang ketika scope berubah. |

Pemeriksaan jalur lain pada matriks: V3-07 masih memerlukan bukti organisasi lintas mandat dan UAT, V2-10 menunggu katalog dan grant metadata operasional, G01 menunggu kebijakan mandat per Dapil, A07 menunggu bukti transfer, A10/A11 menunggu sumber yang disahkan dan jadwal terotorisasi. Tidak ada kandidat parsial yang dapat dinaikkan skornya hanya dari bukti lokal tambahan pada batch ini.
