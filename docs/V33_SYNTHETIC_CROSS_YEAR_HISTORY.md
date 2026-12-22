# A01 · Histori lokasi sintetis lintas tahun melalui operator dan Worker baca-saja

Latihan lokal memakai dua jendela terpisah: 2026 dan 2027 WIB.
Satu fakta sintetis pada 31 Desember 23.59.59,999 WIB masuk hanya
tahun awal; satu fakta persis 1 Januari 00.00 WIB masuk hanya tahun berikutnya.
Ledger memilih ID+revisi internal yang tepat; koreksi versi 2 disimpan
append-only, dan ulangan identik tidak menambah baris.
Operator lokal menyegel hasil tiap periode dan koreksi pada cutoff terpisah,
menahan hasil lama bila sumber mundur waktu menyimpang, dan tidak mengubah
fakta ketika dua versi geometri diproyeksikan. Worker loopback baca-saja
membaca indeks dan kedua tahun serta hasil koreksi, tanpa ID fakta, revisi
baris, koordinat, sumber individu, atau digest internal.

Ini bukti penerimaan **cakupan sintetis** melalui kedua entrypoint yang sudah
ada, bukan impor batas resmi, verifikasi kunjungan atau kelengkapan histori
operasional semua modul. Tidak mengekspos operator tulis pada Worker atau
mengaktifkan staging, jadwal, produksi, ataupun resource cloud.
