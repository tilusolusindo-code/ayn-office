# AYN Office V1 · Workspace Desk
Pemilik menyetujui arah Beranda `94d7ecf` sebagai standar visual. Beranda, logo, warna identitas dan kontrak sumber data dipertahankan. Staging tetap privat dan persetujuan ini bukan persetujuan desain final seluruh aplikasi atau izin production.

## Alur per modul
- Agenda: kalender periode dan linimasa WIB, detail dan editor terpisah, pengalaman Google Calendar yang sudah ada tetap tersedia. Tugas: beban kerja, antrean berdasarkan tenggat, layar baca/detail dan aksi berdasarkan mandat, checklist/komentar/lampiran/pengalihan.
- Persetujuan: jumlah antrean pada halaman aktif, filter status, detail, pengajuan dan keputusan. PORA: register program dan event, pemilih mandat, lembar fokus untuk edit, kepanitiaan, peta dan LPJ. Peta Wilayah tetap interaktif dengan data sintetis lokal dan fallback daftar, tanpa geocoding atau tile eksternal.
- Keuangan: saldo resmi, pemasukan/pengeluaran, transaksi, bukti, dan RAB. Penggantian biaya: ringkasan tahap pada halaman aktif, detail pengajuan, dan lembar pengajuan baru. Sekretariat: register persuratan, disposisi dan pusat dokumen dengan pembaca dan riwayat versi.
- CMS: worklist redaksi, baca, edit, tinjau dan ekspor. Perdagangan demo: katalog dan kredit sintetis tanpa pembayaran; penerbitan kartu dan pesanan terpisah. Undangan: daftar riwayat dan tindakan mandat (perpanjang, cabut, serah terima), dengan dialog fokus.
- Notifikasi: inbox langsung dengan penyaring belum dibaca pada halaman aktif. Profil: akun, mandat, pengaturan tema, instalasi, integrasi, dan kontrol sesi. Simulasi Push tetap terpisah dari opt-in browser.
- `desk-system` dan `desk-workspace.css` berbagi token dan pola permukaan, status, halaman, formulir, fokus, dialog desktop dan bottom sheet. Cabang desain tersendiri; tidak merge.

## UAT terpadu di HP
1. Buka staging yang sama dari HP. Coba Beranda → Agenda/Tugas → detail; pada bulan yang padat cek label tanggal dan urutan WIB.
2. Coba mode Terang/Gelap dan Menu → Persetujuan, Keuangan, Penggantian biaya, Sekretariat, PORA dan Peta. Buka satu detail dan formulir latihan; tutup panel dan cek posisi baca. Gunakan data sintetis.
3. Cek fokus, keyboard dan safe area di Android/iPhone khususnya saat formulir panjang terbuka; lanjutkan ke CMS, Undangan, Notifikasi dan Profil. Instalasi PWA dan tes Storage lama **tidak** perlu diulang tanpa regresi baru.

## Pagar rilis independen
Pemeriksaan staging tidak mengaktifkan Google Calendar, Push nyata, Cron, scanner, atau layanan berbayar. Google membutuhkan klien OAuth staging dan persetujuan akun sintetis yang diizinkan; Push nyata membutuhkan jendela pengujian perangkat maksimal satu jam setelah secret staging diverifikasi; scanner membutuhkan host Linux terisolasi always-on Rp0 yang layak. Roadmap histori sudah dilatih dengan data sintetis, tetapi lingkup data nyata atau pernyataan sumber kosong tetap harus dikonfirmasi sebelum cutover. Peta operasional memerlukan persetujuan cakupan dan lisensi dataset aktual. Tidak ada deployment production.

## Bukti lokal
- 34 skenario browser desktop/seluler lulus setelah retest terfokus: 30 dari rangkaian perubahan, ditambah 4 cek undangan mobile dan pemulihan modul. Kasus lama yang menunggu tombol notifikasi yang sudah dihapus disesuaikan dengan inbox langsung; tidak mengubah status atau otorisasi API. Rangkaian uji tidak diulang penuh setelah memperbaiki target tap kalender.
- Playwright menguji tema terang/gelap, ukuran 360–1440, kalender dengan target tap minimal 44 px, ringkasan asisten tanpa kas, penolakan sesi, tugas dan persetujuan, undangan dan mandat, CMS/demo, PORA/LPJ, kas/penggantian, sekretariat/dokumen, dan modal GIS. Pemeriksaan perangkat fisik tetap UAT.
- `pnpm typecheck` dan lint `pnpm exec eslint apps/office/src tests/e2e` lulus. Lint global masih memiliki 8 diagnostik global Web API yang sudah ada di tiga skrip `tools/release` di luar cakupan frontend.
- Build staging lulus anggaran awal 103.017 B JS dan 6.246 B CSS terkompresi gzip. Worker API byte-identik (`731b4e1656a7e0f8f5400ef8cf70f0d82481722b1c273d32da8c010e2442fc5c`). Tidak ada perubahan pada backend, API, RBAC, skema, secret, atau resource cloud produksi. Suite backend lama tidak diulang.
