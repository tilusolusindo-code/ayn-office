# Database

D1 merupakan target pertama. Migrasi `0001_identity_and_access.sql` memasang workspace, daftar cakupan event dan divisi, identitas, mandat, undangan, sesi, serta audit akses. Migrasi `0002_atomic_invitation_identity.sql` membuat identitas, mandat dan audit di statement penukaran yang sama. Cakupan awal hanya memuat identitas dan nama event/divisi yang diperlukan untuk otorisasi. Model agenda, kepanitiaan dan event bisnis mengikuti milestone berikutnya.

- Identitas memakai subject dari issuer Access yang dikonfigurasi. Email akun dicocokkan saat undangan ditukar dan sesi dipakai.
- Cakupan bertingkat menggunakan foreign key gabungan untuk mencegah divisi lintas event atau event lintas workspace. Mandat dan undangan menyimpan parent serta masa berlaku masing-masing.
- `active_mandates` menelusuri rantai aktif dari mandat pimpinan. `redeemable_invitations` menerapkan batas peran, cakupan dan waktu sebelum penukaran gabungan. Trigger membuat mandat dan audit saat undangan berhasil ditukar.
- Simpan token undangan dan sesi dalam hash SHA-256. Gunakan detik Unix UTC pada kolom waktu IAM agar perbandingan dilakukan langsung di SQLite. Kontrak API mengeluarkan waktu sebagai ISO 8601. Nilai uang kelak memakai integer.
- Gunakan parameter terikat untuk kueri dan tempelkan pemeriksaan cakupan pada setiap operasi privat. Sebelum memindahkan D1 ke penyimpanan lain, pelihara perilaku transaksi, foreign key dan resolusi rantai mandat.

Jalankan `pnpm db:migrate:local` untuk menerapkan migrasi ke simulator D1. [Panduan deployment](DEPLOYMENT.md)
