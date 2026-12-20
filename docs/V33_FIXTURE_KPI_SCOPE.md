# A04 · Otorisasi indikator organisasi/divisi pada fixture

Harness Hono ini hanya ditautkan oleh pengujian. Tidak ada pendaftaran rute
pada Worker, migrasi, grant baru, endpoint staging, atau konfigurasi produksi.

Pengujian memakai PostgreSQL sintetis dengan role runtime asli dan
`staging_actor()` dari 0022. Cookie, identitas Access tiruan terverifikasi,
email, workspace dan mandat terpilih harus cocok. Definisi diuji hanya dengan
mandat reviewer sintetis yang ditentukan sebelumnya, bukan dengan role yang
disimpulkan dari input. Divisi dibatasi ke ID event dan ID divisi sekaligus
karena nama/ID divisi dapat berulang pada event yang berbeda. Indikator
proyeksi dibaca dari daftar fixture setelah otorisasi; parameter tidak dapat
mengganti sumber/target/nilai, dan tidak ada akses detail event atau divisi.
Angka nol berasal dari fixture lengkap, bukan sesi/mandat yang gagal.

A04 tetap parsial: kebijakan indikator organisasi/divisi yang disetujui,
sumber operasional, grant/drilldown nyata, dan UAT staging belum tersedia.
Hasil ini bukan evaluasi dampak kausal atau pemberian akses operasional.
