# AYN Office · Beranda Desk (vertical slice)

Pemilik menolak tampilan `abd113a` sebagai hasil final dan melepas batasan visual Codex. Iterasi ini baru menetapkan Beranda: jangan perluas ke modul lain sebelum pemilik menilai arahnya di HP.

## Desain baru
- Komposisi baru: briefing kontras dengan jam, judul dan lokasi agenda berikutnya/berlangsung; satu antrean `Perlu ditindak`, linimasa WIB, kas, aktivitas dan PORA. Bukan perubahan jarak pada grid lama. Kondisi kosong, sedang dimuat, dan gagal masing-masing memiliki representasi eksplisit. Angka parsial tidak ditampilkan sebagai total pasti.
- `desk-system.tsx/css`: token scoped `desk-theme` untuk warna, permukaan, radius, tipografi dan hierarki; primitif `DeskSection`, `DeskLink`, `DeskMark`, `DeskState` dan tag status. `office-desk.css` hanya komposisi Beranda. Target sentuh 44px, fokus terlihat dan reduced motion. Tema terang dan gelap mempertahankan merah dan warna netral; tidak ada font eksternal.
- Beranda memakai kontrak/rute yang sudah ada. Agenda WIB diurutkan, item lintas malam ditandai. Saldo hanya muncul jika mandat yang sudah berhak tersedia. Header dan navigasi tetap kompatibel dengan modul lain; halaman internal belum menerima sistem baru ini.

## Batasan dan bukti
- Logo, service worker, dan manifest byte-identik; tidak ada perubahan backend/RBAC/database/API atau aktivasi provider. Bundel Worker identik dengan staging sebelumnya. Semua bukti menggunakan data sintetis.
- Staging build, linter dan TypeScript lulus. Anggaran startup tetap: JS 102.778 dan CSS 6.243 byte gzip. Enam tes UI terfokus desktop/mobile lulus: urutan WIB, agenda berikutnya, hak akses asisten, pembukaan Agenda, keadaan kosong, percobaan ulang API, tema dan logo. Dua pengujian layout diulang setelah merapikan judul; lulus. Tidak mengulang pengujian backend.
- Yang dinilai pemilik: apakah briefing mudah dipindai, prioritas jelas, dan Beranda sudah terasa berbeda dari versi sebelumnya. Navigasi nyata, bar sistem, dan kenyamanan jempol tetap UAT fisik. Jangan menganggap desain final disetujui atau merilis production.
