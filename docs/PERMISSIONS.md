# Permissions

Worker memverifikasi tanda tangan, issuer, audience dan kedaluwarsa JWT Access. Sesi aplikasi dibuat untuk subject dan email yang memiliki mandat aktif. Sesi tersimpan sebagai hash dengan cookie `__Host-ayn_session` beratribut Secure, HttpOnly dan SameSite Strict. Mutasi auth hanya menerima origin aplikasi.

| Pemberi mandat | Peran turunan | Cakupan |
| --- | --- | --- |
| Pimpinan | Asisten/tim inti, administrator atau bendahara | Workspace yang sama |
| Asisten/tim inti | Ketua pelaksana | Event di workspace pemberi mandat |
| Ketua pelaksana | Ketua divisi | Divisi di event pemberi mandat |
| Ketua divisi | Anggota | Divisi pemberi mandat |

Pimpinan dibootstrap oleh operator. Undangan terikat ke email Access dan mempunyai waktu berlaku sendiri. Saat ditukar, schema menguji bahwa parent tetap aktif, cakupan sama atau lebih sempit dan akhir masa mandat tidak melampaui parent. Mandat yang dicabut atau kedaluwarsa menghilangkan akses efektif seluruh cabangnya. Mandat lain yang sah tetap dapat dipakai. Baris historis tetap tersimpan.

Panel Undangan Tim memakai mandat pemberi undangan yang dipilih. API memeriksa sesi, pemilik mandat, peran turunan, workspace, event, divisi, dan batas masa berlaku sebelum mencatat undangan. Riwayat dan penarikan terbatas pada mandat penerbit. Tautan berlaku maksimal 24 jam dan dapat berakhir lebih awal sesuai akhir akses. Menarik tautan menghentikan penukaran sebelum penerimaan.

Pemberi mandat aktif dapat memperpanjang atau mencabut mandat turunan langsung. Perpanjangan hanya berlaku sebelum akses berakhir dan dibatasi oleh tanggal akhir induk. Turunan lebih dalam tetap memakai tanggalnya masing-masing. Pencabutan menghentikan akses efektif pada seluruh cabang termasuk penukaran tautan tertunda. Akses dari mandat independen tetap sah. D1 mencatat audit bersama pembaruan mandat dalam satu operasi.

Pemberi mandat aktif dapat menawarkan jabatan turunan langsung kepada penerus melalui tautan sekali pakai yang terikat pada email. Mandat lama tetap aktif sampai penerimaan. Penerus mewarisi jabatan, cakupan, tanggal akhir dan mandat turunan yang aktif. Tautan yang diterbitkan langsung dari jabatan lama berhenti berlaku setelah penerimaan. Perpanjangan atau pencabutan mandat sebelum penerimaan membatalkan tawaran tersebut. Pengalihan mandat pimpinan tetap mengikuti proses operator.

Endpoint cakupan saat ini menguji izin membaca metadata lingkup. Modul bisnis wajib menambahkan izin tindakan dan pembatasan informasi, termasuk mandat eksplisit untuk informasi pribadi pimpinan.

Kotak masuk notifikasi memeriksa JWT Access, sesi, identitas penerima, dan mandat di D1 pada pembacaan dan saat menandai dibaca. Entri aktivasi, perpanjangan, dan serah terima hanya terlihat selama mandat aslinya masih aktif. Pemberitahuan pencabutan tetap bersifat umum dan hanya terlihat jika penerima masih mempunyai mandat lain di workspace yang sama.

Notifikasi tugas bagi anggota membutuhkan mandat penerima dan mandat penugasan asli yang sama dan masih aktif. Notifikasi mulai/ajukan pemeriksaan hanya terlihat oleh atasan langsung yang merupakan penerima asli dan masih berwenang. Pergantian/pencabutan mandat menghentikan akses; notifikasi lama tidak dialihkan ke penerus. Reminder hilang ketika tugas tidak lagi terbuka atau tenggat sudah berubah kategori. Pemeriksaan yang sama berlaku saat menandai dibaca.

## Team Office

Direktori menampilkan mandat anggota langsung yang aktif dalam workspace, event, dan divisi yang diizinkan oleh mandat pemberi tugas. Penerima melihat pekerjaan yang ditautkan ke mandat pilihannya. Mandat lain dari pengguna yang sama membuka daftar terpisah.

Pemberi tugas memilih anggota aktif dan tenggat dalam masa mandat penerima. Penerima dapat memulai tugas dan mengajukannya untuk pemeriksaan. Pengelola langsung dapat menyetujui atau mengembalikan hasil. Pencabutan atau kedaluwarsa mandat segera menghentikan akses penerima. Riwayat tugas tetap tersedia bagi pengelola langsung yang masih berwenang.

