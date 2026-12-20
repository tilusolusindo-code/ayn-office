# UAT fisik Android dan iPhone 11 · 20 Desember 2026, 09.40 WIB

**Identifikasi build.** Metadata Cloudflare menunjukkan `46203105a035952b80b93731380a94c543f95ce3` aktif 100% sejak 09.26.50 WIB (versi Worker `068345d6-4d86-4915-bc30-b55a23503051`), didahului `7019cfb` sejak 09.18.48 WIB. Perbandingan PORA–Agenda, draf tindak lanjut dan pembukaan detail dari Laporan Eksekutif cocok dengan fitur `4620310` yang dilaporkan pada iPhone. Ini identifikasi kuat berdasarkan fitur dan waktu, bukan pembacaan versi dari perangkat. Android tidak melaporkan indikator unik versi; build di layar Android belum dapat disahkan hanya dari versi live atau parameter URL. Data pribadi tidak disalin.

| Perangkat | Lulus sesuai laporan pemilik | Tetap terbuka |
| --- | --- | --- |
| Android | Scroll formulir hingga Simpan tanpa menutup keyboard; Tugas saya menunjukkan 0 aktif; tanggal/waktu Notifikasi rapi. | Bar navigasi OS merah; indikator kalender perlu dicocokkan dengan daftar agenda aktif dan batas hari WIB. |
| iPhone 11 | Safe area atas, navigasi bawah, dark mode; komparasi PORA–Agenda; Laporan Eksekutif; draf tindak lanjut dibuka dengan judul otomatis; detail Persetujuan bisa dibuka dari laporan. | Overrun tanggal laporan/tenggat; ketebalan teks; outline merah; posisi ikon tambah; kepadatan baris persetujuan; teks cakupan, WIB dan refresh. |
| Aksi | Instalasi PWA dan Storage sebelumnya sudah lulus. | Penyimpanan tugas dan pemberian keputusan tidak diuji ulang dalam sesi ini; tidak dihitung sebagai bukti fisik baru. |

**Retest terfokus berikutnya:** catat kode dari Profil dan pengaturan → Keamanan dan bantuan pada build yang sudah menampilkan label. Android: bandingkan bar di Chrome biasa dan ikon PWA tanpa instal ulang; kalender: satu hari dengan agenda aktif, satu hari kosong, dan satu agenda yang berakhir tepat 00.00 WIB bila ada fixture. iPhone: cek kedua field tanggal, fokus saat navigasi/keyboard, ikon, baris panjang dan tipografi dengan pengaturan aksesibilitas pribadi tetap dihormati. Bar OS, efek Bold Text, dan keputusan Kalender pada data staging tidak disimpulkan dari pengujian browser desktop.

[Daftar tindakan manual V1–V3](V1_V3_MANUAL_GATES.md). Production NO-GO.
