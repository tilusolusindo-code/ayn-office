cat: /workspace/scratch/800ea3e4a7e7/closure-root/docs/V33_PORA_COVERAGE_PAGING.md: No such file or directory

## Bukti keuangan satu cohort

Tambahkan `evidence=finance` pada permintaan awal dan setiap halaman untuk
ringkasan Pimpinan: `financeEvidence` memisahkan snapshot tepat (ID event,
workspace, versi, dan waktu finalisasi), belum ada, dan tidak cocok. Tanpa
parameter itu bentuk respons tetap sama. PA mendapat `financeEvidence:null`;
tidak boleh membaca pemeriksaan atau nominal keuangan.

`frozenApprovedBudgetIdr` adalah penjumlahan RAB disetujui yang dibekukan
pada finalisasi masing-masing LPJ, bukan nilai per akhir tahun, arus kas,
atau pemakaian anggaran. Nominal baru tersedia jika periode WIB tertutup,
cohort tidak kosong, dan semua kegiatan selesai memiliki LPJ final dengan
bukti tepat. Bilangan desimal eksak; Rp0 terverifikasi berbeda dari `null`.
Cohort adalah status kegiatan saat ini, bukan rekonstruksi histori. Angka
seluruh cohort tidak dijumlah per halaman, dan lampiran/bukti asli, klasifikasi
kedua sisi transfer, serta laporan kas tahunan tetap belum terverifikasi.

## Aktivitas bulanan dan kuartalan (WIB)

Opsional `periods=activity` mengembalikan `periodCounts.monthly` (Januari hingga
Desember) dan `quarterly` (Q1–Q4) dari cohort tahunan berizin yang sama, sebelum
paginasi. Ketiga hitungan (kegiatan selesai, LPJ final yang valid pada pemeriksaan,
dan LPJ belum final/terverifikasi) cocok dengan ringkasan tahunan. Nol di bucket
adalah jumlah baris yang cocok dalam cohort, bukan klaim kelengkapan histori.
Pimpinan dan PA menerima hitungan yang sama, tanpa nominal dalam periodCounts.
Tidak menggabungkan Agenda, tahun buku, dampak, atau status publikasi/cutoff
historis. Tanpa parameter tersebut kontrak awal tetap sama.