Pengelola langsung dari mandat penerima yang masih aktif dapat menambah/menghapus item checklist selama tugas berstatus ditugaskan atau dikerjakan. Hanya penerima dengan mandat penugasan asli yang aktif dapat mencentang dan membuka kembali item saat tugas dikerjakan. Pengajuan mensyaratkan semua item yang belum dihapus selesai. Semua mutasi memeriksa sesi, rantai mandat, versi tugas dan status dalam statement D1; setelah pencabutan hanya pengelola yang masih berwenang dapat membaca checklist historis, tanpa mengubahnya.

Pengalihan hanya dapat dilakukan oleh pengelola langsung yang aktif, untuk tugas belum selesai, ke anggota langsung berbeda identitas dengan mandat aktif, jabatan serta workspace/event/divisi persis sama. Penerima lama boleh sudah dicabut atau kedaluwarsa jika pengelola masih memiliki hubungan yang sah. Server memeriksa versi dan tenggat dalam mandat baru; mutasi mengakhiri akses penerima lama dan mengembalikan status ke ditugaskan. Penerima baru mendapat isi tugas, checklist beserta progres, riwayat komentar dan lampiran; alasan pengalihan tersimpan pada audit internal. Notifikasi dan reminder tidak ikut dialihkan atau kembali terlihat dari generasi lama.

Komentar memakai cakupan tugas yang sama: penerima dengan mandat asal dan pengelola langsung dapat membaca. Pengelola aktif dapat membaca riwayat anggota yang aksesnya berakhir, tetapi append baru memerlukan mandat penerima dan pengelola yang efektif serta status tugas belum selesai. Server mengambil pengarang dari mandat yang dipilih, tidak dari payload; pengguna dengan mandat lain tidak dapat membaca atau menulis. Riwayat mengikuti hak akses tugas saat serah terima pengelola, tetapi notifikasi lama tetap terkait pasangan peserta awal dan tidak dialihkan. Notifikasi tidak dikirim ke identitas pengarang sendiri dan tidak berisi teks komentar. Append memerlukan generasi penugasan aktif agar draft dari sesi sebelumnya tidak terkirim ke penerima baru.

## Persetujuan administratif

Pengaju dengan mandat aktif non-pimpinan dan atasan langsung aktif berbeda subject dapat mengirim pengajuan administratif umum. Server mematok mandat pengaju serta pemeriksa asli. Hanya pengaju dapat menarik permintaan tertunda; hanya pemeriksa langsung asli yang masih aktif dengan hubungan asli yang sah dapat menyetujui/menolak. Keputusan final tidak dapat diubah. Isi hanya terlihat oleh pengaju dengan mandat asal aktif dan pemeriksa dengan hubungan asli yang masih berlaku. Pengaju aktif dapat menarik permintaan yang tidak lagi memiliki pemeriksa sah setelah serah terima; pengajuan tidak dialihkan otomatis kepada penerus. Pencabutan/akhir mandat pengaju menghapus akses pemeriksa; mandat independen tidak memberikan akses. Notifikasi selalu memeriksa kedua mandat dan hubungan terkini, termasuk saat menandai dibaca.

Persetujuan administratif tidak memberikan kewenangan melakukan pembayaran, menerbitkan konten, mengubah agenda atau mengakses modul lain. Adapter dan izin khusus modul wajib dibuat sebelum keputusan dapat memicu operasi domain.

## Agenda

Mandat workspace aktif berperan `owner` atau `assistant` memberi izin membaca, membuat, mengubah dan membatalkan agenda bersama di workspace tersebut. Mandat event/divisi, bendahara dan administrator tidak memberi izin agenda.

Agenda `principal` hanya dapat dibuat dan dikelola oleh pimpinan pemilik entri yang masih memiliki mandat aktif. Asisten tidak mendapat judul, detail, atau indikasi benturan dari agenda pribadi. Delegasi khusus atas agenda pribadi mengikuti subcheckpoint berikutnya jika mandat eksplisit tersedia. Evaluasi sesi, rantai mandat dan visibilitas dilakukan di kueri D1 yang membaca atau mengubah row.

Sinkronisasi Google hanya tersedia pada agenda bersama. Pengguna dengan mandat workspace aktif dapat membaca status dan tautan Meet agenda yang dapat diaksesnya. Pemilik koneksi yang memberi persetujuan dapat menjalankan ulang antrean dan mengizinkan kelanjutannya setelah menghubungkan kembali kalender semula. Cron menghentikan penggunaan grant ketika mandat, koneksi, akun Google, kalender atau generasi grant yang dipatok sudah tidak berlaku.

