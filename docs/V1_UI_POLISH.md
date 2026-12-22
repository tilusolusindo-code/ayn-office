# UI V1.0 · Penyempurnaan kandidat UAT privat

> Riwayat perbaikan staging. Untuk preview terbaru yang kembali mengikuti tampilan Codex, lihat [Kelanjutan desain Codex](V1_CODEX_UI_CONTINUATION.md). Logo gelap sudah dinyatakan sesuai; desain lain belum disetujui.

Persetujuan 20 Desember 2026 WIB: arah `b1151fe` boleh untuk **uji staging**, bukan persetujuan desain final, merge, atau production. Branch kerja `feat/v1-ui-finalization`; `main` dan branch Codex tidak diubah. Implementasi tetap meneruskan vertical slice Codex, bukan redesign.

- **Beranda:** pisahkan terlambat, jatuh tempo hari ini (WIB), dan persetujuan yang memang dapat diputuskan pengguna. Penanda agenda sedang berlangsung, berikutnya, dan bentrok memakai waktu serta status yang ada. Ringkasan tidak memperlakukan halaman parsial atau request gagal sebagai nol.
- **Persetujuan:** rapikan antrean, pemilihan mandat, status, detail dan aksi. Aksi tetap berasal dari `allowedActions` server; tidak ada perubahan workflow.
- **Keuangan:** saldo = pemasukan dibukukan − pengeluaran dibukukan pada buku/mandat aktif. Pengajuan belum dibukukan tidak menambah saldo. Daftar diurutkan berdasarkan tanggal dalam halaman API, bukan klaim urutan global.
- **Sekretariat:** rekap surat masuk/keluar dan disposisi aktif pada halaman API; aktivitas register memakai tanggal surat dan status. Pusat dokumen dan aturan disposisi tetap.
- **Peta Wilayah:** ringkasan hanya dari hasil yang diizinkan dan dimuat; pertahankan peta katalog sintetis, filter, daftar lokasi dan fallback WebGL. Lokasi teks bebas tidak dikirim ke penyedia peta.
- **Keterbacaan dan status:** gunakan token light/dark yang ada, label nonwarna, status kosong dan pesan pemulihan. Pertahankan logo asli dari aset Codex, navigasi, Agenda dan Tugas, serta manifest PWA dengan kredensial.
- Tidak ada perubahan API, hak akses, konfigurasi Zero Trust, data nyata atau logika buku kas. Pengujian dan gambar browser menggunakan fixture sintetis terisolasi, bukan data staging. Fixture lokal tidak boleh diterbitkan.

## Bukti kandidat

Build profil PostgreSQL staging, typecheck, dan ESLint file yang berubah lulus. Anggaran awal gzip: JS 102629 / 115000 byte, CSS 6157 / 6500 byte. Chromium desktop dan mobile: 10/10 uji terfokus (Beranda, kondisi kosong/gagal/coba lagi, tema/pergeseran seluruh modul, akses dan transaksi kas serta persuratan sintetis). Tidak mengulang UAT fisik PWA atau Storage. Lihat spesifikasi `final-ui-polish`, `internal-module-surface`, `finance`, dan `secretariat`.

## Prasyarat dan batas rilis

PostgreSQL `0037_agenda_catalog_location` diterapkan pada **staging AYN Office saja**. Kolom nullable, constraint katalog dan hak UPDATE terbatas untuk role staging terverifikasi. Migrasi bersifat kompatibel mundur; pertahankan kolom jika melakukan rollback Worker. Versi rollback staging yang sudah aktif sebelum promosi: `0a148d94-0dd1-4cde-906b-c2cab733f70a` (sumber `40d484b8`), versi yang sudah membawa perbaikan kredensial manifest.

Staging mempertahankan Access owner-only dengan TOTP, private bucket, Hyperdrive HTTP/runner terpisah, tanpa URL preview publik. Jangan infer izin Google OAuth atau Push nyata dari persetujuan desain. [Checklist pemilik](V1_OWNER_UAT.md) dan [runbook](V1_RELEASE_RUNBOOK.md) tetap berlaku: Google consent pada identitas kalender sintetis yang diizinkan; Push nyata pada perangkat yang sudah terpasang; scanner privat Rp0; scope, backup dan restore histori; regresi kandidat terintegrasi, persetujuan desain final, dan izin production terpisah.

## Bukti promosi staging privat

