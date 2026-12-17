# Permissions

Worker memverifikasi tanda tangan, issuer, audience dan kedaluwarsa JWT Access. Sesi aplikasi dibuat untuk subject dan email yang memiliki mandat aktif. Sesi tersimpan sebagai hash dengan cookie `__Host-ayn_session` beratribut Secure, HttpOnly dan SameSite Strict. Mutasi auth hanya menerima origin aplikasi.

| Pemberi mandat | Peran turunan | Cakupan |
| --- | --- | --- |
| Pimpinan | Asisten/tim inti, administrator atau bendahara | Workspace yang sama |
| Asisten/tim inti | Ketua pelaksana | Event di workspace pemberi mandat |
| Ketua pelaksana | Ketua divisi | Divisi di event pemberi mandat |
| Ketua divisi | Anggota | Divisi pemberi mandat |

Pimpinan dibootstrap oleh operator. Undangan terikat ke email Access dan mempunyai waktu berlaku sendiri. Saat ditukar, schema menguji bahwa parent tetap aktif, cakupan sama atau lebih sempit dan akhir masa mandat tidak melampaui parent. Mandat yang dicabut atau kedaluwarsa menghilangkan akses efektif seluruh cabangnya. Mandat lain yang sah tetap dapat dipakai. Baris historis tetap tersimpan.

Endpoint cakupan saat ini hanya menguji izin membaca metadata lingkup. Modul bisnis wajib menambahkan izin tindakan dan pembatasan informasi, termasuk mandat eksplisit untuk informasi pribadi pimpinan. Penerbitan undangan berjenjang melalui UI, perpanjangan, pengalihan mandat dan serah terima mengikuti V0.3.
