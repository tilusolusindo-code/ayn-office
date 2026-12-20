# V3.3 · Lapisan Peta Wilayah

Peta tetap memakai batas dan lokasi katalog sintetis yang dibundel, bukan data batas administratif resmi. Dari Filter peta, pilih PORA atau Agenda kantor jika mandat workspace yang dipilih mengizinkan. Filter hari menggunakan WIB dan membatasi tampilan pada kegiatan yang beririsan dengan hari itu. PORA dapat kembali ke semua tanggal; Agenda kantor kembali ke hari ini. Area dan lapisan dapat direset terpisah. Angka mencakup halaman yang dimuat, bukan total workspace.

Data tetap melalui jalur peran/mandat yang sudah ada. Agenda pribadi, agenda batal dan agenda tanpa titik katalog tidak diproyeksikan; catatan dan alamat bebas tidak dipindahkan ke komponen peta. Tidak ada geocoding, pelacakan, atau tile eksternal. Data produksi tetap memerlukan wilayah yang disepakati serta dataset dengan lisensi, tahun, CRS, atribusi dan batas redistribusi yang terverifikasi. Belum ada dataset resmi atau perubahan backend.

Verifikasi terfokus: `pnpm exec vitest run tests/unit/gis-layer-data.test.ts` memeriksa batas WIB dan penyaringan agenda privat/batal. Browser sintetis desktop/mobile memverifikasi pemilihan sumber di sheet, tanggal WIB, pergantian lapisan dan daftar lokasi. UAT perangkat fisik untuk kandidat ini tetap terbuka.
