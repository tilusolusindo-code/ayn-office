# Usulan: naik jabatan tanpa undangan ulang (Ubah peran)

Status: **dikerjakan di cabang `feat/mandate-role-change` (PR terbuka, belum digabung)**. Pemilik memilih opsi C dengan catatan: pemilik membicarakannya dulu dengan anggota di luar aplikasi, lalu menaikkan jabatan dengan satu aksi tanpa penerimaan. Teks usulan di bawah dipertahankan apa adanya. Permintaan pemilik 23 Desember 2026: anggota yang berprestasi di sebuah event dapat dinaikkan ke tim inti tanpa dicabut dan diundang ulang dari nol. Dokumen ini hasil membaca kode, bukan uji. Tidak ada perubahan kode, SQL, atau staging.

## Yang ada sekarang

- Mandat dibuat lewat **undangan yang harus diterima** pemegangnya. Penerimaan memicu `apply_invitation_acceptance()` (`database/postgres/0003_iam_lifecycle.sql`), yang membuat mandat, mengaudit, dan pada serah terima menutup mandat lama serta memindahkan anak-anaknya ke mandat baru.
- Hierarki dan lingkup dikunci oleh `access_delegation_rules`: owner membuat assistant, administrator, dan treasurer (lingkup workspace); assistant membuat event_lead (event); event_lead membuat division_lead (divisi); division_lead membuat member.
- Aksi di tab Mandat aktif: **Perpanjang**, **Serah terima jabatan** (orang lain memegang peran yang sama), **Cabut**. View `eligible_mandate_handovers` mensyaratkan peran sama dan email berbeda, sehingga serah terima **tidak bisa** dipakai untuk mengubah peran.
- Peran `administrator` tidak punya pembuatan tugas (lihat `managerRoles` di `apps/office/src/team-panel.tsx`).

## Mengapa ini bukan perubahan kecil

"Naik jabatan" (misalnya event_lead menjadi assistant tim inti) berarti **induk berbeda** (owner, bukan assistant) dan **lingkup berbeda** (workspace, bukan event). Bawahan mandat lama (division_lead dan member) harus dipindah atau ditutup. Perubahan ini menyentuh view dan trigger SQL, adapter D1 dan PostgreSQL, kontrak, UI, dan aturan otorisasi. Migrasi baru ke staging memerlukan persetujuan terpisah.

## Pilihan

| Opsi | Isi | Perubahan | Risiko |
| --- | --- | --- | --- |
| **A. Undang ulang sekali klik (disarankan dulu)** | Tombol "Naikkan jabatan" di Mandat aktif membuka formulir Buat undangan dengan email pemegang sudah terisi dan peran baru dipilih pemilik. Pemegang menerima undangan; mandat lama dicabut pemilik setelah itu | UI saja, memakai route `invitations` dan `DELETE mandates` yang ada. Tanpa SQL baru | Rendah. Persetujuan penerima dan audit tetap. Selama dua langkah, pemegang punya dua mandat; bawahan mandat lama ikut tertutup saat mandat lama dicabut, jadi urutan harus dijelaskan di layar |
| **B. Undangan "ubah peran" bawaan** | Undangan dengan `replaces_mandate_id` yang boleh berbeda peran untuk email yang sama. Penerimaan menutup mandat lama dan memindahkan bawahan secara atomik | Migrasi baru untuk view `eligible_mandate_handovers`, trigger, dan audit `mandate.role_change.accepted`; padanan D1; kedua adapter; kontrak; UI; tes unit dan e2e termasuk penolakan | Sedang sampai tinggi: otorisasi dan SQL. Perlu rehearsal PGlite, mutation check, dan persetujuan sebelum migrasi ke staging |
| **C. Naik langsung tanpa penerimaan** | Pemilik mengubah peran sepihak | Mirip B tetapi tanpa penerimaan | **Tidak disarankan.** Melewati persetujuan pemegang dan pola audit sekarang |

## Batas keamanan untuk A dan B

Hanya pemilik (induk yang berhak menurut aturan delegasi); pemilik tidak menaikkan dirinya sendiri; peran owner tidak dibuat lewat jalur ini (tetap lewat serah terima); peran baru hanya yang diizinkan `access_delegation_rules` untuk induk; konfirmasi dua langkah; semua kegagalan menolak (fail-closed); tidak ada hapus data.

## Keputusan yang diperlukan dari pemilik

Pilih A (cepat, aman), B (lengkap, lebih berat), atau A sekarang lalu B kemudian. Setelah dipilih, implementasi dikerjakan di cabang terpisah dan digabung hanya setelah tes lulus. **Skor 61/85 tidak berubah; production NO-GO.**

## Implementasi opsi C (cabang `feat/mandate-role-change`)

- **SQL** `database/postgres/0053_mandate_role_change.sql`: fungsi `ayn_office.change_mandate_role(...)` (SECURITY DEFINER) yang memeriksa ulang semuanya: pelaku harus mandat owner aktif; target harus bawahan aktif pelaku di ruang kerja yang sama dan bukan dirinya; peran sebelumnya harus cocok (`expectedRole`); peran baru harus ada di `access_delegation_rules` untuk owner pada lingkup workspace; target tidak boleh punya bawahan aktif; target tidak boleh sudah memegang peran baru. Mandat baru dibuat di bawah owner (akhir mandat tidak melampaui mandat lama), audit `mandate.role_changed` ditulis, lalu mandat lama ditutup. Pencabutan itu tidak dilaporkan sebagai "dicabut" kepada orangnya; ia menerima notifikasi "akses baru aktif". Trigger notifikasi diperluas ke aksi baru.
- **SQL** `0054_staging_mandate_role_change_role.sql`: hak EXECUTE untuk peran staging saja.
- **API**: `POST /api/v1/access/delegation/:mandate/mandates/:id/role` (kontrak `delegatedMandateRoleChange`), kode `204`, `400`, `404`, `409` (`has_children` atau berubah). Daftar mandat menerima `view=tree` (hanya berlaku bagi owner). D1 tidak punya adapter dan menjawab `404`.
- **UI**: tombol "Ubah peran" (hanya owner) dengan lembar konfirmasi, dan saklar "Tampilkan semua bawahan".
- **Bukti**: `tests/unit/postgres-mandate-role-change.test.ts` (PGlite dengan peran staging, 10 penolakan, satu keberhasilan, audit dan notifikasi, tiga mutasi pada penjaga SQL terdeteksi); `tests/e2e/mandate-role-change.spec.ts` (4 lulus: desktop dan mobile); tes delegasi, akses, dan password terkait tetap lulus; tsc dan eslint bersih.
- **Belum dilakukan**: migrasi 0053 dan 0054 **belum diterapkan ke staging** (staging juga masih tertinggal sekitar 20 migrasi lain dan Worker lama), tidak ada pemasangan Worker, tidak diuji di perangkat. Suite penuh tidak dijalankan di sandbox ini. Skor **61/85 tidak berubah**; production **NO-GO**.
