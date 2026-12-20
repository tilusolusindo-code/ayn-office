# PWA, Notifikasi dan Kalender

## PWA · V0.1 dan V0.8

Manifest menyediakan mode standalone, ikon aplikasi dan start URL origin kantor. Service worker dapat terdaftar di HTTPS atau localhost untuk pengembangan. Ia tidak memasang fetch handler, membuka Cache Storage atau menyimpan konten. Halaman privat dan API tetap melalui pemeriksaan server pada setiap permintaan. Uji iklan instalasi browser dan peluncuran dari Home Screen pada perangkat nyata sebelum rilis.

V0.8 menyediakan prompt Chromium hanya setelah interaksi pengguna. Tombol menolak klik ganda saat menunggu; hasil prompt diterima belum dihitung terpasang sampai sinyal `appinstalled` atau mode standalone terdeteksi. Jika ditolak atau gagal, panduan dibuka tanpa memasang ulang secara otomatis. Tidak ada perubahan cache data privat, start URL, atau scope manifest.

### Memasang di ponsel

- **Android.** Buka AYN Office di Chrome. Pilih **Instal aplikasi** jika tersedia, atau buka menu Chrome dan pilih **Tambahkan ke layar utama**. Buka AYN Office dari ikon yang baru muncul.
- **iPhone.** Gunakan iOS 16.4 atau lebih baru untuk Web Push. Buka AYN Office di Safari, pilih **Bagikan → Tambahkan ke Layar Utama**, aktifkan **Buka sebagai App Web** bila tersedia, lalu pilih **Tambah**. Buka aplikasi dari ikon Home Screen.
- **Izin notifikasi setelah Web Push tersedia.** Dari aplikasi yang sudah terbuka, masuk ke **Pengaturan → Notifikasi → Aktifkan di perangkat ini** lalu pilih **Izinkan** pada dialog sistem. Jika sebelumnya ditolak, ubah izin di pengaturan notifikasi sistem. Pada iPhone, izinkan tampilan layar terkunci di pengaturan sistem jika diinginkan. Tombol izin menjadi bagian dari V0.7.

## Google Calendar · V0.2

### Koneksi dan pemilihan kalender

Pimpinan atau PA dengan mandat workspace aktif dapat menghubungkan akun Google yang memiliki email terverifikasi sama dengan sesi Access. Satu identitas AYN dan satu akun Google masing-masing hanya dapat memiliki satu koneksi di satu workspace. Ini membatasi dampak pencabutan grant OAuth pada proyek Google yang sama. Daftar dan pilihan kalender dibatasi pada kalender milik akun tersebut.

Worker menggunakan authorization code, PKCE S256, dan state sekali pakai yang terikat ke sesi serta workspace selama sepuluh menit. OAuth memakai redirect tepat pada origin kantor dengan path `/`. Halaman membersihkan code dan state dari URL serta mengirimkannya lewat POST same-origin. Mekanisme itu memungkinkan cookie SameSite Strict dipakai dari halaman kantor setelah browser kembali dari Google. Token penyegaran dan verifier PKCE dienkripsi dengan AES-GCM serta konteks identitas yang sesuai. Pilihan kalender dan perubahan koneksi diaudit tanpa menyimpan token atau detail agenda pada audit.

