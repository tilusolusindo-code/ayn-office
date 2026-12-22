# C03: perbandingan area rencana dari register sintetis

Respons `GET …/campaigns/:campaignId/area-coverage` menyertakan `plannedAreaComparison` bila klien meminta `includePlanComparison=yes`.
Ini aditif: request tanpa opt-in mempertahankan bentuk lama untuk parser ketat; arti `cells` lama tidak berubah.
Perhitungan baru hanya pada profil development dengan gate lama aktif, sesi dan mandat kantor berizin,
dalam transaksi repeatable read baca-saja yang sama. Mandat terbatas dan bukti register yang tidak konsisten
menerima `null` untuk perbandingan. Tidak ada migrasi atau perubahan flag.

- Cohort: entri rencana terbuka dan selesai berdasarkan tanggal mulai WIB `[from,toExclusive)`, 1–32 hari, dan filter jenis yang sama. Entri batal tidak masuk.
- Satu tautan Agenda kantor aktif ke lokasi katalog sintetis yang unik dalam cohort adalah bukti **area rencana saat ini**, bukan lokasi realisasi. Tautan yang dipakai beberapa entri dikeluarkan seluruhnya. Tidak memakai binding PORA 0047, koordinat atau data pemilih.
- `known`: seluruh entri sebanding. `plannedAreas` adalah jumlah area berbeda dalam rencana eligible; tampilkan `areasWithCompletion`, `areasWithoutCompletion` dan hitungan per area, termasuk nol.
- `incomplete`: sebagian entri belum punya tautan yang sah atau berbagi tautan. Penyebut dan jumlah area tidak diketahui; tampilkan hitungan entri tanpa lokasi dan dengan tautan bersama, terpisah.
- `no_eligible_plans`: cohort kosong; tidak menghitung rasio 0/0.
- Tidak ada heatmap atau inferensi kunjungan, dukungan politik, hasil pemilu, wilayah historis, atau batas wilayah resmi. C03 tetap parsial untuk bukti/geometri operasional dan UAT.

Tidak ada claim kelulusan UAT dari pengujian berikut.

Pengujian kandidat: API PGlite scoped, klasifikasi rencana, nol kegiatan, batas tanggal WIB, tautan ganda/tidak ada tautan, dan masking mandat event.

## Rencana, realisasi, dan kunjungan terverifikasi

Opt-in `includeRegisterEvidence=yes` memberi ringkasan register tanpa menambah data pribadi, ID sumber, atau perubahan migrasi. Tanpa opt-in respons lama tetap utuh. Scope rincian tetap Pimpinan/PA yang lolos pemeriksaan kampanye/mandat aktif; pembaca mandat event menerima `registerEvidence: null`. Semua hitungan dibuat di transaksi baca-saja yang sama.

- **Rencana:** tanggal mulai WIB `[from,toExclusive)`; keadaan terbuka, selesai, batal, dan tidak konsisten saling eksklusif. Jumlah rencana tercatat juga mencakup histori yang batal; entri batal tetap dikecualikan dari penyebut perbandingan area rencana.
- **Realisasi tercatat:** tanggal aktual WIB pada audit `complete` yang konsisten, sekali per ID entri, tanpa melihat tautan lokasi. Entri yang rencananya mulai di luar periode dilaporkan sebagai bagian dari realisasi, bukan hitungan tambahan. Audit yang tanggal aktualnya masuk periode tetapi tidak konsisten dilaporkan dan tidak dihitung sebagai realisasi. Dua cohort bisa tumpang tindih dan tidak boleh dijumlahkan.
- **Kunjungan terverifikasi:** `entries: null`. Jenis `visit`, tautan Agenda/PORA, lokasi rencana, status selesai, dan label bukti yang dilaporkan sendiri bukan pengesahan independen. Tidak ada atribusi realisasi per wilayah atau score coverage kunjungan nyata. C03 tetap parsial; tidak ada persetujuan batas resmi, UAT, atau aktivasi cloud.
