# Manifest arsip final Agenda kantor (A03/A06/A09)

Kandidat development PostgreSQL dengan flag V3.3 yang sama; tidak ada migrasi,
hak baru, Cron, aktivasi provider atau deployment. Arsip belum mempunyai
kelengkapan lintas modul atau bukti bahwa seluruh histori sumber sudah diimpor.

`GET /api/v1/workspaces/:workspaceId/analytics/annual-agenda/:artifactId/manifest?mandateId=…`
memerlukan Access dan sesi aplikasi aktif serta mandat Pimpinan/PA kantor yang
sesuai. Respons `private, no-store` hanya tersedia untuk arsip final yang telah
disahkan oleh Pimpinan selain pembuatnya pada workspace yang sama. Tidak
mengembalikan identitas personal, judul agenda, lokasi, atau dokumen. ID objek
tidak ditemukan lintas workspace, untuk draf atau bila mandat tidak sah.
Membaca manifest tidak membuat catatan unduhan.

Manifest memuat tahun, batas waktu WIB awal inklusif dan akhir eksklusif,
versi definisi tetap `agenda-scheduled-wib-start-v1` (Agenda kantor berstatus
`scheduled` yang mulai dalam periode pada saat pengambilan), angka bulan,
kuartal, dan tahunan, serta waktu capture, permintaan tinjauan, pengesahan
dan final. Provenance memakai timestamp dan hitungan yang sudah dibekukan
oleh 0041. Versi entri sumber tidak pernah direkam pada arsip 0041; batas
wilayah/KPI tidak berlaku, lampiran tidak disertakan. Informasi yang belum
tersedia bukan nol atau bukti kelengkapan. Jangan menyunting definisi ini
untuk memasukkan sumber lain; versi mendatang memerlukan kontrak/arsip baru.

PDF/XLSX native menggunakan manifest tervalidasi yang sama; audit persiapan
file masih wajib sebelum byte dikirim (bukan bukti penerimaan file).
Agenda yang masuk setelah final tidak mengubah arsip atau ekspornya.
A03, A06 dan A09 masih parsial: konsolidasi sumber, provenance per versi
sumber, perubahan batas dan KPI, serta lampiran berizin belum dibuktikan.

Perbandingan dua arsip final juga memverifikasi rantai yang sama untuk **kedua**
arsip: tahun WIB ditutup saat tangkapan, permintaan dan pengesahan eksplisit oleh
Pimpinan selain pembuat, serta urutan tangkapan → permintaan → pengesahan → final.
Arsip dengan jejak rusak pada pemulihan tidak menghasilkan selisih. Perubahan
waktu mulai pada sumber tidak mengubah angka kedua arsip. Tidak ada perubahan
format API, aturan geografis, migrasi, atau klaim kinerja/keterkaitan kausal.
