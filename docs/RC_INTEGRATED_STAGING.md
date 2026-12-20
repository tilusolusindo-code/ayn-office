# Kandidat rilis AYN Office · integrasi lokal

**Staging kandidat HOLD. Production NO-GO.** Staging terakhir yang tercatat menerima trafik tetap `3e206fe`. Cabang `rc/codex-integrated` untuk review dan reproduksi lokal. Cabang integrasi Dot, PR Codex, Worker, database dan Storage cloud belum diubah.

## Pin sumber

| Masukan | Commit | Keputusan integrasi |
| --- | --- | --- |
| Calendar dan kandidat Dot | `098d6794caf250a4a293f6a4976fc3e7de4a36d9` | Induk kandidat. Mencakup PR #1 dan migrasi 0048. Proposal Calendar tetap di luar ledger. |
| Sekretariat PR #2 | `57fb9b500f51da4456124e201a7e982d0d407b6c` | Konflik simulasi hanya di HANDOFF. Dua berkas kode dan tes pembaca diambil persis setelah membandingkan blob baseline. Bukti PR #2 direferensikan di sini, tanpa memasukkan teks HANDOFF yang berbenturan. |
| Persetujuan dan Tugas PR #3 | `0db6e28f8348d5783b780680385a98c2a6337fe2` | Tree gabungan dengan checkpoint awal Dot bebas konflik. Rebase lokal ke `098d679` bersih, dan kedua mount Calendar serta Persetujuan dipertahankan. |
| Tree aplikasi yang dibangun | `6d616909eb28adfc102665579ccf4b3beb5714d9` | Commit berikutnya hanya untuk alat rilis dan bukti. Matriks tetap 60,5/85. |

## Kompatibilitas

- **Profil V3.3 yang diperiksa:** build memakai binding dummy dan hanya `ENABLE_POSTGRES_STAGING_V33=true`. Access/TOTP asli tetap harus diverifikasi. Artefak lokal memaksa aset lewat Worker, menonaktifkan preview serta `workers.dev`, mengandung placeholder secret bertipe secret, dan tidak menyertakan binding approval, capture GIS, mutasi katalog Campaign, Google live, Web Push, atau Cron.
- **Migrasi 0038–0048:** pakai ledger dan verifier v7 yang sudah ada. Runtime LPJ PostgreSQL membaca kolom tambahan 0048 sehingga rollback trafik ke Worker lama tidak boleh diartikan menghapus kolom. Pada PostgreSQL 17.12 lokal, probe v7 lulus melalui login langsung role lokal dalam transaksi read-only.
- **Migrasi 0049 bersifat opsional untuk promosi terpisah Persetujuan → Tugas.** Runtime memerlukan flag `ENABLE_POSTGRES_STAGING_APPROVAL_FOLLOW_UP` yang saat ini tidak dibuat oleh konfigurasi build staging dan ditolak verifier v7. Artefak positif untuk staging pertama harus mempertahankan flag tersebut dalam keadaan absen. Sebelum pengujian operasional V3-08, Dot perlu pin baru yang secara eksplisit mengikat bytes 0049, kebijakan receipt/role dan binding approval. Jangan menganggap v7 mencakup 0049 hanya karena probe v7 tetap lulus sesudah 0049 pada database lokal. Gerbang cutover histori D1 juga menolak tabel target tambahan yang belum diklasifikasikan. Bila 0049 dipilih, klasifikasikan receipt sebagai data native PostgreSQL dan jaga bukti aktifnya secara terpisah dari replay D1.
- **Calendar:** impor seharian, penelusuran seri, preview recurrence dan impor occurrence baru memakai opt-in konstruktor lokal, absen dari entrypoint build. SQL di `database/postgres/proposals/` tidak ikut dipasang, dan profil tidak memasang binding OAuth. Kontrak timed lama, review versi dan cakupan mandat diuji terpisah dari mock browser. Tidak ada provider aktif.
- **Kontrak Codex:** pencarian tugas exact-ID pada PostgreSQL tetap memakai pemeriksaan mandat Team Office. Daftar lama, pagination, dan operasi D1 tetap memakai bentuk awal. Pembaca Sekretariat menguji exact-version dan pembatalan PDF. Receipt V3-08 menyajikan ID tugas hanya bila hak baca masih berlaku.

## Bukti lokal yang dapat direproduksi

- Regresi serial awal pada aplikasi `bb3a887` (Dot `eb754e4`) mencatat 423/429 lulus. Enam kegagalan ada pada tiga berkas uji. Fixture PORA menambahkan 0048 setelah menulis LPJ historis, sehingga uji tetap memakai waktu asli. Asersi Calendar diperbarui untuk memeriksa daftar kandidat seharian kosong dan seluruh field grant termasuk generation. Kegagalan OAuth sebelumnya meninggalkan koneksi fixture dan menyebabkan kegagalan outbox berikutnya. Uji ulang tiga berkas lulus 10/10. Koreksi ini hanya mengubah tes. Pada pin terbaru `098d679`, regresi terfokus Calendar, PostgreSQL Agenda, Worker staging dan Persetujuan lulus 63/63 dalam 22 berkas. Suite penuh tidak diulang setelah perubahan Calendar karena kontrak dan modul lain tetap sama.

Pin SHA-256 migrasi 0038–0049, daftar binding tanpa nilainya, digest berkas Worker dan aset, batas anggaran, dan alasan HOLD tersimpan di [evidence JSON](RC_INTEGRATED_EVIDENCE.json). Digest artefak lokal berlaku untuk build dummy di atas. Dot perlu mencatat ulang digest build staging yang benar dari sumber runtime yang sama.

