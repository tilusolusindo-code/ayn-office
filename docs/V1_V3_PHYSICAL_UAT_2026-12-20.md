# UAT fisik Android dan iPhone 11 · 20 Desember 2026, 09.40 WIB

**Identifikasi build.** Metadata Cloudflare menunjukkan `46203105a035952b80b93731380a94c543f95ce3` aktif 100% sejak 09.26.50 WIB (versi Worker `068345d6-4d86-4915-bc30-b55a23503051`), didahului `7019cfb` sejak 09.18.48 WIB. Perbandingan PORA–Agenda, draf tindak lanjut dan pembukaan detail dari Laporan Eksekutif cocok dengan fitur `4620310` yang dilaporkan pada iPhone. Ini identifikasi kuat berdasarkan fitur dan waktu, bukan pembacaan versi dari perangkat. Android tidak melaporkan indikator unik versi; build di layar Android belum dapat disahkan hanya dari versi live atau parameter URL. Data pribadi tidak disalin.

| Perangkat | Lulus sesuai laporan pemilik | Tetap terbuka |
| --- | --- | --- |
| Android | Scroll formulir hingga Simpan tanpa menutup keyboard; Tugas saya menunjukkan 0 aktif; tanggal/waktu Notifikasi rapi. | Bar navigasi OS merah; indikator kalender perlu dicocokkan dengan daftar agenda aktif dan batas hari WIB. |
| iPhone 11 | Safe area atas, navigasi bawah, dark mode; komparasi PORA–Agenda; Laporan Eksekutif; draf tindak lanjut dibuka dengan judul otomatis; detail Persetujuan bisa dibuka dari laporan. | Overrun tanggal laporan/tenggat; ketebalan teks; outline merah; posisi ikon tambah; kepadatan baris persetujuan; teks cakupan, WIB dan refresh. |
| Aksi | Instalasi PWA dan Storage sebelumnya sudah lulus. | Penyimpanan tugas dan pemberian keputusan tidak diuji ulang dalam sesi ini; tidak dihitung sebagai bukti fisik baru. |

**Retest terfokus berikutnya:** catat kode dari Profil dan pengaturan → Keamanan dan bantuan pada build yang sudah menampilkan label. Android: bandingkan bar di Chrome biasa dan ikon PWA tanpa instal ulang; kalender: satu hari dengan agenda aktif, satu hari kosong, dan satu agenda yang berakhir tepat 00.00 WIB bila ada fixture. iPhone: cek kedua field tanggal, fokus saat navigasi/keyboard, ikon, baris panjang dan tipografi dengan pengaturan aksesibilitas pribadi tetap dihormati. Bar OS, efek Bold Text, dan keputusan Kalender pada data staging tidak disimpulkan dari pengujian browser desktop.

[Daftar tindakan manual V1–V3](V1_V3_MANUAL_GATES.md). Production NO-GO.

## Pemeriksaan lanjutan

