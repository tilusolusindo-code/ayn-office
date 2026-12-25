# Retensi, legal hold dan pemulihan lampiran (Secure File Gateway)

**Status: default yang ditetapkan Lead Engineer atas delegasi Product Owner dan dikonfirmasi Product Owner pada 22 Desember 2026.** Dokumen ini mencatat kebijakan dan membedakan yang sudah ditegakkan kode dari yang masih berupa prosedur. Tidak ada klaim bahwa retensi atau pemulihan sudah terbukti. Production tetap **NO-GO**.

Berlaku untuk `.txt` UTF-8 ≤ 64 KiB pada bucket privat `ayn-office-private` (proyek Supabase khusus AYN Office), kebijakan `ayn-passive-text-v1`. Lampiran finance/team dan format lain berada di luar cakupan.

## Kebijakan (default)

| Objek | Disimpan | Penghapusan |
|---|---|---|
| Salinan `gate-sealed/` (state `sealed`) | Selama versi dokumen atau laporan induknya ada | Tidak otomatis. Hanya lewat API Storage atas otorisasi owner, dengan audit |
| Salinan `gate-quarantine/` | Berdampingan dengan sealed; menjadi sumber pemulihan | Kandidat tinjau setelah 90 hari lewat inventaris baca-saja; tidak dihapus otomatis |
| Entri `blocked` atau `failed` | Minimal 30 hari untuk tinjau owner | Kandidat tinjau setelah itu; objek `failed` karena `integrity` dipertahankan sampai diselidiki |
| Audit `passive_archive_audit` | Setidaknya selama catatan induknya | Tidak pernah dihapus oleh aplikasi |
| Legal hold | Ditandai owner; objek dan audit terkait tidak boleh jadi kandidat | Menahan semua penghapusan |