- PostgreSQL 17.12: `node tools/release/rehearse-integrated-postgres17.mjs <postgres17-bin> <scratch-privat>` membuat klaster sintetis baru khusus Unix socket, menjalankan 44 migrasi aplikasi, menguji rollback transaksional 0049, membandingkan probe 0048 sebelum/sesudah 0049, dan memeriksa RLS/grant receipt. DDL Storage terkelola 0002 tidak dijalankan karena ini PostgreSQL lokal. Role login lokal tidak membuktikan identitas Hyperdrive atau pemulihan data stage.
- Build PostgreSQL staging dengan binding dummy, typecheck, lint, dan anggaran lulus. Startup 100.236 B JS dan 5.827 B CSS gzip. Pemeriksa pemisahan rehearsal memindai 16 berkas HTML/JS. Verifier promosi menahan artefak karena target dummy dan receipt asli belum ada. Menambahkan flag approval secara sintetis juga ditolak.
- Chromium dengan artefak yang sama: 12 skenario desktop/mobile untuk receipt Persetujuan, Tugas, navigasi Executive, dan Sekretariat. Empat skenario Calendar sintetis desktop/mobile juga lulus. Dua skenario seharian yang berhenti saat browser membuat context dengan mode single-process lulus saat diulang pada Chromium biasa. Jalur CLI verifier memakai child process lokal. Percobaan terbatas awal menghasilkan EPERM saat spawn, kemudian kedua file CLI lulus saat diulang dengan child process diizinkan. Total 9 berkas alat rilis dan pemisahan rehearsal lulus setelah retry terarah. Setelah rebase, satu-satunya byte build yang berubah ada di bundle Worker. Seluruh aset browser identik; dua uji Persetujuan yang memakai mount Worker dijalankan ulang dan lulus.

Reproduksi profil dummy dari workspace Office setelah memastikan tidak ada variabel opt-in provider, Push, GIS atau Campaign yang diwarisi.

```bash
cd apps/office
AYN_OFFICE_TARGET=postgres-staging AYN_STAGING_V33=true \
AYN_STAGING_HYPERDRIVE_ID=11111111111111111111111111111111 \
AYN_STAGING_ACCESS_TEAM_DOMAIN=rc-fixture.cloudflareaccess.com \
AYN_STAGING_ACCESS_AUDIENCE=2222222222222222222222222222222222222222222222222222222222222222 \
pnpm exec cf build
```

## Checklist promosi untuk Dot

| Gerbang berurutan | Bukti sebelum melanjutkan |
| --- | --- |
| 1 · Integrasi | Review tree dan asal kedua checkpoint Codex. Perbarui pin bila HEAD Dot maju, lalu uji area yang benar-benar berubah. Cabang kandidat ini merupakan bahan review. |
| 2 · Pemulihan aktual | Pulihkan arsip PostgreSQL 17 dan byte objek privat yang tersedia ke tujuan terisolasi. Cocokkan isi, DDL, ownership, grant/policy dan ACL lewat HTTP. Bukti agregat saja. [Audit arsip](https://github.com/tilusolusindo-code/ayn-office/blob/f28e4e38eafe828d717c89ddf7e8c0b4a451cf10/docs/STAGING_BACKUP_GPG_AUDIT_20261220.md) · [Gerbang operator](OWNER_MANUAL_RELEASE_CHECKLIST_2026-12-20.md). |
| 3 · Pilih profil dan siapkan rollback | Pin Worker yang benar-benar menerima trafik. Untuk kandidat V3.3, gunakan 0038–0048, verifier v7 dan approval off. Untuk UAT V3-08 dengan approval on, siapkan profil terpisah dan pemeriksa receipt 0049 sebelum menambah binding. Google, Push, Cron, preview, serta flag eksperimen tetap off. |
| 4 · Bukti target | Setelah restore lulus dan perubahan staging diotorisasi, latihan migrasi target yang dipilih. Catat privilege, `session_user` dan `current_user` melalui login asli `ayn_app_staging` pada koneksi staging yang dipin. Jalankan probe katalog read-only dan receipt untuk bytes migrasi yang sama. |
| 5 · Artefak privat | Build dengan identitas staging yang sah, secret tersimpan di provider, dan Access/TOTP terverifikasi. Cocokkan checksum/label build, pastikan pemeriksa lulus, lalu promosikan melalui operator berwenang. Jika gerbang gagal, tahan kandidat dan pertahankan trafik pada versi stabil. |
| 6 · UAT dan pemulihan | Uji reviewer/pengaju dan identitas luar scope, dokumen versi tepat dan unduhan, agenda sintetis yang diizinkan, LPJ, serta Android/iPhone sesuai delta. Untuk profil 0049, uji satu tugas dan audit pada retry serta penutupan tautan setelah scope berubah. Jika gagal serius, rollback trafik Worker ke versi yang dipin. Jaga migrasi aditif dan receipt. Restore aktual dilakukan di tujuan terisolasi. |

Gerbang mandiri yang sudah dibuktikan mencakup reproduksi tree, konsistensi ledger, uji rollback DDL sintetis, kompatibilitas kontrak, artefak default-off, dan QA lokal yang tercatat. Pemulihan arsip aktual, receipt Hyperdrive, persetujuan promosi, dan UAT sah tetap di luar bukti lokal.