Pratinjau impor Google hanya dapat dibuka oleh subject yang memiliki koneksi Google aktif dan mandat workspace. Pengguna lain di workspace melihat judul dan waktu setelah pemilik koneksi menyetujui salinan ke agenda bersama. Pergantian kalender atau awal pencabutan menghapus pratinjau privat. Agenda yang sudah disalin tetap berada di workspace.

Tinjauan perubahan Google sama privatnya dengan pratinjau impor. Pemilik koneksi dengan mandat workspace aktif dapat membandingkan dan memilih versi. Pengguna lain dapat melihat status peninjauan pada agenda bersama tanpa menerima detail snapshot Google. Persetujuan yang berhasil memberi efek pada agenda bersama dan tercatat pada audit. Agenda AYN yang sudah dibatalkan tidak dibuka kembali oleh tinjauan.


Lampiran tugas memakai ACL tugas melalui mandat aktif pilihan server, tidak melalui nama file atau ID global. Penerima dan pengelola langsung dapat mengunggah hanya jika mandat penerima efektif, generasi saat ini cocok dan tugas belum selesai. Mereka dapat membaca sesuai aturan riwayat tugas, termasuk pengelola yang masih berwenang atas anggota kedaluwarsa. Pengalihan eksplisit mencakup riwayat file; akses dan generasi penerima lama langsung tidak berlaku pada API. Izin diperiksa sebelum storage dan sebelum pengembalian byte; file yang sudah diunduh sebelumnya tidak dapat ditarik kembali. Tidak ada akses publik atau presigned URL.


## PORA Office

Owner dan assistant dengan mandat workspace aktif boleh melihat/membuat/mengubah program dan event di workspace masing-masing. Event_lead, division_lead, member aktif membaca metadata event persis dalam mandat (termasuk nama/status program terkait, tidak deskripsi atau daftar program); divisi tidak menambah hak lintas event. Bendahara dan administrator tidak mendapat akses PORA pada fondasi ini. Pemilihan mandat lain tidak menggabungkan izin. API cek sesi, identitas, rantai mandat, workspace/event saat membaca dan pada mutasi D1. Mandat dicabut/kedaluwarsa kehilangan akses; duplikasi ID antar-workspace tidak mengubah isolasi.

Untuk struktur kepanitiaan, owner/assistant dan ketua pelaksana membaca seluruh divisi dan daftar panitia aktif dalam event yang dapat diakses. Ketua divisi hanya melihat divisinya. Anggota melihat nama divisinya dan penugasan dari mandat pilihannya sendiri. Mandat sementara berakhir pada tanggal IAM atau saat event diselesaikan/dibatalkan, mana yang lebih dulu. Status akhir mencabut mandat dan tautan tertunda pada event tersebut. Riwayat hanya dapat dibaca oleh owner/assistant dengan mandat workspace aktif.

Owner/assistant workspace dan ketua pelaksana dapat membuat atau mengganti nama divisi selama event dan programnya terbuka. Ketua divisi dan anggota memiliki akses baca sesuai cakupannya. API memeriksa sesi, mandat aktif, event, status dan versi dalam statement yang menulis audit. Divisi tetap bisa dibaca sesuai mandat setelah event final.

Panel Kepanitiaan memakai rantai undangan IAM: PA mengundang ketua pelaksana, ketua pelaksana mengundang ketua divisi dalam eventnya, dan ketua divisi mengundang anggota dalam divisinya. Undangan baru untuk event/program final ditolak melalui PORA dan endpoint delegasi umum. Riwayat dan penarikan tautan tersedia di Undangan Tim. Roster dan penanda GIS diturunkan dari akses PORA efektif. Jadwal event adalah data administratif, sedangkan pencabutan saat penutupan dipicu oleh penetapan status final.

## Keuangan

Buku kas dan RAB organisasi/event hanya tersedia untuk pimpinan atau bendahara dengan mandat workspace aktif. Saldo dan realisasi dihitung per buku. Transaksi event final tetap tersedia untuk penyelesaian administrasi keuangan oleh kedua peran tersebut. Keputusan transaksi dan RAB serta pencatatan rekonsiliasi memerlukan subject berbeda dari pengaju, termasuk saat pengaju memiliki lebih dari satu mandat.

## Sekretariat

Pimpinan dan PA dengan mandat workspace aktif dapat membaca dan mencatat surat administratif di workspace. Pimpinan dapat mendisposisikan surat masuk kepada PA aktif dan mengarsipkan surat. PA dapat mengarsipkan surat keluar dan surat masuk yang terdisposisi ke mandat PA pilihannya. Akses lintas workspace ditolak.

## LPJ PORA