Aturan umum: objek hanya dihapus lewat [API Storage](https://supabase.com/docs/guides/storage/management/delete-objects), tidak pernah lewat penghapusan baris `storage.objects`; tidak ada pembersihan otomatis sebelum IAM operator, pemeriksaan ulang referensi dan versi objek sesaat sebelum tindakan, dan prosedur pemulihan teruji (lihat [gerbang produksi](V1_PRODUCTION_ATTACHMENT_GATE.md)).

## Yang ditegakkan kode dan sudah terbukti

- Gateway pasif **tidak memuat panggilan hapus** ke Storage; objek yang ditulisnya tidak dihapus oleh jalur ini (ditinjau pada kode 22 Desember 2026).
- Penulisan memakai `x-upsert:false`: objek tidak bisa ditimpa lewat gateway; replay identik menghasilkan 200, isi berbeda 409.
- Setiap objek sealed diverifikasi ulang terhadap ukuran dan SHA-256 di database pada tiap baca; objek yang diubah langsung di Storage ditolak (unduh 503, preview 404, status `failed`/`integrity`). Bukti: uji live `passive-gateway-live-storage.test.ts` 2/2 (22 Desember 2026), pada Storage nyata.
- Audit ditulis sebelum respons keluar; setelah uji live, bucket kembali kosong (pembersihan uji berjalan lewat API Storage).

## Penanda legal hold dan pemasangan ulang (kode rehearsal, 22 Desember 2026)

Proposal SQL `database/postgres/0057_passive_archive_hold_reseal.sql` (setelah migrasi gateway `0056_passive_archive_gateway.sql`; sejak 25 Des 2026 bernomor di repo, belum diterapkan ke staging) dan rute POST `/attachments/:attachmentId/hold` serta `/reseal`, hanya untuk mandat owner kantor (peserta lain mendapat 404 yang sama dengan entri yang tidak ada).

- **Legal hold:** penanda kolom (`legal_hold_at/by`), idempoten, diaudit (`hold`/`release`), terlihat di daftar hanya bagi owner. Penanda mencatat niat; gateway tidak pernah menghapus objek sehingga belum ada konsumen penghapusan yang harus mematuhinya.
- **Reseal:** hanya bila entri `sealed` atau `failed` karena `integrity`/`storage`. Jika salinan sealed masih sehat hasilnya `not_needed`. Jika tidak, salinan karantina dibaca, diverifikasi ulang (kebijakan teks dan SHA-256 di database), ditulis sebagai objek sealed **baru** (kunci baru, `x-upsert:false`, dibaca ulang dan dicocokkan), lalu baris database dipindah ke kunci baru dengan audit `resealed`. Objek lama (termasuk yang dimanipulasi) **tidak ditimpa dan tidak dihapus**. Bila karantina juga rusak: 409 `unrecoverable`, tidak ada yang ditulis, entri tetap `failed`.
- **Bukti:** `passive-archive-hold-reseal-native.test.ts` lulus (PGlite + Storage palsu; mutasi pada pemeriksaan owner dan verifikasi hash membuat tes gagal). Uji live `passive-gateway-hold-reseal-live-storage.test.ts` **2/2 lulus pada Storage nyata** (dijalankan pemilik, Windows, 22 Desember 2026, 7,8 dtk): hold dan release, `not_needed` pada salinan sehat, manipulasi objek sealed langsung di Storage (unduh 503), reseal oleh non-owner 404, reseal oleh owner menghasilkan kunci baru, unduh kembali sama dengan isi asli, tanpa DELETE, objek manipulasi tetap ada, audit `hold`/`release`/`resealed`. Setelah uji bucket berisi 0 objek (SQL).

## Belum ada (jangan diklaim)

1. **Penanda legal hold** dan **jalur pemasangan ulang**: sudah ada di kode rehearsal (bagian di atas), terbukti lewat uji PGlite, tetapi belum di Storage nyata dan belum di jalur produksi.
3. **Cadangan Storage**: jangan mengasumsikan objek Storage ikut dicadangkan atau dapat dipulihkan ke titik waktu pada paket Free; verifikasi pada dokumentasi dan konsol Supabase sebelum bergantung padanya. Basis data dan Storage dipulihkan terpisah.
4. **IAM operator dan pembersihan nyata**: belum ada; seluruh gerbang di dokumen gerbang produksi tetap berlaku.
5. **Latihan pemulihan skala operasional**: uji live di atas membuktikan mekanismenya pada Storage nyata, tetapi belum ada latihan prosedur operator, IAM operator, atau pemulihan basis data bersama Storage.
6. UI untuk legal hold dan reseal; saat ini hanya API.

## Prosedur pemulihan manual (belum dilatih)

1. Objek sealed hilang atau `failed`/`integrity`: jangan ubah baris database. Catat ID entri dan SHA-256 dari database.
2. Hitung SHA-256 salinan `gate-quarantine/` yang sesuai; jika cocok dengan baris database, salinan itu sah sebagai sumber.
3. Jika tidak cocok atau hilang, minta pengunggah mengirim ulang berkas asli; unggahan baru melewati karantina dan segel normal dengan ID baru.
4. Jangan menimpa objek sealed yang ada. Catat tindakan sebagai insiden dan simpan audit.
5. Latih prosedur ini oleh operator nyata pada Storage nyata sebelum kriteria V1-29 dan V3-14 dipertimbangkan ulang.

## Dampak pada akseptansi

Skor tetap **61/85**. V1-29 tetap parsial dan V3-14 tetap terblokir sampai: konfirmasi Product Owner atas kebijakan ini, penanda legal hold dan jalur pemulihan teruji, latihan pemulihan pada Storage nyata, IAM operator, dan UAT perangkat nyata.

## Pembaruan 25 Desember 2026 (staging)

- **Gateway, hold dan UI aktif di staging** (Worker `c0d67530`, migrasi 0056 dan 0057 diterapkan). Butir 1 dan 6 di bagian "Belum ada" kini terbukti di staging lewat UAT Android (unggah, pratinjau, unduh, legal hold; reseal belum diuji karena tombolnya hanya muncul pada salinan rusak). Jalur produksi tetap belum ada.
- **Cadangan Storage (butir 3), hasil verifikasi dokumentasi Supabase (diambil 25 Des 2026):** cadangan database tidak mencakup objek Storage (hanya metadata); memulihkan cadangan lama juga tidak mengembalikan objek yang sudah dihapus. Harian backup hanya untuk Pro, Team, Enterprise; untuk paket Free dokumentasi hanya menyarankan ekspor mandiri (`supabase db dump`) dan cadangan di luar situs, tanpa jalur pemulihan. Kesimpulan: pada Rp0 objek Storage **tidak** punya cadangan otomatis. Sumber kebenaran pemulihan hanyalah dua salinan (quarantine dan sealed) di bucket yang sama; kehilangan bucket berarti kehilangan keduanya. Ini risiko terbuka untuk V1-29, bukan teratasi.
- **Latihan rekonsiliasi baca-saja (SQL, tanpa kunci secret):** objek `gate-*` di bucket vs baris `passive_archive_files` di staging: 2 objek, keduanya dikenali (1 quarantine, 1 sealed), ukuran 22 byte cocok dengan database, status `sealed`, tidak ada objek yatim dan tidak ada baris tanpa objek. PASS untuk satu lampiran uji; bukan latihan operator.