- Bulan Desember 2026, filter **Ruang kerja**: query terbatas baca-saja pada satu workspace sintetis di PostgreSQL staging menemukan 19 Desember (1 agenda aktif) dan 20 Desember (2 agenda aktif); 29 tanggal lain tidak punya agenda kantor aktif. Tidak ada judul, catatan, atau agenda pribadi yang diambil. Angka bisa berubah bila fixture diubah.
- Browser mereproduksi akar masalah: indikator dengan `data-agenda=false` memiliki warna merah hasil aturan CSS umum (`rgb(185, 28, 28)`). Koreksi membatasi indikator berwarna hanya pada hari aktif dan menguji warna CSS, bukan hanya atribut. Tanggal luar bulan menyatakan perlu dibuka untuk memuat jadwal.
- Aplikasi memakai metadata grafit/putih, tetapi warna bar Android yang terpasang masih perlu verifikasi fisik. [Chromium](https://chromium.googlesource.com/chromium/src/%2B/refs/heads/main/chrome/android/java/src/org/chromium/chrome/browser/customtabs/BaseCustomTabActivity.java) membedakan pengaturan bar oleh Chrome/WebAPK; [panduan pembaruan manifest](https://web.dev/articles/manifest-updates) menjelaskan kapan perubahan sampai ke aplikasi terpasang. Tidak ada perubahan keamanan atau instruksi instal ulang.
- Ketebalan judul/row hanya disesuaikan di modul internal pada layar kecil. Tidak mematikan zoom, pengaturan [Bold Text iOS](https://support.apple.com/guide/iphone/make-text-easier-to-read-iph3c076905a/ios), atau indikator fokus kontrol. WebKit lokal bukan pengganti setting iOS fisik.

## UAT Android PWA · Analytics Agenda 11.05 WIB

20 Desember 2026, 11.05 WIB: pemilik menguji PWA Android sambil login dengan mandat Pimpinan pada UAT kandidat staging `3e206fe` (label build di HP tidak dilaporkan terpisah). Laporan Eksekutif tampil; harian 20 Desember = 2, bulanan Desember = 2, kuartal IV = 2, tahunan 2026 = 2. Dark mode dan filter periode berfungsi. Ini bukti positif fisik atas skenario/pengguna tersebut; bukan uji iPhone, mandat PA/lintas workspace, pesan gagal, jumlah bucket, fokus keyboard, atau hasil snapshot terjadwal.

Jangan ulangi pemeriksaan ini, instalasi PWA, atau Storage tanpa dampak regresi. Analytics yang dilihat merupakan ringkasan Agenda kantor pada staging, bukan Annual Executive Report atau publikasi snapshot otomatis.

## Bukti foto pemilik · 22 Desember 2026, 16.15–16.25 WIB

Tujuh tangkapan layar dari pemilik (Android Chrome/PWA, tema terang dan gelap; iPhone). Label build hanya terbaca di iPhone: **staging `3e206fe`**. Layar Android tidak menampilkan label build, jadi build di Android tidak dapat disahkan dari foto. Metadata Cloudflare (hanya baca): Worker staging aktif 100% pada versi `37eb32ba` sejak 20 Desember 2026 03.58 UTC; versi itu belum memuat kode sesudah `3e206fe`, sehingga foto ini **bukan** uji ulang koreksi terbaru.

| Item | Hasil dari foto | Status |
| --- | --- | --- |
| Android: bar navigasi OS | Strip merah di bawah layar pada tema terang dan gelap, di setiap layar | **GAGAL / tetap terbuka**. Kode menetapkan `#191b1f` (gelap) dan `#ffffff` (terang) dan bar status atas mengikuti; penyebab strip bawah belum terbukti. Dugaan: warna WebAPK terpasang tersimpan dari manifest lama. Perlu dibandingkan di tab Chrome biasa dan setelah pasang ulang PWA. |
| Android: indikator kalender | Titik pada 19 dan 20 Desember (20 Des: 3 agenda), tidak ada titik pada 21 dan 22 yang kosong; tanggal hari ini berbingkai | LULUS pada skenario ini |
| Android: tema terang dan gelap | Beranda dan Agenda terbaca pada keduanya | LULUS |
| iPhone: Agenda mingguan, Persetujuan (Riwayat kosong), Keamanan dan bantuan | Tampil rapi tanpa overflow; label build terbaca | LULUS pada layar yang difoto |
| iPhone: field tanggal laporan/tenggat, fokus keyboard, ikon tambah pada baris panjang, simpan tugas, keputusan persetujuan | Tidak ada di foto | **NOT TESTED** |

Catatan privasi: layar Profil pada foto memuat alamat email lengkap; jangan disalin ke dokumen atau chat lain. **Skor tidak berubah** (61/85); production **NO-GO**.

### Tindak lanjut Android · 22 Desember 2026, 16.32 WIB

Foto Beranda tema terang menunjukkan bar navigasi OS **tidak lagi merah** (gelap dengan indikator putih). Pemilik tidak menyebut tindakan yang dilakukan (tab Chrome biasa atau pasang ulang PWA), sehingga penyebab pasti tidak tercatat; hasil ini sejalan dengan dugaan warna PWA terpasang yang tersimpan. Item bar OS merah: **LULUS pada perangkat ini**, tanpa perubahan kode. Warna bar mengikuti keputusan OS/Chrome, bukan dipaksa aplikasi. Label build Android tetap tidak terbaca di foto. **Skor tidak berubah** (61/85); production **NO-GO**.

## Bukti foto pemilik · 23 Desember 2026, 08.37–08.48 WIB: identitas kedua dan Access

Pemilik menguji masuk ke staging (build staging yang sama, Worker `37eb32ba`, tanpa kode baru) memakai **identitas kedua** di profil Chrome terpisah. Alamat email tidak disalin ke dokumen ini.

| Item | Hasil dari foto atau konfigurasi | Status |
| --- | --- | --- |
| Access: identitas kedua lewat One-time PIN lalu pendaftaran MFA | Beranda AYN Office terbuka; notifikasi "Akses baru aktif" 08.45 | **LULUS** untuk satu identitas kedua |
| Access: halaman App Launcher | Semula hanya metode Cloudflare dan kebijakan satu email, sehingga pendaftaran MFA identitas kedua gagal ("restricted to members of the account"). Pemilik menambah One-time PIN dan email kedua sendiri di dashboard Cloudflare; saya tidak mengubah apa pun di Cloudflare | Konfigurasi diubah pemilik; hasil akhirnya belum saya baca ulang lewat API |
| Tugas: tombol "Tugas baru" | Foto Tugas (tombol, tab Tim, satu tugas UAT sintetis terlambat) **bukan dari identitas kedua**. Pemilik melaporkan identitas kedua tidak punya menu membuat tugas. Sesuai kode: `apps/office/src/team-panel.tsx` hanya menampilkan tombol, tab Tim, dan Anggota untuk peran owner, assistant, event_lead, division_lead; peran `administrator` tidak termasuk | Foto = akun pemilik. Identitas kedua (Administrator): tidak ada pembuatan tugas **sesuai desain kode**. Membuat dan menyimpan tugas: **NOT TESTED** pada identitas kedua |
| Undangan tim: tab Undangan | Satu undangan **Diterima** (Administrator, akhir akses 26 Des 2026 08.45) dan satu entri lain dengan ejaan email yang berbeda (kemungkinan salah ketik; statusnya tidak terbaca di foto) | LULUS pada tampilan; entri kedua perlu diperiksa pemilik |
| Undangan tim: tab Mandat aktif | 1 mandat langsung, 1 Administrator, tombol Perpanjang, Serah terima jabatan, Cabut mandat | LULUS pada tampilan |

Catatan: identitas kedua berperan **Administrator** dengan mandat sampai 26 Desember 2026 08.45; perpanjang bila UAT berlanjut. Kebijakan Access aplikasi staging memuat satu entri email tanpa tanda "@" yang tidak akan pernah cocok; pemilik perlu merapikannya. Foto Tugas dan Undangan tidak membuktikan keputusan persetujuan, tanggal pada iPhone, atau fokus keyboard. **Skor tidak berubah** (61/85); production **NO-GO**.

## Bukti foto pemilik · 23 Desember 2026, 20.04–20.07 WIB: Worker `e12a3f70` (V33)

Staging kini menjalankan versi `e12a3f70` (lihat HANDOFF). Foto iPhone, akun pemilik. Email tidak disalin.

| Item | Hasil dari foto | Status |
| --- | --- | --- |
| Access: sesi baru | Halaman login Cloudflare Access terbuka sebelum aplikasi | LULUS (tampilan) |
| Beranda, Agenda (hari dan bulan) | Terbuka; ringkasan, tugas terlambat, satu agenda 24 Des | LULUS pada tampilan |
| Sekretariat: Pusat dokumen, Arsip kantor | Satu dokumen UAT sintetis berstatus Draf | LULUS pada tampilan |
| Mandat aktif: aksi "Ubah peran" | Tombol tampil; perubahan peran Administrator menjadi Asisten tercatat di database (`mandate.role_changed`, mandat lama ditutup, tanpa `mandate.revoked`) | **LULUS** untuk satu perubahan pada akun sintetis |
| Operasi kampanye (V33) | Form "Register kegiatan dan kunjungan" tampil | LULUS pada tampilan; tidak ada data diisi |
| Peta wilayah (katalog GIS sintetis) | 2 wilayah, 3 lokasi, "2 dari 2 kegiatan PORA memiliki lokasi katalog" | LULUS pada tampilan |
| Anonim 401, login password, notifikasi akun kedua, toggle semua bawahan, unggah arsip, iPhone tanggal dan fokus keyboard | Tidak ada di foto | **NOT TESTED** |

**Skor tidak berubah** (61/85); production **NO-GO**.
