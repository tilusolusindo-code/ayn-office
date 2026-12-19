# Inventaris & latihan histori V1 (sintetis saja)

`node database/postgres/rehearse-v09.mjs` menerapkan migrasi repo ke dua
database lokal kosong (SQLite in-memory serta PGlite lokal) dan menciptakan
semua baris serta byte fixture sendiri. Perintah tidak menerima snapshot,
URL, atau konfigurasi akun. Jangan arahkan ke D1, R2, Supabase atau data pengguna.

Gerbang menginventaris tabel dari metadata skema aktual, bukan pola nama
migrasi, dan berhenti bila terdapat tabel tak dikenal atau penempatan tabel
berubah. Hasil menyebut tabel teruji, penundaan, state yang tidak disalin, dan
dua tabel simulator D1, per domain. Baris kosong tidak dihitung sebagai bukti.
Tabel state restart-only harus tetap kosong pada target; keputusan, impor,
dan audit Google tidak dianggap tercakup oleh kebijakan mulai ulang koneksi.

Untuk dua LPJ, latihan menjadwalkan transisi keuangan, waktu unggah bukti,
dan finalisasi laporan berdasarkan urutan audit. Bukti yang diunggah setelah
persetujuan tetapi sebelum rekonsiliasi tetap masuk. Transaksi event yang
direkonsiliasi sesudah finalisasi tidak menulis ulang snapshot LPJ sebelumnya.
Jika detik sama pada ruang/event atau transaksi yang sama dapat memengaruhi
hasil, replay berhenti dan memerlukan urutan sumber yang otoritatif. Tidak
menonaktifkan trigger, tidak menyentuh kebijakan runtime, dan memeriksa bahwa
upload ulang setelah rekonsiliasi ditolak. Audit pengunduhan dan ekspor
terpilih dibandingkan sebagai baris historis; file diperiksa ukuran/digest.
Latihan juga memaksa rollback lalu memverifikasi tidak ada baris/file tertinggal.

Ini bukan migrator umum atau pembuktian paritas cutover. Tabel bisnis yang
masih tertunda dicantumkan dalam hasil; lintasan yang belum dibuktikan termasuk
interleaving anggaran dan LPJ, semua kombinasi status/transfer audit, serta
replay dari data lama dengan timestamp hilang/bertentangan. Jangan menebak
snapshot historis atau menganggap tabel live kosong. Pengambilan snapshot
dan pemulihan data sungguhan memerlukan otorisasi khusus, inventaris staging
tertutup, rekonsiliasi semua tabel/objek privat, dan runbook cutover/rollback.

## Hasil checkpoint lanjutan

Inventaris lokal menemukan 68 tabel D1 dan 66 tabel PostgreSQL. Latihan
membuktikan 39 tabel berisi fixture dan 5 objek privat yang sama byte serta
digest. Sebanyak 19 tabel histori PostgreSQL masih pending, delapan tabel
sesi/opt-in/integrasi dimulai ulang tanpa impor, dan dua tabel hanya milik
simulator D1. Trigger Team Office harus membuat notifikasi dengan penerima,
cakupan, generasi dan waktu yang cocok sebelum ID/status baca lama
dipertahankan. Dua transfer tugas berstatus assigned (tiga generasi, termasuk kembali ke
PA semula) menguji kesetaraan audit, komentar, ID/status baca notifikasi dan
pembatasan kotak masuk ke generasi aktif. Perubahan status dan checklist tugas
serta variasi transfer lain masih pending. Tidak ada snapshot atau cutover data sungguhan.

Latihan juga mempertahankan tiga tabel persetujuan administratif. Transisi
disetujui, ditolak dan ditarik membandingkan audit (aktor, status asal/akhir,
waktu dan versi), serta enam notifikasi yang dibuat ulang oleh trigger,
termasuk dua penanda baca. Skenario ini tidak mengimpor keputusan nyata.

Tiga tabel anggaran ikut direkonsiliasi, termasuk audit keputusan dan ekspor.
Anggaran event Rp10.000 disetujui sebelum LPJ final dan Rp7.000 setelahnya:
jumlah live Rp17.000, sedangkan snapshot LPJ tetap Rp10.000. Anggaran program
dan anggaran event ditolak tidak mengubah snapshot. Latihan gabungan juga
lulus dengan skema Agenda 0037/0045; tidak ada perubahan database live.
