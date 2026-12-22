# V3.3 · Lapisan Peta Wilayah

Peta tetap memakai batas dan lokasi katalog sintetis yang dibundel, bukan data batas administratif resmi. Dari Filter peta, pilih PORA atau Agenda kantor jika mandat workspace yang dipilih mengizinkan. Filter hari menggunakan WIB dan membatasi tampilan pada kegiatan yang beririsan dengan hari itu. PORA dapat kembali ke semua tanggal; Agenda kantor kembali ke hari ini. Area dan lapisan dapat direset terpisah. Angka mencakup halaman yang dimuat, bukan total workspace.

Data tetap melalui jalur peran/mandat yang sudah ada. Agenda pribadi, agenda batal dan agenda tanpa titik katalog tidak diproyeksikan; catatan dan alamat bebas tidak dipindahkan ke komponen peta. Tidak ada geocoding, pelacakan, atau tile eksternal. Data produksi tetap memerlukan wilayah yang disepakati serta dataset dengan lisensi, tahun, CRS, atribusi dan batas redistribusi yang terverifikasi. Belum ada dataset resmi atau perubahan backend.

Verifikasi terfokus: `pnpm exec vitest run tests/unit/gis-layer-data.test.ts` memeriksa batas WIB dan penyaringan agenda privat/batal. Integrasi mobile pada peningkatan GIS tetap diperiksa sebelum deployment.

## Perbandingan dua sumber
Mandat workspace owner/asisten yang sama dapat membuka perbandingan PORA dan Agenda kantor. Dua sumber memakai hari WIB yang sama dan jalur server yang sudah ada, dengan paginasi independen. Jumlah yang ditampilkan mencakup halaman aktif; titik bersama dihitung sekali pada kolom titik unik. Nama sumber tampak pada detail lokasi. Saat satu sumber gagal atau sedang dimuat, ringkasan gabungan dan marker gabungan tidak ditampilkan, sehingga nol palsu atau data lama tidak muncul. Mandat event/divisi tidak memiliki akses perbandingan; perubahan mandat melepas kedua permintaan lama.
