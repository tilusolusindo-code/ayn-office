# AYN Office — audit pembukaan arsip dan readiness staging (20 Desember 2026)

Status: **promosi staging HOLD, production NO-GO**. Catatan ops terpisah; kandidat aplikasi tetap `9f0f86ae72051b45d90026f0713d8be203bd0edb`. Dokumen ini melengkapi bagian backup HP pada runbook kandidat; tidak mengubah standar promosi.

## Bukti yang sudah ada

- Pemilik melaporkan TLS terverifikasi dan login Session Pooler, pengambilan arsip AES-256, checksum arsip serta verifikasi bytes Storage berhasil. Jendela tanpa penulisan selesai; tidak perlu mengambil ulang arsip.
- Restore aktual lokal PG18 berhasil mengeksekusi arsip dan menyamai sidik baris, sequence, flag RLS dan definisi kebijakan yang dibekukan. DDL keseluruhan belum sama; perbedaan teks tabel terlokalisasi ke `cms_draft_revisions`. Pembanding metadata kemudian mencatat 81 perbedaan mentah pada kelompok penyimpanan kolom, owner/ACL, dan constraint; sembilan pemeriksaan izin gabungan tidak melaporkan selisih. Ini bukan kelulusan ACL efektif final atau kompatibilitas PG17.
- Diagnostik file Bash tersimpan sudah berhasil mendekripsi skema asli pada run sebelumnya. Pada blok interaktif terbaru, checksum `schema.sql.gpg` cocok tetapi GPG mengembalikan `Bad session key` sebelum memeriksa file turunan. Checksum membuktikan kecocokan ciphertext terhadap manifest lokal, bukan keberhasilan pembukaan pada sesi terbaru.
  
## Perbandingan jalur GPG

| Jalur | Enkripsi/dekripsi | Konfigurasi dan input |
| --- | --- | --- |
| `ayn-office-backup.sh` | Simetris AES256; decrypt melalui loopback dan FD 3, cache simetris nonaktif. | Bash tersimpan; profil GPG sementara; input tersembunyi dari TTY. |
| `ayn-office-ddl-diagnose.sh` dan `ayn-office-restore-gates.sh` | Menolak skrip dasar yang hash-nya berbeda, lalu mewarisi `--restore-only`; skema asli dibuka dengan fungsi yang sama. DDL hasil diagnostik bila disimpan dienkripsi dengan fungsi dan frasa sesi yang sama. | Bash tersimpan, profil sementara, FD 3, tanpa cache simetris. |
| Blok CMS pertama | Loopback/FD 3, tidak eksplisit menonaktifkan cache; memilih turunan terbaru. | Shell interaktif dan profil harian. Perbedaan ini tidak menjelaskan kegagalan terakhir setelah dihapus. |
| Blok isolasi terbaru | Loopback/FD 3 dan tanpa cache; `--no-options` dan `--quiet`. Menguji asli dulu. | Profil sementara; dieksekusi dari paste multiline. Pemilihan turunan belum terjadi ketika asli gagal. |

Audit berkas lokal diverifikasi dengan SHA-256 terhadap artefak yang dikirim. Uji sintetis pseudo-terminal Linux dengan pembaca FD 3 pengganti mengonfirmasi input normal identik pada launcher tersimpan dan paste berbingkai yang valid; baris tambahan yang lebih dulu diterima pembaca menghasilkan input berbeda. Ini hanya menguji jalur pengiriman byte, bukan mereproduksi kegagalan GPG pada Android atau membuktikan baris tambahan benar-benar terjadi di sana. Perbedaan konfigurasi, cache, dan pemilihan file tidak menunjukkan perubahan frasa atau arsip. Penyebab aktual belum dikonfirmasi; tidak ada instruksi retry atau skrip pengganti yang dikirim.

## Staging dan gerbang

Pemeriksaan read-only: kandidat GitHub masih `9f0f86a`; Worker staging masih 100% versi `37eb32ba-88ad-4673-8d69-a65da42c99e3`. Access tetap terpasang, Cron kosong, preview nonaktif, bucket sumber tetap privat, perubahan 0048 belum diterapkan. Jangan menutup gerbang tanpa bukti kompatibilitas restore arsip aktual pada PG17, ACL Storage melalui endpoint terisolasi dan identitas berizin/tanpa izin, penyelesaian perbedaan DDL/izin, serta receipt runtime v7 sesuai runbook pada urutan yang benar.

Tidak ada arsip, frasa sandi, data pribadi, atau konfigurasi rahasia dalam catatan ini. Jangan reset sandi, hapus arsip, ulang backup, jalankan migrasi, atau promosikan deployment untuk menutupi kegagalan diagnostik.