Pimpinan dan PA dengan mandat workspace aktif dapat membaca LPJ event selesai. PA membuat draf dan mengedit drafnya. PA lain dapat melanjutkan draf saat mandat penulis sebelumnya sudah tidak efektif. Pimpinan mengesahkan laporan hanya jika identitasnya berbeda dari penulis. Laporan final terkunci, dan anggota dengan mandat event saja tidak memiliki akses.

## Pusat Dokumen

Mandat workspace pimpinan dan PA yang aktif membaca, membuat, dan mengedit dokumen serta template internal. Dokumen dan template rahasia hanya dapat diakses menggunakan mandat pimpinan. Template rahasia hanya boleh disalin menjadi dokumen rahasia. Pimpinan memfinalisasi dokumen. Pembaca yang berwenang dapat mengekspor versi final dan permintaan ekspor tercatat di audit. Kebijakan scope yang sama berlaku pada daftar, riwayat versi, mutasi dan PDF.

Snapshot realisasi LPJ tersedia hanya untuk mandat pimpinan workspace yang masih efektif. Mandat PA dapat membaca narasi LPJ sesuai izin sebelumnya dan tidak mendapat nominal buku kas. Hak ini berlaku juga pada PDF final, dengan audit per unduhan.

## Bukti transaksi privat

Pimpinan dan bendahara aktif dapat membaca bukti pengeluaran di workspace sesuai buku kas. Hanya identitas pengaju yang dapat menyimpan bukti baru pada pengeluaran berstatus tertunda atau disetujui. Bukti yang telah disimpan tidak diganti, dan unduhan diperiksa ulang, termasuk ketika akses dicabut.

## Penggantian biaya

Pimpinan, PA, dan bendahara dengan mandat workspace aktif dapat mengajukan dan membaca klaim pribadi. PA tidak dapat melihat buku kas dan hanya dapat mengakses bukti untuk klaim miliknya. Pimpinan dan bendahara dapat memutuskan serta mencatat pembayaran pada klaim yang diajukan identitas lain. Tidak ada pengiriman uang melalui aplikasi.

## Lampiran dokumen dan LPJ

Hak baca mengikuti dokumen atau LPJ yang menaungi file. Penulis PA aktif dapat melampirkan berkas ke draf LPJ miliknya. Pimpinan dan PA yang berwenang dapat melampirkan file pada draf dokumen terakhir sesuai tingkat kerahasiaan. Finalisasi menutup unggah baru. File tidak disajikan langsung dari R2.

## Pemisahan buku kas

Buku merchandise dan dana bantuan hanya dapat dipakai oleh pimpinan atau bendahara dengan mandat aktif dan keputusan berdasarkan identitas berbeda. Buku pribadi berupa jurnal manual yang hanya dapat dibuat, dibaca, diekspor, dan dilampiri bukti oleh subjek pimpinan pemilik jurnal. Pimpinan lain dalam workspace yang sama dan bendahara tidak memperoleh akses ke catatan pribadi tersebut.

### CMS Website (V0.6, lokal)

Pimpinan dan PA dengan mandat workspace aktif boleh melihat draf hanya di workspace tersebut; UI menyaring mandat lain dan server memeriksa ulang sesi serta mandat yang dipilih. PA membuat draf dan hanya identitas pembuat yang mengubah serta mengajukan. Pimpinan berbeda identitas menyetujui atau meminta revisi. Persetujuan internal tidak memberi hak terbit, tidak memanggil Worker publik dan tidak mengekspos teks draf ke situs. Hanya Pimpinan dengan sesi/mandat yang aktif dapat mengekspor versi disetujui, dengan mode demo aktif. Worker demo tidak mempunyai akses ke sumber privat.

### Perdagangan simulasi

Hanya mode Office development dengan demo eksplisit. Pimpinan menerbitkan gift card sintetis; Pimpinan dan PA membaca serta mencatat pesanan simulasi hanya dalam workspace mandat aktif. Server menentukan harga dan saldo; scope gabungan workspace/kartu serta pemeriksaan saldo atomik mencegah pemakaian lintas workspace atau saldo ganda. Tidak ada akses dari Worker Public Web, pembayaran, efek kas, atau pengiriman.

### Notifikasi perangkat dan pengingat

Pengguna hanya dapat mengaktifkan, menautkan atau mencabut perangkat dalam sesi sendiri. Perangkat lain tidak diwarisi. Cron mempertimbangkan agenda kantor hanya untuk Pimpinan/PA dalam workspace yang sama dan agenda pribadi hanya untuk Pimpinan pemilik. Agenda yang ditautkan/diimpor dari Google dikecualikan dari pengingat AYN sehingga alur Google tidak ditimpa. Resolusi klik memakai tag buram, sesi/perangkat asal, dan izin aktif; tidak membuka isi tanpa pemeriksaan modul.
