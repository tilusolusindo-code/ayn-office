# AYN Office V1 · UAT alur native

Build sebelumnya `ebbd70f` ditolak untuk modul di luar Beranda. Beranda dan logo dipertahankan; judulnya menjadi **Ringkasan hari ini**. Desain baru memakai identitas AYN Office dan standar interaksi pada referensi pemilik, bukan menyalin aset atau merek.

| Ruang kerja | Alur baru |
| --- | --- |
| Keuangan / Penggantian biaya | Buku kas langsung, saldo resmi besar, aksi Catat/Ekspor/RAB, transaksi dikelompokkan tanggal. Daftar pengajuan dengan filter tahap dan detail terpisah. |
| Tugas / Persetujuan | Antrean berkelompok, filter bersegmen, pencarian/aksi ringkas, detail dan keputusan dalam panel fokus. |
| Agenda | Segmen Hari/Minggu/Bulan, penanda agenda, linimasa WIB dan tombol kontekstual. Google Calendar, formulir dan detail tetap tersedia. |
| Sekretariat / Dokumen | Register langsung, folder berdasarkan jenis surat, pembaca dokumen/template, riwayat dan aksi mengikuti mandat. |
| Peta wilayah | Canvas utama berbasis SVG dari katalog **sintetis lokal**; batas dan penanda tidak bergantung pada WebGL. Filter, zoom, geser (saat diperbesar), lokasi dan detail tetap ada. Agenda/PORA memakai MapLibre dengan fallback SVG yang juga menampilkan geometri. Tidak ada tile, geocoder atau data lokasi yang dikirim ke layanan luar. |
| Pengaturan / Notifikasi | Daftar berkelompok dengan ikon dan halaman fokus untuk tema, mandat, pemasangan dan sesi. Inbox ringkas dan kontrol perangkat simulasi terpisah. |
| PORA / CMS / Perdagangan demo / Undangan | Rute langsung, navigasi bersegmen dan sheet kontekstual untuk program, event, naskah, demo, undangan dan mandat. |

## UAT Android dan iPhone (satu putaran)
1. Login staging. Pastikan Beranda tetap sama dengan judul baru; gunakan menu dan navigasi bawah untuk berpindah ruang kerja.
2. Buka saldo dan satu transaksi; coba filter penggantian, satu tugas dan satu persetujuan. Di Agenda pindah periode; buka satu surat dan satu dokumen. Gunakan data sintetis.
3. Di Android, buka Peta Wilayah: pastikan batas dan titik terlihat. Ketuk satu titik, perbesar, geser, pusatkan dan coba filter. Bandingkan warna bar sistem dalam tema gelap saat dibuka di Chrome dan dari ikon PWA. Tutup lalu buka kembali PWA bila masih memakai tampilan lama. Tidak perlu menghapus data atau menginstal ulang untuk UAT pertama.
4. Di iPhone, periksa area aman, keyboard pada satu formulir panjang, dan cara menutup lembar detail. Instalasi PWA dan uji Storage lama tidak diulang tanpa gejala baru.

Android/Chrome menerima warna antarmuka dari [manifest serta metadata halaman](https://web.dev/articles/add-manifest#theme_color). Kandidat memakai grafit sebagai warna awal dan menyelaraskan metadata dengan tema aktif setelah aplikasi dimuat, termasuk saat PWA kembali aktif. Warna bar milik sistem pada perangkat fisik tetap perlu dikonfirmasi.

Tidak ada perubahan API, status bisnis, izin, database, produksi, layanan berbayar atau aktivasi provider. Pagar rilis Google/Push nyata, scanner, histori dan lisensi data geografis operasional tetap terpisah dari UAT visual.

## Bukti pengujian
26 skenario Playwright (desktop dan emulasi mobile) lulus setelah mengulang dua skenario warna sistem/peta dengan pemilihan tema via keyboard. Cakupan termasuk alur nyata Agenda, Keuangan, Tugas, Persetujuan, PORA/LPJ, CMS/demo, undangan/mandat, Sekretariat/dokumen, navigasi responsif, dan peta sintetis dengan batas, penanda, zoom dan modal. Typecheck dan ESLint frontend plus spec lulus. Anggaran gzip startup 104.209 byte JS / 6.238 byte CSS; MapLibre tetap dimuat terpisah bila diperlukan. Bundel API byte-identik terhadap staging sebelumnya (`731b4e1656a7e0f8f5400ef8cf70f0d82481722b1c273d32da8c010e2442fc5c`). Tidak mengulang suite backend lama.