- Sumber runtime yang aktif: `9461c20ddaf6a80a2817496503f326cdcbbd611c`; versi Worker `fb505637-1992-4387-a117-44f4da61cf90` pada 100%, deployment `ea83750e-d0de-463d-8877-0329449ddcf3`. [Buka staging privat](https://ayn-office-postgres-staging.adityaluthfifatih.workers.dev/).
- Sesudah promosi: 6/6 request tanpa sesi (Beranda, manifest, service worker, ikon, JS, dan health API) dialihkan ke domain Cloudflare Access yang tepat. Access tetap khusus pemilik dengan TOTP, preview URL nonaktif, dan tidak ada Cron baru. Authenticated hosted UAT adalah langkah pemilik; angka ini tidak mengklaim uji login pengguna di versi baru.
- Uji tambahan: keputusan Persetujuan pada fixture lulus di mobile dan desktop (2/2). Total 12 uji browser terfokus lulus untuk kandidat yang ditayangkan, tanpa perubahan artefak aplikasi setelah build. Commit bukti ini hanya memperbarui tes dan dokumentasi.
- Bila perlu rollback, pilih versi aktif sebelum promosi `0a148d94-0dd1-4cde-906b-c2cab733f70a` di staging dan pertahankan migrasi aditif 0037. Jangan rollback ke versi yang belum membawa perbaikan manifest. Prosedur versi dan rollback: [Cloudflare](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/).
- Saat UAT desain, tinjau Beranda, Persetujuan, Keuangan, Sekretariat dan Peta Wilayah di staging. Catat persetujuan desain final secara terpisah; uji Google/Push nyata, scanner dan histori tetap pada runbook. Jangan mengulang PWA fisik/Storage tanpa indikasi regresi.

## Tindak lanjut logo dan kontrol peta

- Tindak lanjut visual setelah masukan pemilik: mode gelap menampilkan **goresan dari file WebP yang sama** melalui filter warna lokal dan blending pada permukaan header; tanpa kotak putih, tanpa logo hasil generasi ulang. Mode terang tidak berubah. Fallback forced-colors tetap terbaca.
- Kontrol zoom pada peta memakai tanda tekstual dengan label akses yang sudah ada. Ikon default berupa data URL tidak diperlukan, sehingga Content Security Policy tidak dilonggarkan. Worker backend byte-for-byte sama dengan build penyempurnaan sebelumnya.
- Build/typecheck/lint file berubah dan browser desktop/mobile terfokus lulus 4/4 (logo, kedua tema, peta dan kembali ke modul). Anggaran awal gzip final JS 102732 dan CSS 6236 byte. UAT fisik dan Storage sebelumnya tidak diulang.
- Staging aktif 100% dari commit `0cb71570c06c40a8dbb13fd61ea8a6b2acc40bc4`, versi `e2808923-19d9-4f3a-aba9-4b6068b31043`, deployment `72ff90fa-e1e7-458b-9403-488c7709c6a3`. Enam jalur anonim pada artefak baru tetap 302 ke Access yang tepat. Rollback langsung: `fb505637-1992-4387-a117-44f4da61cf90`; tidak ada perubahan schema, auth, provider, Cron atau production dalam tindak lanjut ini.

## Regresi unduhan Android dan mitigasi

Pada uji Android pemilik, kandidat `0cb7157` membuka dialog unduh file sekitar 0,67 KB yang konsisten dengan ukuran HTML entry, bukan tampilan aplikasi. Aset kandidat diunggah dengan MIME generik; status 302 anonim hanya membuktikan Access dan tidak memeriksa respons HTML setelah login. Rollback staging ke versi `0a148d94-0dd1-4cde-906b-c2cab733f70a` (deployment `556b3541-5158-464b-82f6-6e65e16e774a`) mengembalikan halaman di Android pemilik; tampilan lama termasuk kotak logo adalah perilaku rollback, bukan cache yang sudah terkonfirmasi.

Mitigasi staging: wrapper transparan di depan handler Worker yang sudah dibangun. Wrapper berjalan setelah verifikasi asli dan hanya membetulkan type/disposition pada respons sukses GET/HEAD untuk path fisik dari manifest, plus halaman utama. Redirect, respons kesalahan, API, file lampiran, range, origin lain, dan kebijakan security header tidak diubah. Tidak menambah route publik, konfigurasi Access, secret, atau perubahan database. Untuk unggahan baru, helper MIME-keyed mencegah reuse metadata MIME generik. Empat tes transport lokal lulus; UAT cloud perlu membuktikan bahwa halaman tampil setelah login, bukan hanya redirect Access.
- Mitigasi aktif di staging 100% dari checkpoint `447180f2c85cc24aaabe54d2bd47fdd7b8750705`, versi Worker `964212c7-b55b-49eb-87c7-4c79381d60f8`, deployment `45515c31-a3dc-4130-a510-423811768a6a`. Root, JavaScript, manifest serta health API anonim tetap 302 ke Access. Versi rollback yang pengguna sudah buktikan membuka aplikasi sebelumnya adalah `0a148d94-0dd1-4cde-906b-c2cab733f70a`. Verifikasi akhir pada sesi Android pemilik masih menunggu: Beranda tampil (bukan unduhan), JavaScript termuat dan logo mode gelap menyatu.
