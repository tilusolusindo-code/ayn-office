# Histori Google lama: arsip sintetis saja

`node --test tests/postgres/google-legacy-archive.test.mjs` menjalankan migrasi
SQLite D1 0001–0008 di memori dan mengambil snapshot hanya untuk workspace
fixture. Modul `google-legacy-archive.mjs` tidak memiliki rute, pemanggilan
provider, atau penulisan PostgreSQL; hasilnya adalah objek JSON di memori.
Jangan gunakan sebagai eksportir akun atau perintah cutover.

| Relasi sumber | Metadata yang direkonsiliasi di arsip |
| --- | --- |
| `agenda_google_sync` | Agenda dan aktor lokal, versi aplikasi, status Meet/hold tanpa URL. |
| `google_calendar_imports` | Rujukan agenda lokal, aktor dan waktu impor. |
| `google_calendar_candidates` | Aktor dan jangka waktu dari workspace grant lokal; jumlah baris dipertahankan walaupun hasil proyeksi identik. |
| `google_agenda_reviews` | Agenda/aktor lokal, jenis perubahan dan waktunya yang sudah tersimpan. Review dari scope grant lain ditolak. |
| `google_agenda_decisions` | Agenda dan aktor lokal, keputusan, versi, dan waktu keputusan tanpa menjalankan trigger. |
| `google_calendar_audit` | ID audit lokal, aktor, aksi, dan waktu. |

Tidak ada judul eksternal, ID akun/calendar/event, URI Meet, fingerprint,
ETag, revisi provider, token OAuth, verifier, cursor, lease, atau generasi
sync. Artefak tidak boleh dipakai untuk membuka sesi, melanjutkan antrean,
menjalankan kembali keputusan, atau deduplikasi operasional dengan kalender
lama. Agenda lokal tetap harus direkonsiliasi secara terpisah. Semua
tabel runtime Google tetap kosong dari impor; koneksi Google baru hanya
mulai setelah OAuth dan UAT yang disetujui. Sebelum menghubungkan ulang
kalender lama, rekonsiliasi secara eksplisit acara yang sudah ada dengan
otorisasi yang sesuai; jangan langsung melakukan sinkronisasi ulang massal.

Yang terbukti 2/2: kesetaraan proyeksi enam tabel, pemisahan scope pada dua
workspace, ketahanan terhadap proyeksi yang kehilangan pembeda provider,
dan sumber tetap tidak berubah. Ini **bukan** paritas PostgreSQL operasional
atau izin menyalin data nyata. Pengarsipan produksi, jika nantinya disetujui,
memerlukan tujuan privat, kebijakan akses dan retensi sendiri. Identitas
aktor dan waktu yang sudah disaring tetap harus diperlakukan sebagai data
privat.
