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

## Dry-run rekonsiliasi terhadap agenda lokal target

`reconcileSyntheticGoogleArchive(snapshot, tx)` di
`database/postgres/proposals/google-legacy-reconciliation.mjs` memakai hanya
`SELECT` dengan parameter. Berikan transaksi PostgreSQL **lokal, sintetis,
read-only** dan snapshot dari modul sebelumnya. Test menjalankan transaksi
`SET TRANSACTION READ ONLY` terhadap migrasi aplikasi PostgreSQL 0001 dan
0003–0008 (0002 khusus bucket Supabase, tidak diperlukan). Jalankan
`node --test tests/postgres/google-legacy-archive.test.mjs` dari root repo.

- **Bukti bisnis:** keputusan tinjauan dari sumber serta audit koneksi
  ditata sebagai dua ledger privat. Keputusan dikelompokkan berdasarkan
  detik aslinya; urutan antar-keputusan dalam detik yang sama atau urutan
  silang kedua ledger tidak ditebak. Audit mempertahankan urutan ID lokal
  sumber tanpa mengoreksi clock yang mundur. Bukti ini layak dijaga dalam
  arsip setelah otorisasi, bukan dimasukkan ke tabel yang memiliki trigger
  agenda/provider. Jika hasil keputusan `google` belum tampak pada versi
  agenda hasil pemulihan, dry-run berhenti.
- **Rujukan pasif:** tautan sinkronisasi dan riwayat impor diverifikasi
  terhadap agenda lokal di workspace target yang sama. Rujukan lintas
  workspace, aktor tanpa pemetaan, versi melampaui target, jumlah yang
  tidak cocok, dan kolom tak dikenal menolak seluruh dry-run. Rujukan ini
  tidak menjadi penghubung event Google atau bukti deduplikasi provider.
- **Pekerjaan lama tidak direplay:** kandidat dan review belum diputus
  dihitung agar eksklusi terlihat jelas. Cursor, lease, antrean/provider,
  grant, token, identitas Google, dan PK remote tetap tidak dipindahkan.
  Dry-run merencanakan nol baris runtime Google.

Bukti berulang 3/3 lokal, termasuk receipt jumlah/urutan, tolakan versi
dan scope, serta sembilan tabel Google target tetap kosong. Artefak tidak
diunggah atau disimpan di cloud. Sebelum rilis: setujui arsip privat
serta retensi/akses; cocokkan pemetaan agenda dan aktor dari sumber yang
diotorisasi; jika kalender lama dipakai, rekonsiliasi kemungkinan event
ganda sebelum mengaktifkan koneksi dan jadwal. UAT Google tetap mencakup
consent pada identitas/calendar uji yang diotorisasi, callback, sync,
duplikasi, pencabutan, dan bukti tidak ada perubahan kalender sungguhan
yang tidak disetujui.
