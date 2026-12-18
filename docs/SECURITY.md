# Security

Scaffold lokal menggunakan respons galat generik, header API tanpa cache, CSP, noindex, dan service worker tanpa cache konten. Worker Office mempunyai binding D1 lokal untuk akses. Worker website demo kelak memakai penyimpanan snapshot yang terpisah.

Untuk akses privat, Worker memverifikasi JWT Access, mencocokkan subject dan alamat email dengan sesi aplikasi dan membaca mandat aktif dari D1 pada tiap permintaan. Batas sesi mengikuti akhir JWT saat dibuat dan maksimum delapan jam. Sesi dicabut server saat pengguna mengakhirinya. Akhir sesi aplikasi terpisah dari sesi Cloudflare Access. Kebijakan Cloudflare Access harus menetapkan durasi dan MFA bagi akses sensitif.

Tautan undangan membawa token 256 bit pada fragmen URL. Halaman menghapus fragmen sebelum menampilkan aksi konfirmasi. Token hanya dikirim saat pengguna memilih menerima undangan. D1 menyimpan hash undangan dan sesi. Mutasi auth memeriksa origin. Simpan rincian undangan, JWT dan cookie di luar log.

Deployment privat memerlukan akun Access, kebijakan identitas dan MFA yang terverifikasi, pembatasan laju, konfigurasi rahasia dan uji alur ujung-ke-ujung pada hostname staging. Modul bisnis berikutnya harus menguji manipulasi ID, otorisasi pencarian, ekspor dan unduhan dengan cakupan lintas workspace/event/divisi.


Lampiran privat lokal menggunakan key R2 opaque nonpublik, query scope D1 dan generasi terkini, batas kuota 10/tugas, 5 MiB/file, allowlist MIME/ekstensi dan magic bytes/UTF-8, SHA-256 saat upload dan verifikasi unduhan. Byte dikirim sebagai attachment no-store/nosniff setelah audit akses. File tidak dipindai malware; jangan unggah data/file nyata. Tidak ada penghapusan atau rekonsiliasi orphan otomatis dan download yang sudah diterima tidak bisa dicabut; mitigasi wajib ditetapkan sebelum production.
