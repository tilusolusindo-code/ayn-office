# Konfirmasi katalog lokasi satu entri Campaign (0047)

Ini catatan atas **katalog yang dipilih saat konfirmasi rencana**, bukan bukti kunjungan, lokasi realisasi, proyeksi batas resmi, atau ukuran dukungan politik. C03 tetap membaca cakupan tautan Agenda kantor kini dan tidak memasukkan catatan ini.

## Cakupan dan kontrak

- Rute: `GET|POST /api/v1/workspaces/:workspaceId/mandates/:mandateId/campaigns/:campaignId/register/:entryId/location-binding`. Tidak menerima query atau pemilihan event bebas. Sumber satu-satunya adalah event PORA yang sudah tertaut melalui Campaign yang sama, berlokasi katalog sintetis dan masih boleh diakses.
- Pimpinan dengan sesi dan mandat aktif membaca `current` serta `recorded` secara terpisah. PA, event lead, workspace asing, sesi dicabut, dan sumber yang tidak lagi memenuhi izin/pemetaan menerima penolakan. Catatan tidak dihapus bila sumber berubah, dibatalkan atau tidak lagi bisa diperlihatkan.
- POST same-origin memerlukan konfirmasi eksplisit `{requestId,sourceEventId,sourceVersion,catalogId,confirmed:true}`, berdasarkan hasil pratinjau. `sourceVersion` adalah string desimal dari PostgreSQL BIGINT; jangan dikonversi menjadi JavaScript Number.
- PostgreSQL mengunci Campaign, event dan program sumber sebelum memeriksa ulang versi katalog serta status rencana. Satu rencana terbuka hanya dapat memiliki satu pengaitan. Waktu dan identitas audit ditetapkan server; tidak bisa disuplai klien. Simpan request ID saat respons hilang; pengulangan yang sama membaca keputusan awal. Konflik/versi berubah berarti muat ulang serta tinjau kembali, bukan konfirmasi otomatis.
- Hanya field katalog yang diperlukan, tanpa koordinat, alamat, catatan, isi Agenda, atau teks privat. Tidak mengubah sumber, tidak merekonstruksi sejarah sumber, tidak melakukan backfill. Audit internal tidak dikirim ke browser.

## Promosi dan rollback

0047 bersifat aditif, menambah `ayn_office.campaign_entry_catalog_bindings`. Role HTTP hanya dapat membaca kolom tertentu; tidak boleh menulis langsung. Simpan histori ketika matikan flag atau rollback Worker, jangan menghapus catatan agar cutover bisa lolos.

Untuk rehearsal lokal terisolasi, gunakan dua opt-in `AYN_STAGING_V33=true` dan `AYN_STAGING_CAMPAIGN_LOCATION_BINDING=true`; aplikasi hanya mengiklankan capability bagi Pimpinan dan bila objek DB yang dibutuhkan tersedia. Kandidat promosi staging saat ini mewajibkan opt-in pengaitan **mati** dan receipt v5 setelah verifikasi schema/grant baca-saja. Jangan promosikan artefak QA placeholder, memindahkan data nyata atau mengaktifkan Cron/provider.
