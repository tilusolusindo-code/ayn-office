# Retensi, legal hold dan pemulihan lampiran (Secure File Gateway)

**Status: default yang ditetapkan Lead Engineer atas delegasi Product Owner (22 Desember 2026), menunggu konfirmasi eksplisit Product Owner.** Dokumen ini mencatat kebijakan dan membedakan yang sudah ditegakkan kode dari yang masih berupa prosedur. Tidak ada klaim bahwa retensi atau pemulihan sudah terbukti. Production tetap **NO-GO**.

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

## Belum ada (jangan diklaim)

1. **Penanda legal hold**: belum ada kolom, rute, atau uji. Hanya kebijakan di atas.
2. **Jalur pemulihan di kode**: belum ada fungsi yang memasang ulang salinan sealed dari salinan karantina bila hash cocok. Hanya prosedur manual di bawah.
3. **Cadangan Storage**: jangan mengasumsikan objek Storage ikut dicadangkan atau dapat dipulihkan ke titik waktu pada paket Free; verifikasi pada dokumentasi dan konsol Supabase sebelum bergantung padanya. Basis data dan Storage dipulihkan terpisah.
4. **IAM operator dan pembersihan nyata**: belum ada; seluruh gerbang di dokumen gerbang produksi tetap berlaku.
5. **Latihan pemulihan** pada Storage nyata belum pernah dijalankan.

## Prosedur pemulihan manual (belum dilatih)

1. Objek sealed hilang atau `failed`/`integrity`: jangan ubah baris database. Catat ID entri dan SHA-256 dari database.
2. Hitung SHA-256 salinan `gate-quarantine/` yang sesuai; jika cocok dengan baris database, salinan itu sah sebagai sumber.
3. Jika tidak cocok atau hilang, minta pengunggah mengirim ulang berkas asli; unggahan baru melewati karantina dan segel normal dengan ID baru.
4. Jangan menimpa objek sealed yang ada. Catat tindakan sebagai insiden dan simpan audit.
5. Setelah ada fungsi pemasangan ulang di kode, latih prosedur ini pada Storage nyata sebelum kriteria V1-29 dan V3-14 dipertimbangkan ulang.

## Dampak pada akseptansi

Skor tetap **61/85**. V1-29 tetap parsial dan V3-14 tetap terblokir sampai: konfirmasi Product Owner atas kebijakan ini, penanda legal hold dan jalur pemulihan teruji, latihan pemulihan pada Storage nyata, IAM operator, dan UAT perangkat nyata.