Pemutusan koneksi menghentikan operasi kalender terlebih dahulu, lalu mencabut grant melalui Google. Jika Google gagal merespons, UI menawarkan pencabutan ulang. Izin yang kedaluwarsa memerlukan pemutusan dan penghubungan ulang. [Konfigurasi deployment](DEPLOYMENT.md#google-calendar-oauth)

### Pengiriman agenda, rekonsiliasi Meet dan briefing

- Pihak dengan mandat aktif memilih **Kirim ke Google** pada agenda bersama. Persetujuan per agenda hanya mengekspor judul, waktu mulai, dan waktu selesai. Agenda pribadi, catatan, lokasi dan daftar peserta berada di luar payload. Pemetaan dipatok ke akun, kalender dan generasi koneksi yang disetujui.
- Pemetaan versi bertindak sebagai outbox D1. Pengiriman mengklaim lease, mengecek mandat dan grant terkini, serta memakai ID event stabil. Cron dijadwalkan setiap sepuluh menit dengan maksimal empat item per pemanggilan. Pengguna juga dapat memproses satu item dengan **Sinkronkan ulang**.
- AYN menjadi sumber jadwal yang dikirim ke Google. Worker membandingkan fingerprint field terkelola dan memakai ETag untuk perubahan atau pembatalan. Perubahan langsung atas judul/jam di Google memicu status konflik. Sinkronisasi menahan perubahan atau penghapusan acara terkelola bila ada peserta yang ditambahkan secara eksternal atau daftar peserta dari provider tidak lengkap. Operasi tanpa perubahan tidak mengirim mutasi; calendar pin dan ETag tetap berlaku untuk perubahan yang sah.
- Opsi Meet menyertakan `conferenceData.createRequest` dengan ID tetap dan `conferenceDataVersion=1`. Worker membaca kembali hasil asinkron. Hanya tautan HTTPS Google Meet yang ditampilkan kepada pengguna dengan akses agenda bersama.
- **Briefing hari ini** memakai batas hari zona perangkat serta izin agenda yang sama. Jumlah kegiatan, benturan dan pembatalan mencakup seluruh hari. Daftar memuat maksimal lima agenda berlangsung atau berikutnya.

### Impor bertahap dan pemakaian kuota

- Pemilik koneksi meninjau pratinjau kalender secara privat. Tombol **Periksa perubahan di Google** mengambil maksimal 40 event per permintaan dan hanya meminta field yang diperlukan. Cursor halaman tersimpan di D1. Setelah halaman terakhir, pemeriksaan berikutnya memakai sync token. Pembacaan dan pagination pratinjau lokal tidak menghubungi Google.
- D1 menyembunyikan pratinjau dari pemindaian sebelumnya saat Google mengembalikan 410. Pemindaian ulang dijalankan bertahap melalui tombol yang sama. Pemetaan salinan yang sudah diimpor tetap tersimpan sehingga event tidak tersalin ulang setelah reset.
- Pada jalur impor/delta lama, hanya acara bertimestamp yang dikonfirmasi dan belum berakhir dapat ditinjau. Event pribadi, rahasia, seharian, berulang, event sistem Google dan event yang dikelola AYN dikecualikan. Pemilik koneksi menyetujui penyalinan judul dan waktu per event. Salinan berada dalam agenda bersama dan tidak dikirim kembali ke Google pada checkpoint ini. Perubahan atau pembatalan Google mengoreksi pratinjau. Untuk salinan yang sudah dibuat, perubahan tersebut masuk daftar tinjauan.
- Penarikan memerlukan aksi pengguna, dengan jeda sedikitnya lima detik saat berhalaman dan satu menit setelah pemeriksaan selesai. Pull dan pengiriman agenda memakai cooldown D1 bersama saat Google membatasi permintaan. Cron memakai ulang access token dalam batch kecil. Perubahan lokasi dan catatan AYN yang tidak memengaruhi event terbit tidak memicu permintaan Google.

### Tinjauan perubahan dari Google

Perubahan judul, waktu atau pembatalan pada agenda yang telah tertaut atau disalin ditinjau dari halaman delta yang sama. Pemilik koneksi melihat versi AYN saat ini berdampingan dengan snapshot Google. Versi lokal dan revisi Google diperiksa kembali saat konfirmasi. Aplikasi menolak keputusan terhadap agenda atau pratinjau yang sudah berubah.

- **Terapkan versi Google** mengubah judul dan waktu atau menerapkan pembatalan di AYN. Lokasi dan catatan AYN tetap tersimpan. Untuk event tertaut, versi diterima dicatat sebagai sudah sinkron sehingga perubahan yang sama tidak dikirim kembali. Perubahan AYN berikutnya tetap menggunakan pengecekan fingerprint dan ETag.
- **Pertahankan AYN** mencatat keputusan dan membiarkan kedua jadwal tetap seperti saat ditinjau. Untuk tautan keluar dengan perubahan Google yang belum diselaraskan, pengiriman tetap dijeda. Salinan agenda tetap bisa dikelola di AYN tanpa mengubah event sumber di Google.
- Perubahan menjadi privat atau bentuk yang belum didukung menghapus detail pratinjau. Cursor 410 menyembunyikan usulan dari epoch lama. Tinjauan dan penerapan tidak meminta ulang event Google.

Pada konstruktor PostgreSQL loopback opt-in, impor seharian maupun seri seharian menyimpan tanggal asli dan akhir eksklusif, bukan jam buatan; discovery seri dan impor bertimestamp juga tersedia dengan provider sintetis. [Kontrak Google Events](https://developers.google.com/workspace/calendar/api/v3/reference/events) menetapkan akhir eksklusif; [aturan zona waktu provider](https://developers.google.com/workspace/calendar/api/concepts/events-calendars#time-zones) menjadi alasan discovery/seri seharian memverifikasi zona `Asia/Jakarta`. Siklus nyata, penimpaan Google dari keputusan **Pertahankan AYN**, penarikan otomatis, dan briefing lewat Web Push belum aktif.

## Web Push · V0.3 dan V0.7

V0.3 menyimpan kejadian aktivasi, perpanjangan, serah terima, dan pencabutan akses dari audit D1 sebagai notifikasi dalam aplikasi. Status baca disimpan per penerima. Label workspace, event, dan divisi hanya muncul selama mandat terkait masih aktif. Pemberitahuan pencabutan tampil tanpa label cakupan selama pengguna masih punya akses lain di workspace yang sama.

Team Office menghasilkan notifikasi penugasan dan transisi dari audit tugas. Cron lokal memeriksa tugas terbuka dan membuat pengingat mendekati tenggat (24 jam) serta terlambat, masing-masing maksimal satu per generasi penugasan dan mandat penerima. Kotak masuk menyaring pengingat ketika tugas sudah diajukan/disetujui atau akses berakhir. Pengiriman ke perangkat, subscription, preferensi kategori, jam tenang, dan payload layar kunci masuk tahap V0.7.

Pengalihan tugas menaikkan generasi dan membuat notifikasi `task_reassigned` kepada penerima baru saja. Pengiriman dan status baca lama tidak muncul kembali ketika tugas dialihkan balik; reminder baru dideduplikasi berdasarkan generasi.

Komentar tugas menghasilkan notifikasi untuk peserta lain dari hubungan penugasan aktif, tanpa teks komentar pada inbox. Audit dan kejadian disimpan bersama komentar; pembacaan/status baca mengecek pengarang, penerima dan penugasan terkini. Notifikasi tidak ditransfer saat serah terima.

Persetujuan administratif menghasilkan notifikasi pengajuan baru dan penarikan kepada pemeriksa, serta keputusan setuju/tolak kepada pengaju. Audit dan notifikasi disimpan atomik dalam D1; detail judul dan status baca hanya tersedia selama pasangan mandat dan relasi asli masih aktif. Notifikasi tidak dialihkan saat serah terima. Pada tahap V0.3 keputusan tersebut tidak memicu Web Push atau operasi domain.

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

### Status implementasi V0.7

- Simulator lokal: `ENABLE_DEMO=true` dan `ENABLE_PUSH_SIMULATION=true` dalam development. Di panel **Pengaturan notifikasi simulasi**, pengguna secara eksplisit mengaktifkan perangkat dan menyimpan kategori/jam tenang. Mode ini tidak membuka permission sistem dan tidak menghubungi provider.
- Cron D1 memproses kejadian akses, tugas dan persetujuan yang masih terlihat, pengingat agenda asli AYN 15 menit sebelum mulai, serta briefing harian bila ada agenda yang masih relevan. Perhitungan jam memakai offset perangkat yang disimpan saat pengguna menyimpan preferensi; simpan ulang setelah pindah zona atau offset DST. Agenda tertaut/diimpor Google tidak dikirim melalui AYN. Tidak ada perubahan ke pengaturan alarm Google pada checkpoint ini.
- Adaptor browser tersedia tetapi off. Untuk uji nyata development di kemudian hari, diperlukan flag terpisah `ENABLE_WEB_PUSH_TRANSPORT=true`, variabel `WEB_PUSH_VAPID_SUBJECT`, kunci publik `WEB_PUSH_VAPID_PUBLIC_KEY`, kunci privat `WEB_PUSH_VAPID_PRIVATE_KEY` yang disimpan sebagai secret, provider yang diizinkan dan izin di perangkat. Jangan aktifkan atau memasang konfigurasi di production. Checkpoint ini tidak membuat kunci atau memanggil provider sungguhan.
- Klik pada notifikasi generik membuka origin AYN; tag buram diperiksa terhadap sesi/perangkat dan akses yang masih sah sebelum membuka bagian agenda atau inbox. Bila sesi sudah tidak aktif pengguna harus login dan refresh biasa; tidak ada konten privat dalam fragment, payload, maupun teks layar kunci.

## Antrean PostgreSQL V0.9

Migrasi `0036_push_queue.sql` memisahkan role HTTP dan pemroses. Build staging bersifat fail-closed: `AYN_STAGING_PUSH_SIMULATION=true` memerlukan `AYN_STAGING_PUSH_HYPERDRIVE_ID` yang berbeda dari binding aplikasi; default tetap tidak aktif. Gunakan kredensial login tersendiri yang hanya menjadi anggota `ayn_staging_push_runner`. Build ini tidak menyiapkan pemicu Cron, provider Google, atau secret VAPID. Uji konkurensi lokal membuktikan deduplikasi klaim dan pencabutan sesi, bukan pengiriman push sungguhan.
