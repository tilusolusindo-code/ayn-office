# AYN Office V1 · Pemolesan visual dan UAT final

Pemilik menyetujui arah desain kandidat `0d9a017` sebagai fondasi final. Pemolesan ini tidak mengubah halaman Beranda, logo, kolom data, izin, penyimpanan, aturan bisnis, atau API.

## Perubahan terfokus
- Keuangan memakai panah pemasukan/pengeluaran SVG dengan ukuran tetap. Angka panjang membungkus tanpa menggeser ikon atau membuat halaman bergulir horizontal.
- Kalender menandai hanya jadwal aktif yang beririsan dengan tanggal WIB. Agenda batal tetap tercantum sebagai riwayat, tetapi tidak menyalakan penanda. Hasil yang sedang dimuat, gagal, atau masih berhalaman tidak disajikan sebagai hitungan lengkap.
- Tombol Kembali mengikuti jejak navigasi internal; tautan langsung kembali ke Menu, bukan keluar dari aplikasi. Sheet tetap memakai dialog native, mengembalikan fokus ke pemicu, dan menyesuaikan tinggi dengan viewport yang masih terlihat ketika keyboard mengecilkannya. Transisi ringan dimatikan untuk preferensi reduced motion.
- Tugas, persetujuan dan dokumen menampung judul/alamat panjang, dengan pesan pemuatan, kosong, gagal, dan coba lagi yang lebih ringkas. Data identitas orang yang dikirim API saat ini hanya email; tidak ada nama tampilan terverifikasi yang boleh dikarang atau ditebak. Nama objek dan ruang kerja yang sudah tersedia tetap ditampilkan.
- Peta Wilayah tetap berbasis data sintetis lokal, tanpa tile/geokode berbayar atau permintaan lokasi baru. Label wilayah/titik lebih jelas; setelah zoom, peta bisa digeser dengan sentuhan atau tombol panah dan dipusatkan kembali.

## Satu putaran UAT final
1. Android: bandingkan mode gelap di Chrome dan ikon PWA. Periksa bar sistem, tap titik peta, serta ikon panah Keuangan. Jika PWA masih memakai warna lama, tutup dan buka kembali dulu, tanpa menghapus data.
2. iPhone: buka formulir yang panjang, gunakan keyboard, periksa area aman atas/bawah dan tombol tutup. Coba Kembali dari satu modul, termasuk ketika membuka tautan langsung.
3. Bandingkan satu agenda aktif dan satu agenda batal di kalender. Di Tugas/Persetujuan atau Dokumen, coba satu judul panjang dan satu keadaan kosong. Gunakan data sintetis. Tidak perlu mengulang tes Storage atau pemasangan PWA lama tanpa gejala baru.

Perilaku bar sistem milik Android/iOS dan keyboard perangkat fisik masih memerlukan UAT. Pengujian browser tidak dianggap bukti fisik.

## Release gate independen
Pemeriksaan baca-saja staging: Cloudflare Access tetap privat, preview URL mati, Cron kosong, binding Storage tetap ada, integrasi Google/Push nyata belum diaktifkan, scanner privat belum terpasang. Tidak ada aktivasi penyedia, percobaan pada data nyata atau perubahan production. Uji nyata Google/Push, kesiapan host scanner Rp0, konfirmasi lingkup histori/cutover dan dataset geografis operasional masih terpisah dari persetujuan visual.

## Bukti lokal
14 skenario browser desktop/mobile lulus pada modul yang berubah: navigasi dan fokus, sheet pada viewport sempit, SVG transaksi, indikator agenda setelah pembatalan, peta/geser, dan alur Keuangan serta Dokumen. Lint frontend/tests dan TypeScript lulus. Build di bawah anggaran gzip awal (104.419 B JS / 6.246 B CSS), Worker API byte-identik dengan kandidat sebelumnya. Suite backend lama tidak diulang.
