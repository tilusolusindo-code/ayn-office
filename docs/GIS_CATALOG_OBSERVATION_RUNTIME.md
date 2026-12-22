# Bukti observasi katalog GIS (kandidat native lokal)

`0046_gis_catalog_observations.sql` menyimpan **hasil pembacaan baris saat ini pada waktu database menangkapnya**, bukan keadaan sumber pada tanggal lama. Rentang WIB adalah kohort tanggal mulai PORA dan Agenda kantor yang memiliki ID katalog sintetis dari `0040`. Angka tidak mencakup lokasi bebas, Agenda privat, koordinat, batas resmi, data elektoral, konten agenda, atau kunjungan terverifikasi. Label respons `provenance: captured_current_rows` dan `historicalReplay: false` wajib dipertahankan.

## Kontrak operator opsional

- POST `/api/v1/workspaces/:workspaceId/gis/:mandateId/catalog-observations`: JSON `{observationId,from,toExclusive}`, UUID, 1–32 hari WIB. 201 menangkap satu observasi; ulang ID, mandat dan periode sama mengembalikan 200 dengan data/tanggal tangkap asli. ID sama dengan input atau mandat berbeda mengembalikan 409; jangan membuat ID baru untuk percobaan ulang yang ambigu.
- GET path di atas dengan `/:observationId`: hanya membaca observasi tersimpan. Nama atau ID dari workspace lain, sesi dicabut, mandat yang salah, dan profil non-development tidak membuka observasi. Pemilik/PA aktif pada workspace yang sama dapat membaca dengan mandat aktif masing-masing.
- Sumber dihitung dan tanggal tangkap dicatat oleh trigger SECURITY INVOKER dengan peran/policy RLS yang berlaku. Role aplikasi tidak dapat memberi nilai agregat/tanggal tangkap, update, atau delete. Tidak ada penulisan pada sumber PORA/Agenda.

## Bukti, cutover, dan batas penerimaan

Dua tes HTTP/PGlite lokal menguji release default-off, same-origin, validasi/ukuran input, otorisasi, larangan perubahan receipt, dan bukti dua hasil yang tetap terpisah setelah perubahan sumber. Tidak ada perubahan lingkungan cloud.

Jika nanti diaktifkan, gunakan gating capture terpisah dari read GIS katalog, terapkan 0046 **setelah** 0040 dan scope PostgreSQL 0022/RLS PORA, dan verifikasi ulang session/mandat serta konfigurasi privat pada staging sintetis. Mematikan gate atau rollback aplikasi tidak perlu menghapus tabel/receipt; pertahankan histori dan prosedur backup sesuai runbook. Jangan backfill receipt, memasang jadwal, atau menyebut pengamatan sekarang sebagai rekonstruksi histori. Penerimaan replay resmi masih memerlukan lineage versi sumber, perubahan koordinat terotorisasi, cutover dan paket batas resmi yang disetujui.
