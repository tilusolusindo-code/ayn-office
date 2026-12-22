# UAT provider pada staging privat

Checkpoint ini menyiapkan wiring provider untuk PostgreSQL tanpa mengaktifkan
provider atau Cron. Build staging normal tetap tanpa kredensial, trigger, dan
pengiriman jaringan provider. Simulasi lokal hanya membuktikan alur aplikasi.

| Opsi build staging | Prasyarat dan binding |
| --- | --- |
| AYN_STAGING_GOOGLE_CALENDAR=true | GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET dan GOOGLE_TOKEN_KEY di Worker Secrets. Redirect terikat tepat ke origin staging yang ada dengan path /. |
| AYN_STAGING_WEB_PUSH=true | AYN_STAGING_PUSH_SIMULATION=true, Hyperdrive Push terpisah dari HTTP, WEB_PUSH_VAPID_SUBJECT, WEB_PUSH_VAPID_PUBLIC_KEY dan WEB_PUSH_VAPID_PRIVATE_KEY di Worker Secrets. |
| Cron | Tidak dideklarasikan oleh build. Verifikasi Access/MFA, versi rollback, resource Free, dan fixture sebelum menyiapkan jendela Cron yang terbatas pada staging. Tidak mengubah Cron production. |

Jangan memasukkan nilai secret ke file repo, laporan, atau percakapan. Jangan
putar kunci token Google yang masih dipakai karena akan membuat koneksi lama
tidak dapat dibuka. Jangan gunakan credential provider production.

## Google Calendar

- Google OAuth hanya dapat memakai akun dengan email sama dengan identitas
  Access yang tervalidasi. Pada staging owner-only, jangan menambah identitas
  Access atau menghubungkan kalender pribadi. Untuk uji provider, sediakan
  identitas Google dan Kalender khusus data sintetis, kemudian sepakati metode
  ujinya dengan pemilik tanpa mengubah kebijakan staging secara diam-diam.
- Pemilik identitas uji menyelesaikan consent Google sendiri. Hubungkan
  kalender sintetis kosong; buat satu agenda bersama tanpa lokasi, catatan,
  peserta atau data pribadi, dan pilih sinkronisasi.
- Verifikasi status sinkron dan Meet bila akun mendukungnya; ubah waktu dan
  konfirmasi pembaruan melalui PG outbox, lalu batalkan agenda dan verifikasi
  hasil. Gunakan satu agenda lagi untuk membuktikan konflik perubahan remote
  dan penayangan pratinjau impor tanpa menduplikasi agenda. Putuskan koneksi
  setelah uji dan verifikasi antrean tidak lagi memproses grant tersebut.
- Cron memakai kode sinkron yang sama dengan rute manual: maksimal empat job,
  berhenti ketika antrean kosong atau provider meminta cooldown; pengujian SQL
  dan transport tiruan tidak menggantikan consent/kalender nyata.

## Web Push dan PWA

- Pasang PWA pada Android dan iPhone sungguhan; aktifkan pengiriman pada dua
  perangkat dari UI. Jangan menggunakan notifikasi berisi data pribadi.
- Picu tugas sintetis, pastikan layar kunci berisi pesan generik, tautan
  menentukan hasil berdasarkan mandat aktif, dua invokasi tidak mengirim
  ganda, jam tenang berlaku, dan pencabutan mandat/perangkat menghalangi
  penayangan. Penerimaan HTTP 2xx oleh provider bukan bukti notifikasi terlihat.
- Hapus subscription sintetis dan bersihkan fixture sesuai kebijakan retensi.
  Matikan kembali Cron uji jika jendela UAT selesai atau saat rollback.

Sebelum aktivasi, simpan ID versi Worker lama dan status Cron. Jika UAT gagal,
kosongkan trigger terlebih dahulu, pulihkan versi Worker terakhir yang telah
diverifikasi (tanpa migrasi balik yang tidak disetujui), konfirmasi gate Access
masih aktif, dan periksa dampak hanya pada fixture staging. Konfigurasi
production, pengujian perangkat nyata, consent, maupun pengiriman provider
tidak dinyatakan selesai di dokumen ini.

Sebelum membuka jendela uji, pastikan versi staging yang akan dipakai sudah
memuat guard lease kandidat. Bukti lokal menguji retry Google dengan event
ID tetap saat hasil provider tidak pasti, dan Push mengembalikan klaim yang
terlalu dekat ke expiry sebelum mengirim. Kondisi live dan perilaku layar
terkunci tetap harus dicatat melalui [checklist pemilik](V1_OWNER_UAT.md).

[Preflight nama binding saja](STAGING_PROVIDER_PREFLIGHT.md) siap diuji
sebelum jendela provider dibuka. Gunakan metadata staging dari operator;
jangan salin nilai secret. Lulusnya preflight tidak mengaktifkan Cron atau
menggantikan consent Google dan verifikasi notifikasi perangkat nyata.

### Batas waktu Push sungguhan

Untuk build staging browser Push, selain flag dan binding terpisah, atur
`AYN_STAGING_PUSH_UAT_START_AT` dan `AYN_STAGING_PUSH_UAT_END_AT` sebagai UTC
canonical (`YYYY-MM-DDTHH:mm:ssZ`). Jendela maksimal 60 menit, belum
kedaluwarsa saat build, dan jadwal buka tidak lebih dari 24 jam ke depan.
Worker memverifikasi origin staging dan hanya membuka runner browser Push
selama jendela aktif, memeriksa lagi sebelum HTTP, serta membatasi timeout
dan TTL berdasarkan waktu tersisa. Simulasi saja tetap tidak memakai jaringan
dan tidak memerlukan jendela. Pencabutan subscription tetap tersedia sesudah
jendela ditutup. Ini bukan pengganti penghentian Cron dan verifikasi UAT
perangkat nyata; tidak mengubah Google Calendar atau production.

Android dan iPhone fisik sudah memasang PWA pada versi staging yang sama.
Itu hanya bukti instalasi. Tunggu kesiapan jendela provider untuk menguji
opt-in, tampilan layar terkunci, deduplikasi dan pencabutan akses; jangan
mengulang Storage sebagai bagian uji Push.

Untuk urutan lengkap operator lihat [runbook provider](V1_PROVIDER_OPERATOR_RUNBOOK.md).
Tindakan pemilik tetap hanya di [checklist utama](V1_OWNER_UAT.md).
