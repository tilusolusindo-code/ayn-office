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
