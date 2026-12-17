# PWA, Notifikasi dan Kalender

## PWA · V0.1 dan V0.8

Manifest menyediakan mode standalone, ikon aplikasi dan start URL origin kantor. Service worker dapat terdaftar di HTTPS atau localhost untuk pengembangan. Ia tidak memasang fetch handler, membuka Cache Storage atau menyimpan konten. Halaman privat dan API tetap melalui pemeriksaan server pada setiap permintaan. Uji iklan instalasi browser dan peluncuran dari Home Screen pada perangkat nyata sebelum rilis.

### Memasang di ponsel

- **Android.** Buka AYN Office di Chrome. Pilih **Instal aplikasi** jika tersedia, atau buka menu Chrome dan pilih **Tambahkan ke layar utama**. Buka AYN Office dari ikon yang baru muncul.
- **iPhone.** Gunakan iOS 16.4 atau lebih baru untuk Web Push. Buka AYN Office di Safari, pilih **Bagikan → Tambahkan ke Layar Utama**, aktifkan **Buka sebagai App Web** bila tersedia, lalu pilih **Tambah**. Buka aplikasi dari ikon Home Screen.
- **Izin notifikasi setelah Web Push tersedia.** Dari aplikasi yang sudah terbuka, masuk ke **Pengaturan → Notifikasi → Aktifkan di perangkat ini** lalu pilih **Izinkan** pada dialog sistem. Jika sebelumnya ditolak, ubah izin di pengaturan notifikasi sistem. Pada iPhone, izinkan tampilan layar terkunci di pengaturan sistem jika diinginkan. Tombol izin menjadi bagian dari V0.7.

## Google Calendar · V0.2

- Gunakan Google Calendar API dan OAuth 2.0 authorization code dengan PKCE S256, redirect URI yang terdaftar, dan state sekali pakai yang terikat pengguna, sesi dan kedaluwarsa. Gunakan scope paling sempit sesuai operasi dan pilih kalender secara eksplisit. Pertukaran token dan refresh dijalankan di Worker. Refresh token terenkripsi di D1 dengan kunci Worker Secret. Pisahkan koneksi per pengguna dan workspace, audit perubahan tanpa token, hentikan sinkronisasi dan cabut token saat koneksi diputus.
- Sediakan pemetaan ID agenda AYN ↔ kalender dan event Google. Simpan zona waktu, versi atau ETag, status serta sync token per kalender. Tulis perubahan dan pembatalan AYN lewat outbox, sinkronkan perubahan dan pembatalan Google lewat incremental sync, dan lakukan full resync saat Google mengembalikan 410. Pisahkan event seharian dari event bertimestamp. Tetapkan sumber perubahan dan kebijakan konflik yang eksplisit. Gunakan ID stabil untuk operasi tulis yang aman diulang.
- Untuk Google Meet, kirim `conferenceData.createRequest` dengan ID permintaan stabil dan `conferenceDataVersion=1`, lalu rekonsiliasi hasil yang tertunda. Pastikan kalender mendukung pembuatan Meet dan batasi akses tautan sesuai mandat.
- Minta persetujuan sebelum mengirim detail agenda ke kalender eksternal. Batasi payload berdasarkan data yang diotorisasi untuk sinkronisasi. Kelola undangan peserta dan perubahan eksternal sebagai operasi yang eksplisit dan teraudit.

## Web Push · V0.3 dan V0.7

- Simpan subscription Web Push per perangkat di D1, terikat pada identitas terverifikasi. Minta izin hanya setelah aksi pengguna. Simpan kunci privat VAPID di Worker Secret dan bagikan kunci publik ke client. Validasi endpoint sebelum Worker mengirim data jaringan. Hapus subscription yang menjawab 404 atau 410. Perangkat lain dengan subscription aktif tetap dapat menerima.
- Scheduler Cloudflare Cron menghasilkan daily briefing dan pengingat agenda sesuai zona waktu pengguna. Gunakan kejadian tersimpan untuk tugas, undangan, persetujuan dan deadline. Simpan preferensi per kategori dan jam tenang per pengguna, termasuk rentang lintas tengah malam. Tunda pengiriman hingga jam tenang berakhir hanya jika pemberitahuan masih berlaku.
- Gunakan outbox dan kunci idempotensi per pengguna, sumber, versi kejadian, kategori dan waktu pengingat. Catat pengiriman per subscription dan tetapkan tag notifikasi agar pengiriman ulang mengganti notifikasi yang sama di perangkat. Klaim batch secara atomik, batasi jumlah operasi tiap pemanggilan Cron dan coba ulang kegagalan sementara dengan backoff. Bedakan penerimaan push service dari penerimaan pengguna.
- Untuk reminder agenda per pengguna gunakan satu kanal terpilih. Simpan kanal di jadwal pengingat. Atur event Google dengan `reminders.useDefault=false` dan override kosong bila AYN menjadi satu-satunya kanal dan AYN mengelola event tersebut. Untuk event Google eksternal yang pengingatnya tidak dikuasai AYN, gunakan Google sebagai kanal agenda secara default. Briefing harian dan notifikasi tugas tetap memiliki kategori masing-masing.
- Payload Web Push hanya berisi pengenal notifikasi buram. Service worker menampilkan teks generik yang aman untuk layar kunci. Klik membuka deep link di origin AYN yang memerlukan sesi dan pemeriksaan mandat terkini sebelum membuka record tujuan. Payload tidak memuat nama orang, judul agenda, lokasi, nominal, nama file atau tautan Meet.
- Periksa sesi yang relevan, preferensi dan mandat aktif tepat sebelum pengiriman. Saat penugasan berakhir, batalkan kiriman antrean dalam cakupan tersebut. Akses sah di cakupan lain tetap berlaku. Pemberitahuan generik yang sudah diserahkan ke sistem operasi tidak bisa ditarik kembali secara andal. Deep link harus menolak akses lama jika mandat sudah dicabut atau kedaluwarsa.

## Verifikasi dan biaya

Uji perangkat nyata dalam kondisi aplikasi ditutup dan layar terkunci, izin ditolak, subscription lama, dua perangkat, jam tenang lintas hari, pengulangan Cron dan putusnya akses saat data sedang mengantre. Uji Google OAuth dengan akun sintetis, perubahan dua arah, pembatalan, Meet, token kedaluwarsa, kegagalan sementara, konflik dan deduplikasi.

Target biaya tambahan Rp0 dengan Workers, D1, Cron Triggers dan Web Push standar tanpa penyedia notifikasi berbayar. Periksa paket dan kuota Cloudflare serta kuota dan persyaratan OAuth Google sebelum provisioning. Publikasi aplikasi OAuth atau verifikasi Google mungkin diperlukan sesuai jenis consent dan scope akun.

Rujukan [WebKit Web Push pada iOS](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/), [Google Calendar incremental sync](https://developers.google.com/workspace/calendar/api/guides/sync), dan [Cloudflare Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/).
