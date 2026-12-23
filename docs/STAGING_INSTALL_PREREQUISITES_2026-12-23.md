# Prasyarat dan urutan memasang kode terbaru ke staging · 23 Desember 2026

Status: **diperbarui 23 Des malam: migrasi 0038 sampai 0049, 0053, 0054 SUDAH diterapkan ke staging atas izin pemilik (lihat HANDOFF). Pemasangan Worker SUDAH (versi `e12a3f70`, 23 Des 20.01 WIB, lihat HANDOFF).** Bagian lain tetap rencana. Keputusan pemasangan tetap DITUNDA (Jalur B, 22 Desember 2026) sampai pemilik memberi izin tertulis baru. Dokumen ini hanya merangkum keadaan yang dibaca ulang pada 23 Desember (read-only) agar keputusan bisa diambil dengan jelas. Skor **61/85** tidak berubah; production **NO-GO**.

## Keadaan sekarang (dibaca, tidak diubah)

| Hal | Keadaan |
| --- | --- |
| Worker staging | `ayn-office-postgres-staging`, versi `37eb32ba` (label build `3e206fe`), aktif 100% sejak 20 Des 03.58 UTC |
| Kode di integration | `59f0b2a` (memuat kode login password dan "Ubah peran") |
| Ledger migrasi staging | 26 entri: 0001 sampai 0037, lalu 0050 sampai 0052 (login password, diterapkan 22 Des atas izin pemilik) |
| Migrasi di repo yang **belum** ada di staging | **0038 sampai 0049** (12 berkas) dan **0053, 0054** ("Ubah peran") |
| Pemeriksaan isi | 0038 sampai 0049 dan 0054 tidak memuat perintah penghapusan data. 0053 hanya menghapus dan membuat ulang satu trigger notifikasi dalam satu transaksi. Pemeriksaan ini berbasis pencarian teks, bukan pengganti rehearsal |
| Gateway berkas pasif | Migrasinya masih proposal di `database/postgres/proposals/`, bukan bagian ledger; keputusan masuk ledger ada di pemilik |
| Objek Storage staging | 1 objek (55 byte); isinya belum dibackup karena kunci staging tidak boleh saya pakai |
| Akses | Cloudflare Access dengan One-time PIN dan MFA; dua identitas pernah masuk |

Akibatnya: fitur yang sudah digabung (arsip lampiran, agenda tahunan, kampanye, tindak lanjut persetujuan, "Ubah peran", login password) **belum ada di staging** dan tidak bisa diuji di sana.

## Gerbang (semua harus terpenuhi sebelum langkah 3)

1. **Izin tertulis pemilik** untuk memasang ke staging, menyebut SHA kandidat.
2. **Backup nyata** tabel dan objek Storage staging (bukan fixture). Backup logis tabel sudah ada (65 tabel, 66 baris, sesi dikecualikan); **objek Storage belum**. Dump tidak boleh masuk GitHub.
3. **Rehearsal restore** dari backup itu di basis data lokal (PGlite atau lokal), tanpa menyentuh staging.
4. **Worker rollback dipin** ke versi yang sedang menerima trafik (`37eb32ba`), dan prosedur kembali ke versi itu ditulis.
5. **Rehearsal migrasi**: terapkan 0038 sampai 0049, lalu 0053 dan 0054, ke salinan keadaan ledger staging (0001 sampai 0037 dan 0050 sampai 0052) di PGlite, dengan peran staging.
6. Access pemilik dengan TOTP dan MFA tetap aktif; Preview, Cron, dan penyedia live tetap nonaktif; biaya Rp0; proyek Rekhastha tidak disentuh.

Jika satu gerbang belum ada, status staging tetap **HOLD**.

## Urutan pelaksanaan setelah izin

1. Pemilik mengambil backup objek Storage staging dan menyimpannya di luar GitHub (perlu kunci staging di komputer pemilik, tidak dikirim ke saya).
2. Saya menjalankan rehearsal restore dan rehearsal migrasi (gerbang 3 dan 5) dan melaporkan hasilnya.
3. Menerapkan migrasi ke staging satu per satu sesuai nomor: 0038 sampai 0049, lalu 0053, lalu 0054. Setelah tiap migrasi, baca ulang ledger dan jalankan pemeriksaan kecil (tabel dan fungsi ada, hak akses peran staging benar). Berhenti pada kegagalan pertama.
4. Membangun Worker dari SHA kandidat, memasang ke staging dengan flag yang sama seperti sekarang, mencatat ID versi baru.
5. Pemeriksaan sesudah pasang: rute dasar menjawab 401 tanpa token Access; masuk dengan dua identitas; Beranda, Tugas, Undangan tim, Arsip, "Ubah peran" (uji pada akun sintetis, bukan data nyata); tes e2e yang relevan terhadap staging bila memungkinkan.
6. Foto UAT pemilik untuk item yang masih NOT TESTED (tanggal iPhone, fokus keyboard, simpan tugas, keputusan persetujuan).
7. Catat hasil di HANDOFF dan matriks hanya jika ada bukti.

## Kembali ke keadaan sebelumnya

- **Worker:** kembalikan ke versi `37eb32ba` (rollback cepat, tanpa data).
- **Migrasi:** semuanya penambahan; bila ada yang bermasalah, hentikan, jangan hapus data. Pemulihan dari backup hanya setelah alasan teknis tertulis dan izin pemilik.
- **Aturan:** tidak ada penghapusan data, tidak ada perubahan Access, tidak ada layanan berbayar.

## Yang tidak dikerjakan di sini

Web Push nyata (butuh build dengan flag Push dan dua ponsel, jendela maksimum 60 menit), Google live, GIS resmi, opsi AI, latihan IAM operator, dan backup penyedia tetap bergantung pada sumber daya luar atau pemilik. Tidak ada klaim bahwa staging aktif atau bahwa hal-hal itu lulus.

## Keputusan pemilik

Pilih salah satu: (a) tetap tunda; (b) izinkan mulai dari gerbang 2 sampai 5 (backup, rehearsal) tanpa mengubah staging; (c) izinkan pemasangan penuh setelah gerbang terpenuhi, dengan SHA yang disebut.
