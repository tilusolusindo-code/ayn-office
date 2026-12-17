# Permissions

Checkpoint menyediakan endpoint diagnostik minimal. Implementasi login, sesi dan RBAC dijadwalkan pada checkpoint berikutnya.

Terapkan default deny. Permintaan privat memerlukan identitas terverifikasi, sesi aktif dan mandat aktif yang mencakup permission, workspace, event, dan divisi terkait. Pengguna dapat memiliki beberapa mandat independen.

Delegasi berjenjang mengikuti pimpinan, PA atau tim inti, ketua pelaksana, ketua divisi, kemudian anggota. Batas izin dan waktu mandat turunan mengikuti pemberi mandat. Pencabutan menilai rantai turunan dan menyimpan riwayat pekerjaan. Periksa pembatasan yang sama untuk listing, pencarian, ekspor dan file.
