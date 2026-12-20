# V3.3 · Halaman cakupan LPJ tahunan PORA

Kandidat runtime PostgreSQL, default nonaktif sampai profil staging mengizinkan. Tidak ada perubahan migrasi, kontrak saldo kas, atau rilis production.

- Awal: `GET /api/v1/workspaces/:workspaceId/analytics/annual-pora-coverage?mandateId=...&year=2026`.
- Di setiap respons sukses, `counts` menghitung **seluruh** kegiatan yang saat dibaca berstatus selesai dan mulai dalam tahun WIB; jumlah LPJ final diperiksa terhadap waktu cek server. `events` memuat hingga 20 kegiatan, berurutan tanggal mulai lalu ID persis. Detail finansial hanya dihitung untuk baris halaman dan hanya diberikan pada Pimpinan berizin; PA tetap menerima cakupan tanpa nominal.
- `next` bernilai `null` di akhir, atau `{afterStartMs, afterId}` yang menunjuk baris terakhir halaman. Kirim keduanya tanpa perubahan ke parameter nama yang sama. Jangan membuat offset atau menebak ID. Parameter parsial/duplikat memberi 400, pasangan tidak cocok lagi pada cakupan yang diizinkan memberi 404. Mulai ulang dari halaman awal bila daftar aktif sudah berubah.
- Cakupan dan buku kas kini dapat berubah di antara permintaan. Ini bukan snapshot tersemat lintas halaman atau rekonstruksi as-of. LPJ final memakai versi dan waktu bukti bekunya; perbedaan terhadap buku kini ditandai. Menjumlahkan halaman atau menjadikannya total kas tahunan tidak sah.
